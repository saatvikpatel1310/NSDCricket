import { describe, expect, it } from "vitest";
import {
  applyEvent,
  chargedToBowler,
  createMatch,
  DEFAULT_RULES,
  type MatchRules,
  type MatchSetup,
  RULE_PRESETS,
  replay,
  seededRandom,
  simulateMatch,
} from "../src/index.ts";

const roster = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

function simulate(seed: number, rules: MatchRules = DEFAULT_RULES) {
  const setup: MatchSetup = { rules, battingFirst: seed % 2 === 0 ? "home" : "away" };
  const rosters = {
    home: roster("h", rules.playersPerSide),
    away: roster("a", rules.playersPerSide),
  };
  return { setup, ...simulateMatch(setup, rosters, { rng: seededRandom(seed) }) };
}

/**
 * Fuzz the reducer with hundreds of simulated matches and check the
 * accounting identities every real scorebook must satisfy.
 */
describe.each(RULE_PRESETS.map((p) => [p.label, p.rules] as const))(
  "invariants: %s",
  (_, rules) => {
    const seeds = Array.from({ length: 50 }, (_, i) => i + 1);

    it.each(seeds)("seed %i", (seed) => {
      const { setup, events, state } = simulate(seed, rules);
      expect(state.status).toBe("complete");
      expect(state.result).not.toBeNull();
      expect(state.version).toBe(events.length);

      for (const inn of state.innings) {
        const batRuns = inn.batters.reduce((s, b) => s + b.runs, 0);
        const { wides, noballs, byes, legbyes, total } = inn.extras;

        // Total = runs off the bat + extras, and the extras add up.
        expect(wides + noballs + byes + legbyes).toBe(total);
        expect(inn.runs).toBe(batRuns + total);

        // Bowlers are charged everything except byes and leg byes.
        const bowlerRuns = inn.bowlers.reduce((s, b) => s + b.runs, 0);
        expect(bowlerRuns).toBe(inn.runs - byes - legbyes);
        expect(inn.balls.reduce((s, b) => s + chargedToBowler(b), 0)).toBe(bowlerRuns);

        // Legal balls agree everywhere.
        expect(inn.bowlers.reduce((s, b) => s + b.legalBalls, 0)).toBe(inn.legalBalls);
        expect(inn.balls.filter((b) => b.legal).length).toBe(inn.legalBalls);
        expect(inn.legalBalls).toBeLessThanOrEqual(rules.oversPerInnings * rules.ballsPerOver);

        // Wickets agree everywhere.
        expect(inn.batters.filter((b) => b.status === "out").length).toBe(inn.wickets);
        expect(inn.fallOfWickets).toHaveLength(inn.wickets);
        expect(inn.wickets).toBeLessThanOrEqual(rules.playersPerSide - 1);

        // Partnerships account for every run.
        expect(inn.partnerships.reduce((s, p) => s + p.runs, 0)).toBe(inn.runs);

        // Over totals add up and no over has too many legal balls.
        expect(inn.overs.reduce((s, o) => s + o.runs, 0)).toBe(inn.runs);
        for (const over of inn.overs) {
          expect(over.balls.filter((b) => b.legal).length).toBeLessThanOrEqual(rules.ballsPerOver);
        }

        // Nobody bowls consecutive overs or beyond the cap.
        const overBowlers = inn.overs.map((o) => o.bowler);
        for (let i = 1; i < overBowlers.length; i++) {
          expect(overBowlers[i]).not.toBe(overBowlers[i - 1]);
        }
        if (rules.maxOversPerBowler !== null) {
          for (const b of inn.bowlers) {
            expect(b.legalBalls).toBeLessThanOrEqual(rules.maxOversPerBowler * rules.ballsPerOver);
          }
        }
      }

      // Replaying from scratch equals applying one event at a time.
      let incremental = createMatch(setup);
      for (const event of events) incremental = applyEvent(incremental, event);
      expect(incremental).toEqual(replay(setup, events));

      // Undo is "replay without the last event".
      const undone = replay(setup, events.slice(0, -1));
      expect(undone.version).toBe(events.length - 1);
      expect(applyEvent(undone, events.at(-1)!)).toEqual(state);
    });
  },
);

describe("simulator", () => {
  it("is reproducible for a given seed", () => {
    expect(simulate(42).events).toEqual(simulate(42).events);
  });

  it("can stop part-way through a match", () => {
    const setup: MatchSetup = { rules: DEFAULT_RULES, battingFirst: "home" };
    const { state } = simulateMatch(
      setup,
      { home: roster("h", 11), away: roster("a", 11) },
      { rng: seededRandom(7), stopAfter: 30 },
    );
    expect(state.version).toBe(30);
    expect(state.status).toBe("live");
  });
});
