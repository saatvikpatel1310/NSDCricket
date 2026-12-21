import { describe, expect, it } from "vitest";
import { aggregateStats, formatNrr, standings, type TournamentMatch } from "../src/index.ts";
import { ball, batterIn, dots, out, play, start } from "./helpers.ts";

const fixture = (
  id: string,
  home: string,
  away: string,
  events: Parameters<typeof play>[0],
): TournamentMatch => ({
  id,
  teams: { home, away },
  state: play(events),
});

// Falcons 12/0 in 2 overs beat Rhinos 6/3 (all out, 2 balls) by 6 runs.
const falconsWin = fixture("m1", "falcons", "rhinos", [
  start(),
  ...dots(4),
  ball(6),
  ball(6),
  { type: "bowler.set", player: "a2" },
  ...dots(6),
  start("a1", "a2", "h1"),
  ball(6),
  out("bowled", "a1"),
  batterIn("a3"),
  out("bowled", "a3"),
  batterIn("a4"),
  out("bowled", "a4"),
]);

// Tigers v Falcons tied on 4.
const tie = fixture("m2", "tigers", "falcons", [
  start("t1", "t2", "f1"),
  ball(4),
  { type: "innings.end" },
  start("f1", "f2", "t1"),
  ball(4),
  { type: "innings.end" },
]);

const live = fixture("m3", "tigers", "rhinos", [start("t1", "t2", "r1"), ball(4)]);

describe("standings", () => {
  const table = standings([falconsWin, tie, live], ["falcons", "rhinos", "tigers", "eagles"]);
  const row = (id: string) => table.find((r) => r.teamId === id)!;

  it("awards points for wins and ties and ignores live matches", () => {
    expect(row("falcons")).toMatchObject({
      played: 2,
      won: 1,
      tied: 1,
      points: 3,
      form: ["W", "T"],
    });
    expect(row("rhinos")).toMatchObject({ played: 1, lost: 1, points: 0, form: ["L"] });
    expect(row("tigers")).toMatchObject({ played: 1, tied: 1, points: 1 });
    expect(row("eagles")).toMatchObject({ played: 0, points: 0, nrr: null });
  });

  it("charges an all-out side its full quota of overs for NRR", () => {
    // Rhinos: scored 6 in (all out → 12 balls), conceded 12 in 12 balls.
    expect(row("rhinos").ballsFaced).toBe(12);
    expect(row("rhinos").nrr).toBeCloseTo(3 - 6, 6);
  });

  it("orders by points, then net run rate", () => {
    expect(table.map((r) => r.teamId)).toEqual(["falcons", "tigers", "eagles", "rhinos"]);
  });

  it("formats NRR with an explicit sign", () => {
    expect(formatNrr(1.5)).toBe("+1.500");
    expect(formatNrr(-0.25)).toBe("-0.250");
    expect(formatNrr(null)).toBe("-");
  });
});

describe("leaderboards", () => {
  const { batting, bowling } = aggregateStats([falconsWin, tie, live]);

  it("ranks run scorers, live matches included", () => {
    expect(batting[0]).toMatchObject({
      player: "h1",
      runs: 12,
      sixes: 2,
      highest: { runs: 12, notOut: true },
    });
    expect(batting.find((b) => b.player === "t1")).toMatchObject({ innings: 2, runs: 8 });
  });

  it("ranks wicket takers, then economy", () => {
    expect(bowling[0]).toMatchObject({ player: "h1", wickets: 3, best: { wickets: 3, runs: 6 } });
  });
});
