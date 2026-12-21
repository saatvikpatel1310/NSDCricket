import { DEFAULT_RULES, type MatchEvent, replay } from "@crease/engine";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { openDatabase } from "../src/db.ts";
import { LiveHub } from "../src/live.ts";
import { Store, type Team } from "../src/store.ts";

type App = ReturnType<typeof createApp>;

function setup(adminPin: string | null = null) {
  const store = new Store(openDatabase(":memory:"));
  const hub = new LiveHub();
  const app = createApp({ store, hub, adminPin, heartbeatSeconds: 60 });
  return { store, hub, app };
}

async function call(
  app: App,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const squad = (prefix: string) => Array.from({ length: 6 }, (_, i) => `${prefix} Player ${i + 1}`);

async function bootstrap(app: App, headers: Record<string, string> = {}) {
  const t = await call(app, "POST", "/tournaments", { name: "NSD Summer Cup" }, headers);
  const slug: string = t.json.tournament.slug;
  const home: Team = (
    await call(
      app,
      "POST",
      `/tournaments/${slug}/teams`,
      { name: "Falcons", players: squad("F") },
      headers,
    )
  ).json.team;
  const away: Team = (
    await call(
      app,
      "POST",
      `/tournaments/${slug}/teams`,
      { name: "Royal Rhinos", players: squad("R") },
      headers,
    )
  ).json.team;
  const created = await call(
    app,
    "POST",
    `/tournaments/${slug}/matches`,
    {
      homeTeamId: home.id,
      awayTeamId: away.id,
      rules: { ...DEFAULT_RULES, oversPerInnings: 2, playersPerSide: 6, maxOversPerBowler: null },
      toss: { winner: "away", decision: "bowl", call: "heads" },
    },
    headers,
  );
  return {
    slug,
    home,
    away,
    match: created.json.match,
    scorerKey: created.json.scorerKey as string,
  };
}

describe("tournaments and teams", () => {
  let app: App;
  beforeEach(() => {
    app = setup().app;
  });

  it("creates a tournament with a readable, unique slug", async () => {
    const a = await call(app, "POST", "/tournaments", { name: "NSD Summer Cup!" });
    const b = await call(app, "POST", "/tournaments", { name: "NSD Summer Cup" });
    expect(a.status).toBe(201);
    expect(a.json.tournament.slug).toBe("nsd-summer-cup");
    expect(b.json.tournament.slug).toBe("nsd-summer-cup-2");
    const list = await call(app, "GET", "/tournaments");
    expect(list.json.tournaments).toHaveLength(2);
  });

  it("abbreviates team names and assigns colours", async () => {
    const { home, away } = await bootstrap(app);
    expect(home.shortName).toBe("FAL");
    expect(away.shortName).toBe("RR");
    expect(home.color).not.toBe(away.color);
    expect(home.players).toHaveLength(6);
  });

  it("rejects duplicate team names, case-insensitively", async () => {
    const { slug } = await bootstrap(app);
    const res = await call(app, "POST", `/tournaments/${slug}/teams`, { name: "falcons" });
    expect(res.status).toBe(409);
  });

  it("validates input with helpful messages", async () => {
    const res = await call(app, "POST", "/tournaments", { name: "  " });
    expect(res.status).toBe(400);
    expect(res.json.error.message).toBe("Name is required.");
    const extra = await call(app, "POST", "/tournaments", { name: "Cup", hacker: true });
    expect(extra.status).toBe(400);
  });

  it("returns 404s as JSON", async () => {
    expect((await call(app, "GET", "/tournaments/nope")).status).toBe(404);
    expect((await call(app, "GET", "/nothing-here")).json.error.code).toBe("not_found");
  });
});

describe("organiser PIN", () => {
  it("is required for changes when configured", async () => {
    const { app } = setup("4321");
    const denied = await call(app, "POST", "/tournaments", { name: "Cup" });
    expect(denied.status).toBe(401);
    expect(denied.json.error.code).toBe("admin_required");
    const wrong = await call(
      app,
      "POST",
      "/tournaments",
      { name: "Cup" },
      { "x-admin-pin": "0000" },
    );
    expect(wrong.status).toBe(401);
    const ok = await call(app, "POST", "/tournaments", { name: "Cup" }, { "x-admin-pin": "4321" });
    expect(ok.status).toBe(201);
    expect((await call(app, "GET", "/health")).json.adminPin).toBe(true);
  });
});

describe("scoring a match", () => {
  let app: App;
  let hub: LiveHub;
  let ctx: Awaited<ReturnType<typeof bootstrap>>;
  let auth: Record<string, string>;
  let version: number;

  const send = async (event: MatchEvent) => {
    const res = await call(
      app,
      "POST",
      `/matches/${ctx.match.id}/events`,
      { expectedVersion: version, event },
      auth,
    );
    if (res.status === 200) version = res.json.version;
    return res;
  };

  beforeEach(async () => {
    ({ app, hub } = setup());
    ctx = await bootstrap(app);
    auth = { authorization: `Bearer ${ctx.scorerKey}` };
    version = 0;
  });

  it("derives who bats first from the toss", () => {
    expect(ctx.match.battingFirst).toBe("home");
    expect(ctx.match.status).toBe("upcoming");
    expect(ctx.match.tournament.name).toBe("NSD Summer Cup");
  });

  it("requires the scorer key", async () => {
    const event = { type: "strike.swap" };
    const res = await call(app, "POST", `/matches/${ctx.match.id}/events`, {
      expectedVersion: 0,
      event,
    });
    expect(res.status).toBe(403);
    const bad = await call(
      app,
      "POST",
      `/matches/${ctx.match.id}/events`,
      { expectedVersion: 0, event },
      { authorization: "Bearer nope" },
    );
    expect(bad.status).toBe(403);
    expect(
      (await call(app, "GET", `/matches/${ctx.match.id}/scorer`, undefined, auth)).status,
    ).toBe(204);
  });

  it("records balls, and the stored log replays to the same score", async () => {
    const [h1, h2] = ctx.home.players;
    const [a1] = ctx.away.players;
    expect(
      (await send({ type: "innings.start", striker: h1!.id, nonStriker: h2!.id, bowler: a1!.id }))
        .status,
    ).toBe(200);
    expect((await send({ type: "delivery", runs: 4 })).status).toBe(200);
    expect((await send({ type: "delivery", runs: 1, extra: "wide" })).status).toBe(200);

    const detail = await call(app, "GET", `/matches/${ctx.match.id}`);
    expect(detail.json.events).toHaveLength(3);
    const state = replay(
      { rules: detail.json.match.rules, battingFirst: "home" },
      detail.json.events,
    );
    expect(state.innings[0]?.runs).toBe(6);
    expect(detail.json.match.status).toBe("live");
  });

  it("rejects illegal events with the engine's explanation", async () => {
    const res = await send({ type: "delivery", runs: 1 });
    expect(res.status).toBe(422);
    expect(res.json.error.message).toBe("No innings is in progress.");
  });

  it("rejects players from the wrong squad", async () => {
    const [a1, a2] = ctx.away.players;
    const res = await send({
      type: "innings.start",
      striker: a1!.id,
      nonStriker: a2!.id,
      bowler: ctx.home.players[0]!.id,
    });
    expect(res.status).toBe(422);
    expect(res.json.error.message).toMatch(/not in the right squad/);
  });

  it("detects a stale scorer with a version conflict", async () => {
    const [h1, h2] = ctx.home.players;
    await send({
      type: "innings.start",
      striker: h1!.id,
      nonStriker: h2!.id,
      bowler: ctx.away.players[0]!.id,
    });
    const stale = await call(
      app,
      "POST",
      `/matches/${ctx.match.id}/events`,
      { expectedVersion: 0, event: { type: "delivery", runs: 1 } },
      auth,
    );
    expect(stale.status).toBe(409);
    expect(stale.json.error).toMatchObject({ code: "version_conflict", version: 1 });
  });

  it("undoes the last event", async () => {
    const [h1, h2] = ctx.home.players;
    await send({
      type: "innings.start",
      striker: h1!.id,
      nonStriker: h2!.id,
      bowler: ctx.away.players[0]!.id,
    });
    await send({ type: "delivery", runs: 6 });
    const res = await call(
      app,
      "POST",
      `/matches/${ctx.match.id}/undo`,
      { expectedVersion: 2 },
      auth,
    );
    expect(res.json.version).toBe(1);
    expect((await call(app, "GET", `/matches/${ctx.match.id}`)).json.events).toHaveLength(1);
  });

  it("adds a late player to a squad and tells watchers", async () => {
    const heard: string[] = [];
    hub.subscribe(ctx.match.id, (m) => heard.push(m.type));
    const res = await call(
      app,
      "POST",
      `/matches/${ctx.match.id}/players`,
      { side: "away", name: "Late Arrival" },
      auth,
    );
    expect(res.status).toBe(201);
    expect(heard).toEqual(["player"]);
    const again = await call(
      app,
      "POST",
      `/matches/${ctx.match.id}/players`,
      { side: "away", name: "late arrival" },
      auth,
    );
    expect(again.json.player.id).toBe(res.json.player.id);
  });

  it("publishes every accepted ball to live watchers", async () => {
    const heard: unknown[] = [];
    hub.subscribe(ctx.match.id, (m) => heard.push(m));
    const [h1, h2] = ctx.home.players;
    await send({
      type: "innings.start",
      striker: h1!.id,
      nonStriker: h2!.id,
      bowler: ctx.away.players[0]!.id,
    });
    await send({ type: "delivery", runs: 2 });
    await send({ type: "delivery", runs: 99 });
    expect(heard).toEqual([
      expect.objectContaining({ type: "event", version: 1 }),
      { type: "event", version: 2, event: { type: "delivery", runs: 2 } },
    ]);
  });

  it("streams a snapshot then live events over SSE", async () => {
    const res = await app.request(`/api/matches/${ctx.match.id}/stream`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const read = async () => decoder.decode((await reader.read()).value);

    const first = await read();
    expect(first).toContain("event: snapshot");
    expect(first).toContain('"version":0');

    const [h1, h2] = ctx.home.players;
    await send({
      type: "innings.start",
      striker: h1!.id,
      nonStriker: h2!.id,
      bowler: ctx.away.players[0]!.id,
    });
    const second = await read();
    expect(second).toContain("event: event");
    expect(second).toContain('"innings.start"');
    await reader.cancel();
  });

  it("summarises the tournament: fixtures, table and leaders", async () => {
    const [h1, h2] = ctx.home.players;
    const [a1, a2] = ctx.away.players;
    await send({ type: "innings.start", striker: h1!.id, nonStriker: h2!.id, bowler: a1!.id });
    await send({ type: "delivery", runs: 6 });
    await send({ type: "innings.end" });
    await send({ type: "innings.start", striker: a1!.id, nonStriker: a2!.id, bowler: h1!.id });
    await send({ type: "delivery", runs: 1 });
    await send({ type: "innings.end" });

    const res = await call(app, "GET", `/tournaments/${ctx.slug}`);
    const [summary] = res.json.matches;
    expect(summary).toMatchObject({
      status: "complete",
      result: "Falcons won by 5 runs",
      winner: "home",
      scores: [
        { side: "home", runs: 6, wickets: 0, overs: "0.1" },
        { side: "away", runs: 1, wickets: 0, overs: "0.1" },
      ],
    });
    expect(res.json.standings[0]).toMatchObject({ teamId: ctx.home.id, points: 2, won: 1 });
    expect(res.json.leaders.batting[0]).toMatchObject({
      name: "F Player 1",
      runs: 6,
      teamId: ctx.home.id,
    });

    const blocked = await send({ type: "delivery", runs: 1 });
    expect(blocked.status).toBe(422);
  });
});
