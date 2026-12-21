import { describe, expect, it } from "vitest";
import {
  ballGlyph,
  ballLabel,
  chaseEquation,
  describeBall,
  dismissalText,
  inningsCommentary,
  oversLabel,
  projectedScore,
  resultText,
  runRate,
  situationText,
  strikeRate,
  wormSeries,
} from "../src/index.ts";
import {
  ball,
  batterIn,
  dots,
  inningsOf,
  noball,
  out,
  play,
  rules,
  start,
  wide,
} from "./helpers.ts";

const teams = { home: "Falcons", away: "Rhinos" };
const nameOf = (id: string | null | undefined) => (id ? id.toUpperCase() : "?");

describe("formatting", () => {
  it("labels overs the cricket way", () => {
    expect(oversLabel(0)).toBe("0.0");
    expect(oversLabel(27)).toBe("4.3");
    expect(oversLabel(36)).toBe("6.0");
    expect(oversLabel(9, 8)).toBe("1.1");
  });

  it("computes rates and guards against zero balls", () => {
    expect(runRate(30, 18)).toBe(10);
    expect(runRate(0, 0)).toBeNull();
    expect(strikeRate(15, 10)).toBe(150);
    expect(strikeRate(4, 0)).toBeNull();
  });
});

describe("chase equation", () => {
  it("is absent in the first innings", () => {
    expect(chaseEquation(play([start(), ball(4)]))).toBeNull();
  });

  it("tracks runs, balls and wickets left", () => {
    const state = play([
      start(),
      ball(6),
      ball(6),
      { type: "innings.end" },
      start("a1", "a2", "h1"),
      ball(1),
      ball(2),
    ]);
    expect(chaseEquation(state)).toEqual({
      target: 13,
      runsNeeded: 10,
      ballsLeft: 10,
      wicketsLeft: 3,
      requiredRate: 6,
    });
    expect(situationText(state, teams)).toBe("Rhinos need 10 runs off 10 balls");
  });
});

describe("result text", () => {
  it("reads naturally for every kind of result", () => {
    expect(resultText({ kind: "won", winner: "home", margin: { runs: 1 } }, teams)).toBe(
      "Falcons won by 1 run",
    );
    expect(
      resultText({ kind: "won", winner: "away", margin: { wickets: 4, ballsLeft: 7 } }, teams),
    ).toBe("Rhinos won by 4 wickets (7 balls left)");
    expect(
      resultText({ kind: "won", winner: "away", margin: { wickets: 1, ballsLeft: 0 } }, teams),
    ).toBe("Rhinos won by 1 wicket");
    expect(resultText({ kind: "tied" }, teams)).toBe("Match tied");
    expect(resultText({ kind: "no-result", reason: "Rain" }, teams)).toBe("No result: Rain");
  });
});

describe("dismissal text", () => {
  it("matches scorecard conventions", () => {
    expect(dismissalText(null, nameOf)).toBe("not out");
    expect(dismissalText({ kind: "bowled", bowler: "a1", fielder: null }, nameOf)).toBe("b A1");
    expect(dismissalText({ kind: "caught", bowler: "a1", fielder: "a4" }, nameOf)).toBe(
      "c A4 b A1",
    );
    expect(dismissalText({ kind: "caught", bowler: "a1", fielder: "a1" }, nameOf)).toBe("c & b A1");
    expect(dismissalText({ kind: "lbw", bowler: "a1", fielder: null }, nameOf)).toBe("lbw b A1");
    expect(dismissalText({ kind: "stumped", bowler: "a1", fielder: "a5" }, nameOf)).toBe(
      "st A5 b A1",
    );
    expect(dismissalText({ kind: "runout", bowler: null, fielder: "a3" }, nameOf)).toBe(
      "run out (A3)",
    );
  });
});

describe("ball glyphs and commentary", () => {
  const state = play([
    start(),
    ball(0),
    ball(4),
    ball(6),
    wide(),
    noball(2),
    ball(0),
    out("caught", "h1", { fielder: "a4" }),
    batterIn("h3"),
  ]);
  const balls = inningsOf(state).balls;

  it("draws a compact glyph per ball", () => {
    expect(balls.map(ballGlyph)).toEqual(["•", "4", "6", "wd", "nb+2", "•", "W"]);
  });

  it("narrates the important moments", () => {
    const lines = balls.map((b) => describeBall(b, nameOf));
    expect(lines[1]?.headline).toBe("FOUR");
    expect(lines[2]?.headline).toBe("SIX");
    expect(lines[6]).toMatchObject({ headline: "OUT", tone: "wicket" });
    expect(lines[6]?.text).toContain("H1 c A4 b A1");
    expect(describeBall(balls[0]!, nameOf)).toEqual(describeBall(balls[0]!, nameOf));
  });

  it("adds end-of-over summaries, newest first", () => {
    const over = play([start(), ...dots(5), ball(4)]);
    const lines = inningsCommentary(inningsOf(over), nameOf);
    expect(lines[0]).toMatchObject({ tone: "over", label: "END 1" });
    expect(lines[0]?.text).toContain("4 runs");
    expect(lines).toHaveLength(7);
  });
});

describe("ball labels", () => {
  it("numbers extras after the ball they precede", () => {
    const state = play([start(), ball(1), ball(0), wide(), wide(), ball(4)]);
    expect(inningsOf(state).balls.map(ballLabel)).toEqual(["0.1", "0.2", "0.3", "0.3", "0.3"]);
  });
});

describe("charts data", () => {
  it("plots the worm per over, with a partial last over", () => {
    const state = play([
      start(),
      ...dots(5),
      ball(4),
      { type: "bowler.set", player: "a2" },
      ball(2),
      ball(1),
      ball(1),
    ]);
    expect(wormSeries(inningsOf(state))).toEqual([
      { over: 0, runs: 0, wickets: 0 },
      { over: 1, runs: 4, wickets: 0 },
      { over: 1.5, runs: 8, wickets: 0 },
    ]);
  });

  it("projects a final score from the current rate", () => {
    const state = play([start(), ball(6), ball(6), ball(6)], { oversPerInnings: 2 });
    expect(projectedScore(inningsOf(state), rules())).toBe(72);
  });
});
