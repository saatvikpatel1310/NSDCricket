import { applyEventInPlace, createMatch, currentInnings } from "./reducer.ts";
import { allowedDismissals, FIELDER_DISMISSALS } from "./rules.ts";
import type {
  DeliveryEvent,
  DismissalKind,
  MatchEvent,
  MatchSetup,
  MatchState,
  PlayerId,
  Side,
} from "./types.ts";

/** Small, fast, seedable PRNG (mulberry32), so simulations are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weighted<T>(rng: () => number, table: readonly (readonly [T, number])[]): T {
  const total = table.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [value, weight] of table) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return table.at(-1)![0];
}

export interface SimulateOptions {
  rng?: () => number;
  /** Stop after this many events, leaving the match live. */
  stopAfter?: number;
}

/**
 * Play a plausible match ball by ball, only ever emitting legal events.
 * Used to seed demo data and to fuzz the reducer's invariants.
 */
export function simulateMatch(
  setup: MatchSetup,
  rosters: Record<Side, PlayerId[]>,
  options: SimulateOptions = {},
): { events: MatchEvent[]; state: MatchState } {
  const rng = options.rng ?? Math.random;
  const { rules } = setup;
  const state = createMatch(setup);
  const events: MatchEvent[] = [];
  const push = (event: MatchEvent) => {
    applyEventInPlace(state, event);
    events.push(event);
  };

  // The last five in each list do most of the bowling, like a real XI.
  const bowlersFor = (side: Side) => rosters[side].slice(-Math.min(5, rosters[side].length - 1));

  const pickBowler = (side: Side, exclude: PlayerId | null): PlayerId => {
    const inn = currentInnings(state);
    const eligible = (p: PlayerId) => {
      if (p === exclude || p === inn?.striker || p === inn?.nonStriker) return false;
      const card = inn?.bowlers.find((b) => b.player === p);
      const overs = card ? Math.floor(card.legalBalls / rules.ballsPerOver) : 0;
      return rules.maxOversPerBowler === null || overs < rules.maxOversPerBowler;
    };
    const options = bowlersFor(side).filter(eligible);
    const pool = options.length > 0 ? options : rosters[side].filter(eligible);
    return pool[Math.floor(rng() * pool.length)]!;
  };

  while (state.pending?.kind !== "complete") {
    if (options.stopAfter !== undefined && events.length >= options.stopAfter) break;
    const pending = state.pending;

    if (pending?.kind === "openers") {
      const batting = rosters[pending.battingSide];
      const bowlingSide: Side = pending.battingSide === "home" ? "away" : "home";
      push({
        type: "innings.start",
        striker: batting[0]!,
        nonStriker: batting[1]!,
        bowler: pickBowler(bowlingSide, null),
      });
      continue;
    }

    const inn = currentInnings(state)!;
    if (pending?.kind === "batter") {
      const used = new Set(inn.batters.map((b) => b.player));
      const next = rosters[inn.battingSide].find((p) => !used.has(p));
      if (!next) {
        push({ type: "innings.end" });
        continue;
      }
      push({ type: "batter.in", player: next });
      continue;
    }
    if (pending?.kind === "bowler") {
      push({ type: "bowler.set", player: pickBowler(inn.bowlingSide, pending.exclude) });
      continue;
    }

    push(randomDelivery(state, rng, rosters[inn.bowlingSide]));
  }

  return { events, state };
}

function randomDelivery(state: MatchState, rng: () => number, fielders: PlayerId[]): DeliveryEvent {
  const inn = currentInnings(state)!;
  const { rules } = state.setup;
  const progress = inn.legalBalls / (rules.oversPerInnings * rules.ballsPerOver);
  const aggression = progress > 0.7 ? 1.6 : 1;

  const outcome = weighted(rng, [
    ["dot", 34 / aggression],
    ["1", 30],
    ["2", 8],
    ["3", 1],
    ["4", 9 * aggression],
    ["6", 4 * aggression],
    ["wide", 4],
    ["noball", 1.2],
    ["legbye", 2],
    ["bye", 1],
    ["wicket", 5 * aggression],
  ] as const);

  const freeHit = inn.freeHitNext;
  switch (outcome) {
    case "wide":
      return { type: "delivery", runs: rng() < 0.1 ? 4 : 0, extra: "wide", boundary: false };
    case "noball":
      return {
        type: "delivery",
        runs: weighted(rng, [
          [0, 4],
          [1, 3],
          [4, 2],
          [6, 1],
        ] as const),
        extra: "noball",
      };
    case "legbye":
    case "bye":
      return { type: "delivery", runs: rng() < 0.85 ? 1 : 4, extra: outcome, boundary: false };
    case "wicket": {
      const allowed = allowedDismissals(null, freeHit);
      const kind = weighted(
        rng,
        (
          [
            ["caught", 45],
            ["bowled", 28],
            ["lbw", 9],
            ["runout", 12],
            ["stumped", 6],
          ] as const
        ).filter(([k]) => allowed.includes(k as DismissalKind)),
      );
      const batter = kind === "runout" && rng() < 0.3 ? inn.nonStriker! : inn.striker!;
      const fielder =
        FIELDER_DISMISSALS.has(kind) || kind === "runout"
          ? fielders[Math.floor(rng() * fielders.length)]!
          : null;
      return {
        type: "delivery",
        runs: kind === "runout" && rng() < 0.4 ? 1 : 0,
        wicket: { kind, batter, fielder },
      };
    }
    case "dot":
      return { type: "delivery", runs: 0 };
    default:
      return { type: "delivery", runs: Number(outcome) };
  }
}
