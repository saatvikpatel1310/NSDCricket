import { oversLabel, pluralize, runRate } from "./format.ts";
import { otherSide } from "./reducer.ts";
import type {
  BallRecord,
  Dismissal,
  InningsState,
  MatchResult,
  MatchRules,
  MatchState,
  OverSummary,
  PlayerId,
  Side,
} from "./types.ts";

export type NameOf = (player: PlayerId | null | undefined) => string;
export type TeamNames = Record<Side, string>;

export interface ChaseEquation {
  target: number;
  runsNeeded: number;
  ballsLeft: number;
  wicketsLeft: number;
  requiredRate: number | null;
}

/** "Need 23 off 14 balls" maths for the side batting second. */
export function chaseEquation(state: MatchState): ChaseEquation | null {
  const inn = state.innings[1];
  if (!inn || inn.target === null) return null;
  const { rules } = state.setup;
  const ballsLeft = Math.max(0, rules.oversPerInnings * rules.ballsPerOver - inn.legalBalls);
  const runsNeeded = Math.max(0, inn.target - inn.runs);
  return {
    target: inn.target,
    runsNeeded,
    ballsLeft,
    wicketsLeft: Math.max(0, rules.playersPerSide - 1 - inn.wickets),
    requiredRate: ballsLeft > 0 ? (runsNeeded / ballsLeft) * rules.ballsPerOver : null,
  };
}

/** Score at the current run rate over the full quota of overs. */
export function projectedScore(inn: InningsState, rules: MatchRules): number | null {
  const rate = runRate(inn.runs, inn.legalBalls, rules.ballsPerOver);
  if (rate === null || inn.complete) return null;
  const ballsLeft = rules.oversPerInnings * rules.ballsPerOver - inn.legalBalls;
  return Math.round(inn.runs + (rate * ballsLeft) / rules.ballsPerOver);
}

/** The over in progress, or the one just finished if the next hasn't started. */
export function currentOver(inn: InningsState): OverSummary | null {
  return inn.overs.at(-1) ?? null;
}

export function resultText(result: MatchResult | null, teams: TeamNames): string | null {
  if (!result) return null;
  if (result.kind === "tied") return "Match tied";
  if (result.kind === "no-result")
    return result.reason ? `No result: ${result.reason}` : "No result";
  const winner = teams[result.winner];
  if ("runs" in result.margin) return `${winner} won by ${pluralize(result.margin.runs, "run")}`;
  const { wickets, ballsLeft } = result.margin;
  const tail = ballsLeft > 0 ? ` (${pluralize(ballsLeft, "ball")} left)` : "";
  return `${winner} won by ${pluralize(wickets, "wicket")}${tail}`;
}

/** One-line match situation for cards and tickers. */
export function situationText(state: MatchState, teams: TeamNames): string {
  if (state.result) return resultText(state.result, teams) ?? "";
  const inn = state.innings.at(-1);
  if (!inn) return "Yet to start";
  if (state.status === "innings-break") {
    const target = inn.runs + 1;
    return `Innings break · ${teams[otherSide(inn.battingSide)]} need ${target} to win`;
  }
  const chase = chaseEquation(state);
  if (chase && inn.index === 1) {
    return `${teams[inn.battingSide]} need ${pluralize(chase.runsNeeded, "run")} off ${pluralize(chase.ballsLeft, "ball")}`;
  }
  return `${teams[inn.battingSide]} batting`;
}

const DISMISSAL_SHORT: Record<Dismissal["kind"], string> = {
  bowled: "b",
  caught: "c",
  lbw: "lbw",
  stumped: "st",
  hitwicket: "hit wkt",
  runout: "run out",
  obstructing: "obstructing the field",
  retiredout: "retired out",
};

/** Scorecard-style dismissal: "c Mehta b Rao", "run out (Shah)", "lbw b Rao". */
export function dismissalText(dismissal: Dismissal | null, nameOf: NameOf): string {
  if (!dismissal) return "not out";
  const bowler = dismissal.bowler ? nameOf(dismissal.bowler) : null;
  const fielder = dismissal.fielder ? nameOf(dismissal.fielder) : null;
  switch (dismissal.kind) {
    case "bowled":
      return `b ${bowler}`;
    case "lbw":
      return `lbw b ${bowler}`;
    case "hitwicket":
      return `hit wkt b ${bowler}`;
    case "caught":
      if (fielder && dismissal.fielder === dismissal.bowler) return `c & b ${bowler}`;
      return fielder ? `c ${fielder} b ${bowler}` : `c ? b ${bowler}`;
    case "stumped":
      return fielder ? `st ${fielder} b ${bowler}` : `st b ${bowler}`;
    case "runout":
      return fielder ? `run out (${fielder})` : "run out";
    default:
      return DISMISSAL_SHORT[dismissal.kind];
  }
}

/** The glyph drawn on a ball chip: "4", "W", "1wd", "nb2", "•". */
export function ballGlyph(ball: BallRecord): string {
  if (ball.wicket) return ball.total > 0 ? `W+${ball.total}` : "W";
  switch (ball.extra) {
    case "wide":
      return ball.extraRuns > 1 ? `${ball.extraRuns}wd` : "wd";
    case "noball":
      return ball.batRuns > 0 ? `nb+${ball.batRuns}` : "nb";
    case "bye":
      return `${ball.extraRuns}b`;
    case "legbye":
      return `${ball.extraRuns}lb`;
    default:
      return ball.batRuns === 0 ? "•" : String(ball.batRuns);
  }
}

export type BallTone = "dot" | "run" | "four" | "six" | "wicket" | "extra";

export function ballTone(ball: BallRecord): BallTone {
  if (ball.wicket) return "wicket";
  if (ball.boundary && ball.batRuns === 6) return "six";
  if (ball.boundary && ball.batRuns === 4) return "four";
  if (ball.extra) return "extra";
  return ball.total === 0 ? "dot" : "run";
}

/**
 * "14.3" for a ball: the over and the legal ball count after it. A wide or
 * no-ball carries the number of the ball that will be re-bowled, as scorers
 * write it, so three wides before the fourth ball all read "14.4".
 */
export function ballLabel(ball: BallRecord): string {
  return `${ball.over}.${ball.legal ? ball.ballInOver : ball.ballInOver + 1}`;
}

export function inningsOversLabel(inn: InningsState, rules: MatchRules): string {
  return oversLabel(inn.legalBalls, rules.ballsPerOver);
}

/**
 * Cumulative runs after each over: the data behind a worm chart. An over in
 * progress is plotted at its fractional position, e.g. 4.5 after three balls.
 */
export function wormSeries(
  inn: InningsState,
  ballsPerOver = 6,
): { over: number; runs: number; wickets: number }[] {
  const points = [{ over: 0, runs: 0, wickets: 0 }];
  let runs = 0;
  let wickets = 0;
  for (const over of inn.overs) {
    runs += over.runs;
    wickets += over.wickets;
    const legal = over.balls.filter((b) => b.legal).length;
    const x = over.complete ? over.number + 1 : over.number + legal / ballsPerOver;
    points.push({ over: x, runs, wickets });
  }
  return points;
}
