import type { DismissalKind, ExtraKind, MatchRules } from "./types.ts";

/** Sensible defaults for a short-format school fixture. */
export const DEFAULT_RULES: MatchRules = {
  oversPerInnings: 8,
  playersPerSide: 11,
  ballsPerOver: 6,
  wideRuns: 1,
  noBallRuns: 1,
  freeHit: true,
  maxOversPerBowler: 2,
};

export interface RulesPreset {
  id: string;
  label: string;
  description: string;
  rules: MatchRules;
}

export const RULE_PRESETS: RulesPreset[] = [
  {
    id: "tape-6",
    label: "Tape ball · 6 overs",
    description: "Quick tape-ball fixture, 8 a side, 2 overs max per bowler.",
    rules: { ...DEFAULT_RULES, oversPerInnings: 6, playersPerSide: 8, maxOversPerBowler: 2 },
  },
  {
    id: "school-8",
    label: "School · 8 overs",
    description: "Standard school fixture, 11 a side, 2 overs max per bowler.",
    rules: { ...DEFAULT_RULES },
  },
  {
    id: "t10",
    label: "T10",
    description: "10 overs, 11 a side, 2 overs max per bowler.",
    rules: { ...DEFAULT_RULES, oversPerInnings: 10, maxOversPerBowler: 2 },
  },
  {
    id: "t20",
    label: "T20",
    description: "20 overs, 11 a side, 4 overs max per bowler.",
    rules: { ...DEFAULT_RULES, oversPerInnings: 20, maxOversPerBowler: 4 },
  },
];

/** Default per-bowler cap: one fifth of the innings, rounded up. */
export function defaultBowlerCap(oversPerInnings: number): number {
  return Math.max(1, Math.ceil(oversPerInnings / 5));
}

export function wicketsToFall(rules: MatchRules): number {
  return Math.max(1, rules.playersPerSide - 1);
}

/** Dismissals credited to the bowler in the scorebook. */
export const BOWLER_DISMISSALS: ReadonlySet<DismissalKind> = new Set([
  "bowled",
  "caught",
  "lbw",
  "stumped",
  "hitwicket",
]);

/** Dismissals that need a fielder named. */
export const FIELDER_DISMISSALS: ReadonlySet<DismissalKind> = new Set(["caught", "stumped"]);

/** Which dismissals the Laws allow on each kind of delivery. */
export function allowedDismissals(extra: ExtraKind | null, freeHit: boolean): DismissalKind[] {
  if (extra === "noball" || freeHit) return ["runout", "obstructing"];
  if (extra === "wide") return ["stumped", "runout", "hitwicket", "obstructing"];
  return ["bowled", "caught", "lbw", "stumped", "hitwicket", "runout", "obstructing"];
}

export function validateRules(rules: MatchRules): string[] {
  const problems: string[] = [];
  const intIn = (value: number, min: number, max: number) =>
    Number.isInteger(value) && value >= min && value <= max;
  if (!intIn(rules.oversPerInnings, 1, 50)) problems.push("Overs per innings must be 1-50.");
  if (!intIn(rules.playersPerSide, 2, 15)) problems.push("Players per side must be 2-15.");
  if (!intIn(rules.ballsPerOver, 1, 10)) problems.push("Balls per over must be 1-10.");
  if (!intIn(rules.wideRuns, 0, 5)) problems.push("Wide penalty must be 0-5.");
  if (!intIn(rules.noBallRuns, 0, 5)) problems.push("No-ball penalty must be 0-5.");
  if (rules.maxOversPerBowler !== null && !intIn(rules.maxOversPerBowler, 1, 50)) {
    problems.push("Bowler limit must be at least 1 over.");
  }
  return problems;
}
