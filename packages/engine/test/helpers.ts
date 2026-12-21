import { DEFAULT_RULES, replay } from "../src/index.ts";
import type {
  DeliveryEvent,
  DismissalKind,
  MatchEvent,
  MatchRules,
  MatchState,
} from "../src/types.ts";

/** A tiny, readable DSL for scripting matches in tests. */

export const rules = (overrides: Partial<MatchRules> = {}): MatchRules => ({
  ...DEFAULT_RULES,
  oversPerInnings: 2,
  playersPerSide: 4,
  maxOversPerBowler: null,
  ...overrides,
});

export function play(events: MatchEvent[], overrides: Partial<MatchRules> = {}): MatchState {
  return replay({ rules: rules(overrides), battingFirst: "home" }, events);
}

export const start = (striker = "h1", nonStriker = "h2", bowler = "a1"): MatchEvent => ({
  type: "innings.start",
  striker,
  nonStriker,
  bowler,
});

export const ball = (runs = 0, extra: Partial<DeliveryEvent> = {}): MatchEvent => ({
  type: "delivery",
  runs,
  ...extra,
});

export const dots = (count: number): MatchEvent[] => Array.from({ length: count }, () => ball(0));

export const wide = (runs = 0): MatchEvent => ball(runs, { extra: "wide" });
export const noball = (runs = 0): MatchEvent => ball(runs, { extra: "noball" });
export const bye = (runs: number): MatchEvent => ball(runs, { extra: "bye" });
export const legbye = (runs: number): MatchEvent => ball(runs, { extra: "legbye" });

export const out = (
  kind: DismissalKind,
  batter: string,
  extra: Partial<DeliveryEvent> & { fielder?: string } = {},
): MatchEvent => {
  const { fielder, ...rest } = extra;
  return { type: "delivery", runs: 0, ...rest, wicket: { kind, batter, fielder: fielder ?? null } };
};

export const batterIn = (player: string): MatchEvent => ({ type: "batter.in", player });
export const bowler = (player: string): MatchEvent => ({ type: "bowler.set", player });

export function inningsOf(state: MatchState, index = 0) {
  const inn = state.innings[index];
  if (!inn) throw new Error(`No innings ${index}`);
  return inn;
}

export function batterOf(state: MatchState, player: string, index = 0) {
  const card = inningsOf(state, index).batters.find((b) => b.player === player);
  if (!card) throw new Error(`No batter ${player}`);
  return card;
}

export function bowlerOf(state: MatchState, player: string, index = 0) {
  const card = inningsOf(state, index).bowlers.find((b) => b.player === player);
  if (!card) throw new Error(`No bowler ${player}`);
  return card;
}
