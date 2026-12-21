import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aggregateStats, standings, type TournamentMatch } from "@crease/engine";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import { ZodError, type z } from "zod";
import { HttpError } from "./errors.ts";
import type { LiveHub, LiveMessage } from "./live.ts";
import {
  addMatchPlayerSchema,
  addPlayerSchema,
  appendEventSchema,
  createMatchSchema,
  createTeamSchema,
  createTournamentSchema,
  undoSchema,
} from "./schemas.ts";
import { keyMatches, secretMatches } from "./security.ts";
import type { Match, Store, TeamBadge } from "./store.ts";

export interface AppOptions {
  store: Store;
  hub: LiveHub;
  /** When set, creating tournaments, teams and matches requires this PIN. */
  adminPin?: string | null;
  /** Built web app to serve, with SPA fallback. */
  staticRoot?: string | null;
  /** Seconds between SSE keep-alive pings. */
  heartbeatSeconds?: number;
}

export function createApp(options: AppOptions) {
  const { store, hub, adminPin = null, staticRoot = null, heartbeatSeconds = 20 } = options;
  const app = new Hono();

  app.onError((error, c) => {
    if (error instanceof HttpError) {
      return c.json(
        { error: { code: error.code, message: error.message, ...error.details } },
        error.status,
      );
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return c.json(
        {
          error: {
            code: "invalid",
            message: issue?.message ?? "Invalid request.",
            field: issue?.path.join("."),
          },
        },
        400,
      );
    }
    console.error(error);
    return c.json({ error: { code: "internal", message: "Something went wrong." } }, 500);
  });

  app.use(
    "*",
    secureHeaders({
      crossOriginEmbedderPolicy: false,
      // The broadcast overlay is designed to be embedded in streaming software.
      xFrameOptions: false,
    }),
  );

  // --- Auth helpers ----------------------------------------------------------

  const requireAdmin = (c: Context) => {
    if (adminPin && !secretMatches(c.req.header("x-admin-pin"), adminPin)) {
      throw new HttpError(401, "admin_required", "Enter the organiser PIN to make changes.");
    }
  };

  const requireScorer = (c: Context, match: Match) => {
    const header = c.req.header("authorization") ?? "";
    const key = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!keyMatches(key, store.scorerKeyHash(match.id))) {
      throw new HttpError(403, "scorer_required", "This device does not have the scorer key.");
    }
  };

  const body = async <T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> => {
    const raw = await c.req.json().catch(() => {
      throw new HttpError(400, "invalid_json", "Request body must be JSON.");
    });
    return schema.parse(raw);
  };

  const publicMatch = (match: Match) => {
    const tournament = store.findTournament(match.tournamentId);
    return { ...match, tournament: { slug: tournament.slug, name: tournament.name } };
  };

  // --- API -------------------------------------------------------------------

  const api = new Hono();

  api.get("/health", (c) => c.json({ ok: true, adminPin: Boolean(adminPin) }));

  api.get("/tournaments", (c) => c.json({ tournaments: store.listTournaments() }));

  api.post("/tournaments", async (c) => {
    requireAdmin(c);
    const input = await body(c, createTournamentSchema);
    return c.json({ tournament: store.createTournament(input) }, 201);
  });

  api.get("/tournaments/:slug", (c) => {
    const tournament = store.findTournament(c.req.param("slug"));
    const teams = store.listTeams(tournament.id);
    const badges = new Map<string, TeamBadge>(
      teams.map(({ players: _players, tournamentId: _t, ...badge }) => [badge.id, badge]),
    );
    const matches = store.listMatches(tournament.id);
    const played: TournamentMatch[] = matches.map((m) => ({
      id: m.id,
      teams: { home: m.homeTeamId, away: m.awayTeamId },
      state: store.getState(m),
    }));

    const playerTeam = new Map<string, { name: string; teamId: string }>();
    for (const team of teams) {
      for (const p of team.players) playerTeam.set(p.id, { name: p.name, teamId: team.id });
    }
    const stats = aggregateStats(played);
    const named = <T extends { player: string }>(rows: T[]) =>
      rows.slice(0, 10).map((row) => ({ ...row, ...playerTeam.get(row.player) }));

    return c.json({
      tournament,
      teams,
      matches: matches.map((m) => store.summarize(m, badges)),
      standings: standings(
        played,
        teams.map((t) => t.id),
      ),
      leaders: { batting: named(stats.batting), bowling: named(stats.bowling) },
    });
  });

  api.post("/tournaments/:slug/teams", async (c) => {
    requireAdmin(c);
    const tournament = store.findTournament(c.req.param("slug"));
    const input = await body(c, createTeamSchema);
    return c.json({ team: store.createTeam(tournament.id, input) }, 201);
  });

  api.post("/teams/:id/players", async (c) => {
    requireAdmin(c);
    const team = store.getTeam(c.req.param("id"));
    const { name } = await body(c, addPlayerSchema);
    return c.json({ player: store.addPlayer(team.id, name) }, 201);
  });

  api.post("/tournaments/:slug/matches", async (c) => {
    requireAdmin(c);
    const tournament = store.findTournament(c.req.param("slug"));
    const input = await body(c, createMatchSchema);
    const { match, scorerKey } = store.createMatch(tournament.id, input);
    return c.json({ match: publicMatch(match), scorerKey }, 201);
  });

  api.get("/live", (c) => {
    const matches = store.listLiveMatches().map((m) => {
      const tournament = store.findTournament(m.tournamentId);
      return {
        ...store.summarize(m),
        tournament: { slug: tournament.slug, name: tournament.name },
      };
    });
    return c.json({ matches });
  });

  api.get("/matches/:id", (c) => {
    const match = store.getMatch(c.req.param("id"));
    return c.json({
      match: publicMatch(match),
      teams: { home: store.getTeam(match.homeTeamId), away: store.getTeam(match.awayTeamId) },
      events: store.getEvents(match.id),
    });
  });

  api.get("/matches/:id/scorer", (c) => {
    requireScorer(c, store.getMatch(c.req.param("id")));
    return c.body(null, 204);
  });

  api.post("/matches/:id/events", async (c) => {
    const match = store.getMatch(c.req.param("id"));
    requireScorer(c, match);
    const { expectedVersion, event } = await body(c, appendEventSchema);
    const state = store.appendEvent(match.id, expectedVersion, event);
    hub.publish(match.id, { type: "event", version: state.version, event });
    return c.json({ version: state.version, status: state.status });
  });

  api.post("/matches/:id/undo", async (c) => {
    const match = store.getMatch(c.req.param("id"));
    requireScorer(c, match);
    const { expectedVersion } = await body(c, undoSchema);
    const state = store.undo(match.id, expectedVersion);
    hub.publish(match.id, { type: "undo", version: state.version });
    return c.json({ version: state.version, status: state.status });
  });

  api.post("/matches/:id/players", async (c) => {
    const match = store.getMatch(c.req.param("id"));
    requireScorer(c, match);
    const { side, name } = await body(c, addMatchPlayerSchema);
    const player = store.addPlayer(side === "home" ? match.homeTeamId : match.awayTeamId, name);
    hub.publish(match.id, { type: "player", side, player });
    return c.json({ player }, 201);
  });

  api.get("/matches/:id/stream", (c) => {
    const match = store.getMatch(c.req.param("id"));
    // Read the snapshot and subscribe in the same tick, so no ball can slip between them.
    const snapshot = {
      type: "snapshot",
      version: match.version,
      events: store.getEvents(match.id),
      teams: { home: store.getTeam(match.homeTeamId), away: store.getTeam(match.awayTeamId) },
    };
    const queue: LiveMessage[] = [];
    let wake: (() => void) | null = null;
    const unsubscribe = hub.subscribe(match.id, (message) => {
      queue.push(message);
      wake?.();
    });

    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => {
        unsubscribe();
        wake?.();
      });
      try {
        await stream.writeSSE({ event: "snapshot", data: JSON.stringify(snapshot) });
        while (!stream.aborted) {
          while (queue.length > 0) {
            const message = queue.shift()!;
            await stream.writeSSE({ event: message.type, data: JSON.stringify(message) });
          }
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, heartbeatSeconds * 1000);
            wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
          wake = null;
          if (queue.length === 0 && !stream.aborted) {
            await stream.writeSSE({ event: "ping", data: String(Date.now()) });
          }
        }
      } finally {
        unsubscribe();
      }
    });
  });

  api.all("*", () => {
    throw new HttpError(404, "not_found", "No such endpoint.");
  });

  app.route("/api", api);

  // --- Web app ---------------------------------------------------------------

  if (staticRoot) {
    const indexHtml = readFileSync(join(staticRoot, "index.html"), "utf8");
    app.use(
      "/assets/*",
      serveStatic({
        root: staticRoot,
        onFound: (_path, c) => {
          c.header("Cache-Control", "public, max-age=31536000, immutable");
        },
      }),
    );
    app.use("*", serveStatic({ root: staticRoot }));
    app.get("*", (c) => c.html(indexHtml));
  }

  return app;
}
