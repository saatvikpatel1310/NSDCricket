import { describe, expect, it } from "vitest";
import { applyEvent, createMatch, replay, ScoringError, validateEvent } from "../src/index.ts";
import {
  ball,
  batterIn,
  batterOf,
  bowler,
  bowlerOf,
  bye,
  dots,
  inningsOf,
  legbye,
  noball,
  out,
  play,
  rules,
  start,
  wide,
} from "./helpers.ts";

describe("starting an innings", () => {
  it("waits for openers before anything else", () => {
    const state = play([]);
    expect(state.status).toBe("upcoming");
    expect(state.pending).toEqual({ kind: "openers", battingSide: "home" });
    expect(() => play([ball(1)])).toThrow(ScoringError);
  });

  it("puts the openers and bowler in place", () => {
    const state = play([start()]);
    const inn = inningsOf(state);
    expect(state.status).toBe("live");
    expect(state.pending).toBeNull();
    expect(inn.striker).toBe("h1");
    expect(inn.nonStriker).toBe("h2");
    expect(inn.bowler).toBe("a1");
    expect(inn.battingSide).toBe("home");
  });

  it("rejects the same player opening at both ends", () => {
    expect(() => play([start("h1", "h1")])).toThrow(/different players/);
  });
});

describe("runs off the bat", () => {
  it("credits the striker and the bowler", () => {
    const state = play([start(), ball(2), ball(4)]);
    const inn = inningsOf(state);
    expect(inn.runs).toBe(6);
    expect(inn.legalBalls).toBe(2);
    expect(batterOf(state, "h1")).toMatchObject({ runs: 6, balls: 2, fours: 1 });
    expect(bowlerOf(state, "a1")).toMatchObject({ runs: 6, legalBalls: 2 });
  });

  it("rotates the strike on odd runs only", () => {
    expect(inningsOf(play([start(), ball(1)])).striker).toBe("h2");
    expect(inningsOf(play([start(), ball(2)])).striker).toBe("h1");
    expect(inningsOf(play([start(), ball(3)])).striker).toBe("h2");
  });

  it("does not rotate on a boundary, and counts sixes", () => {
    const state = play([start(), ball(6)]);
    expect(inningsOf(state).striker).toBe("h1");
    expect(batterOf(state, "h1").sixes).toBe(1);
    expect(bowlerOf(state, "a1").sixes).toBe(1);
  });

  it("treats an all-run four as runs, not a boundary", () => {
    const state = play([start(), ball(4, { boundary: false })]);
    expect(batterOf(state, "h1").fours).toBe(0);
    expect(batterOf(state, "h1").runs).toBe(4);
  });

  it("counts dot balls for batter and bowler", () => {
    const state = play([start(), ball(0), ball(0)]);
    expect(batterOf(state, "h1").dots).toBe(2);
    expect(bowlerOf(state, "a1").dots).toBe(2);
  });

  it("rejects impossible run counts", () => {
    expect(() => play([start(), ball(-1)])).toThrow(/whole number/);
    expect(() => play([start(), ball(1.5)])).toThrow(/whole number/);
    expect(() => play([start(), ball(13)])).toThrow(/whole number/);
  });
});

describe("extras", () => {
  it("a wide is a penalty run, not a legal ball, and not faced", () => {
    const state = play([start(), wide()]);
    const inn = inningsOf(state);
    expect(inn.runs).toBe(1);
    expect(inn.legalBalls).toBe(0);
    expect(inn.extras).toMatchObject({ wides: 1, total: 1 });
    expect(batterOf(state, "h1").balls).toBe(0);
    expect(bowlerOf(state, "a1")).toMatchObject({ runs: 1, wides: 1, legalBalls: 0 });
  });

  it("runs taken off a wide count as wides and rotate strike", () => {
    const state = play([start(), wide(1)]);
    const inn = inningsOf(state);
    expect(inn.runs).toBe(2);
    expect(inn.extras.wides).toBe(2);
    expect(inn.striker).toBe("h2");
  });

  it("honours a custom wide penalty", () => {
    expect(inningsOf(play([start(), wide()], { wideRuns: 2 })).runs).toBe(2);
  });

  it("a no-ball credits the batter's runs and is faced", () => {
    const state = play([start(), noball(4)]);
    const inn = inningsOf(state);
    expect(inn.runs).toBe(5);
    expect(inn.extras).toMatchObject({ noballs: 1, total: 1 });
    expect(inn.legalBalls).toBe(0);
    expect(batterOf(state, "h1")).toMatchObject({ runs: 4, balls: 1, fours: 1 });
    expect(bowlerOf(state, "a1")).toMatchObject({ runs: 5, noballs: 1 });
  });

  it("byes and leg byes are extras the bowler is not charged for", () => {
    const state = play([start(), bye(2), legbye(1)]);
    const inn = inningsOf(state);
    expect(inn.runs).toBe(3);
    expect(inn.extras).toMatchObject({ byes: 2, legbyes: 1, total: 3 });
    expect(inn.legalBalls).toBe(2);
    expect(bowlerOf(state, "a1")).toMatchObject({ runs: 0, dots: 2 });
    // Neither counts as runs off the bat, but both are balls faced.
    expect(batterOf(state, "h1")).toMatchObject({ runs: 0, balls: 2 });
    expect(inningsOf(state).striker).toBe("h2");
  });
});

describe("free hits", () => {
  it("follows a no-ball and survives a wide", () => {
    let state = play([start(), noball()]);
    expect(inningsOf(state).freeHitNext).toBe(true);
    state = applyEvent(state, wide());
    expect(inningsOf(state).freeHitNext).toBe(true);
    state = applyEvent(state, ball(1));
    expect(inningsOf(state).freeHitNext).toBe(false);
    expect(inningsOf(state).balls.at(-1)?.freeHit).toBe(true);
  });

  it("only allows a run out on a free hit", () => {
    expect(() => play([start(), noball(), out("bowled", "h1")])).toThrow(/cannot be out bowled/);
    const state = play([start(), noball(), out("runout", "h1")]);
    expect(inningsOf(state).wickets).toBe(1);
  });

  it("can be switched off", () => {
    const state = play([start(), noball()], { freeHit: false });
    expect(inningsOf(state).freeHitNext).toBe(false);
  });
});

describe("overs", () => {
  it("swaps ends and asks for a new bowler after six legal balls", () => {
    const state = play([start(), ...dots(5), ball(1)]);
    const inn = inningsOf(state);
    // h1 ran a single to the non-striker's end, then ends were swapped.
    expect(inn.striker).toBe("h1");
    expect(inn.bowler).toBeNull();
    expect(state.pending).toEqual({ kind: "bowler", exclude: "a1" });
    expect(inn.overs[0]?.complete).toBe(true);
  });

  it("extras do not count towards the six", () => {
    const state = play([start(), ...dots(5), wide(), noball()]);
    expect(inningsOf(state).legalBalls).toBe(5);
    expect(state.pending).toBeNull();
  });

  it("forbids the same bowler twice in a row", () => {
    expect(() => play([start(), ...dots(6), bowler("a1")])).toThrow(/two overs in a row/);
    const state = play([start(), ...dots(6), bowler("a2")]);
    expect(inningsOf(state).bowler).toBe("a2");
  });

  it("records a maiden only when nothing is charged to the bowler", () => {
    expect(bowlerOf(play([start(), ...dots(6)]), "a1").maidens).toBe(1);
    expect(bowlerOf(play([start(), legbye(1), ...dots(5)]), "a1").maidens).toBe(1);
    expect(bowlerOf(play([start(), wide(), ...dots(6)]), "a1").maidens).toBe(0);
  });

  it("enforces the per-bowler over limit", () => {
    const events = [start(), ...dots(6), bowler("a2"), ...dots(6), bowler("a1")];
    expect(() => play(events, { oversPerInnings: 5, maxOversPerBowler: 1 })).toThrow(
      /already bowled their 1 over\./,
    );
  });

  it("allows a mid-over change, without awarding a split maiden", () => {
    const state = play([start(), ...dots(3), bowler("a2"), ...dots(3)]);
    expect(bowlerOf(state, "a1").legalBalls).toBe(3);
    expect(bowlerOf(state, "a2").legalBalls).toBe(3);
    expect(bowlerOf(state, "a2").maidens).toBe(0);
    expect(state.pending).toEqual({ kind: "bowler", exclude: "a2" });
  });
});

describe("wickets", () => {
  it("credits the bowler and asks for a new batter", () => {
    const state = play([start(), out("bowled", "h1")]);
    const inn = inningsOf(state);
    expect(inn.wickets).toBe(1);
    expect(inn.striker).toBeNull();
    expect(state.pending).toEqual({ kind: "batter" });
    expect(bowlerOf(state, "a1").wickets).toBe(1);
    expect(batterOf(state, "h1")).toMatchObject({
      status: "out",
      balls: 1,
      dismissal: { kind: "bowled", bowler: "a1", fielder: null },
    });
    expect(inn.fallOfWickets).toEqual([{ wicket: 1, runs: 0, legalBalls: 1, player: "h1" }]);
  });

  it("blocks the next ball until the new batter arrives", () => {
    expect(() => play([start(), out("bowled", "h1"), ball(1)])).toThrow(/new batter/);
    const state = play([start(), out("bowled", "h1"), batterIn("h3")]);
    expect(inningsOf(state).striker).toBe("h3");
    expect(batterOf(state, "h3").position).toBe(3);
  });

  it("brings the new batter on strike after a catch", () => {
    const state = play([start(), out("caught", "h1", { fielder: "a4" }), batterIn("h3")]);
    expect(inningsOf(state).striker).toBe("h3");
    expect(batterOf(state, "h1").dismissal).toMatchObject({ kind: "caught", fielder: "a4" });
  });

  it("run outs are not credited to the bowler, and count completed runs", () => {
    const state = play([start(), out("runout", "h2", { runs: 1, fielder: "a3" })]);
    const inn = inningsOf(state);
    expect(inn.runs).toBe(1);
    expect(batterOf(state, "h1").runs).toBe(1);
    expect(bowlerOf(state, "a1").wickets).toBe(0);
    // One run was completed so the batters crossed: h1 is now at the far end and
    // h2 was run out at the striker's end.
    expect(inn.striker).toBeNull();
    expect(inn.nonStriker).toBe("h1");
  });

  it("only lets the non-striker be run out", () => {
    expect(() => play([start(), out("lbw", "h2")])).toThrow(/non-striker/);
  });

  it("allows a stumping off a wide but not lbw", () => {
    expect(() => play([start(), out("lbw", "h1", { extra: "wide" })])).toThrow(/off a wide/);
    const state = play([start(), out("stumped", "h1", { extra: "wide", fielder: "a5" })]);
    expect(inningsOf(state).runs).toBe(1);
    expect(inningsOf(state).wickets).toBe(1);
  });

  it("rejects a batter who is already out", () => {
    expect(() => play([start(), out("bowled", "h1"), batterIn("h1")])).toThrow(/already out/);
  });

  it("tracks partnerships across a wicket", () => {
    const state = play([start(), ball(4), ball(1), out("bowled", "h2"), batterIn("h3"), ball(2)]);
    const [first, second] = inningsOf(state).partnerships;
    expect(first).toMatchObject({
      batters: ["h1", "h2"],
      runs: 5,
      contributions: [5, 0],
      active: false,
    });
    expect(second).toMatchObject({
      batters: ["h1", "h3"],
      runs: 2,
      contributions: [0, 2],
      active: true,
    });
  });
});

describe("retirements", () => {
  it("a retired-hurt batter can come back later", () => {
    const state = play([
      start(),
      ball(2),
      { type: "batter.retire", batter: "h1", out: false },
      batterIn("h3"),
      out("bowled", "h3"),
      batterIn("h1"),
    ]);
    expect(inningsOf(state).wickets).toBe(1);
    expect(batterOf(state, "h1")).toMatchObject({ status: "batting", runs: 2 });
  });

  it("retired out counts as a wicket", () => {
    const state = play([start(), { type: "batter.retire", batter: "h2", out: true }]);
    expect(inningsOf(state).wickets).toBe(1);
    expect(batterOf(state, "h2").dismissal?.kind).toBe("retiredout");
  });
});

describe("innings and match completion", () => {
  const allOut = [
    start(),
    out("bowled", "h1"),
    batterIn("h3"),
    out("bowled", "h3"),
    batterIn("h4"),
    out("bowled", "h4"),
  ];

  it("ends the innings when wickets run out (players - 1)", () => {
    const state = play(allOut);
    expect(inningsOf(state)).toMatchObject({ complete: true, endReason: "all-out", wickets: 3 });
    expect(state.status).toBe("innings-break");
    expect(state.pending).toEqual({ kind: "openers", battingSide: "away" });
  });

  it("ends the innings when the overs run out", () => {
    const state = play([start(), ...dots(6), bowler("a2"), ...dots(6)]);
    expect(inningsOf(state).endReason).toBe("overs");
  });

  it("sets the target for the second innings", () => {
    const state = play([
      start(),
      ball(4),
      ball(6),
      { type: "innings.end" },
      start("a1", "a2", "h1"),
    ]);
    expect(inningsOf(state, 1)).toMatchObject({ target: 11, battingSide: "away" });
  });

  it("finishes the match as soon as the target is passed", () => {
    const state = play([
      start(),
      ball(4),
      { type: "innings.end" },
      start("a1", "a2", "h1"),
      ball(2),
      ball(3),
    ]);
    expect(state.status).toBe("complete");
    expect(inningsOf(state, 1).endReason).toBe("target");
    expect(state.result).toEqual({
      kind: "won",
      winner: "away",
      margin: { wickets: 3, ballsLeft: 10 },
    });
    expect(() => applyEvent(state, ball(1))).toThrow(/already complete/);
  });

  it("declares a win by runs when the chase falls short", () => {
    const state = play([
      ...allOut.slice(0, 1),
      ball(6),
      { type: "innings.end" },
      start("a1", "a2", "h1"),
      ball(2),
      { type: "innings.end" },
    ]);
    expect(state.result).toEqual({ kind: "won", winner: "home", margin: { runs: 4 } });
  });

  it("recognises a tie", () => {
    const state = play([
      start(),
      ball(2),
      { type: "innings.end" },
      start("a1", "a2", "h1"),
      ball(2),
      { type: "innings.end" },
    ]);
    expect(state.result).toEqual({ kind: "tied" });
  });

  it("can be abandoned with a reason", () => {
    const state = play([start(), ball(1), { type: "match.abandon", reason: "Rain" }]);
    expect(state.status).toBe("complete");
    expect(state.result).toEqual({ kind: "no-result", reason: "Rain" });
  });
});

describe("purity", () => {
  it("applyEvent never mutates its input", () => {
    const before = play([start(), ball(1)]);
    const snapshot = structuredClone(before);
    applyEvent(before, ball(4));
    expect(before).toEqual(snapshot);
  });

  it("validateEvent reports errors without throwing", () => {
    const state = createMatch({ rules: rules(), battingFirst: "home" });
    expect(validateEvent(state, ball(1))).toEqual({
      ok: false,
      error: "No innings is in progress.",
    });
    expect(validateEvent(state, start())).toEqual({ ok: true });
  });

  it("counts the events applied as the version", () => {
    const state = replay({ rules: rules(), battingFirst: "away" }, [
      start("a1", "a2", "h1"),
      ball(1),
    ]);
    expect(state.version).toBe(2);
    expect(inningsOf(state).battingSide).toBe("away");
  });
});
