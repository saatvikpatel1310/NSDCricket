import { wicketsToFall } from "./rules.ts";
import type { InningsState, MatchState, PlayerId, Side } from "./types.ts";

export interface TournamentMatch {
  id: string;
  /** Team id for each side of the fixture. */
  teams: Record<Side, string>;
  state: MatchState;
}

export interface PointsSystem {
  win: number;
  tie: number;
  noResult: number;
}

export const DEFAULT_POINTS: PointsSystem = { win: 2, tie: 1, noResult: 1 };

export type FormResult = "W" | "L" | "T" | "N";

export interface StandingRow {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  /** Net run rate, or `null` until the team has a decided result. */
  nrr: number | null;
  /** Most recent last. */
  form: FormResult[];
}

/**
 * League table from completed matches. Net run rate follows the standard
 * convention: a side bowled out is charged its full quota of overs.
 */
export function standings(
  matches: readonly TournamentMatch[],
  teamIds: readonly string[],
  points: PointsSystem = DEFAULT_POINTS,
): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  const row = (teamId: string) => {
    let existing = rows.get(teamId);
    if (!existing) {
      existing = {
        teamId,
        played: 0,
        won: 0,
        lost: 0,
        tied: 0,
        noResult: 0,
        points: 0,
        runsFor: 0,
        ballsFaced: 0,
        runsAgainst: 0,
        ballsBowled: 0,
        nrr: null,
        form: [],
      };
      rows.set(teamId, existing);
    }
    return existing;
  };
  for (const id of teamIds) row(id);

  for (const match of matches) {
    const { state } = match;
    if (state.status !== "complete" || !state.result) continue;
    const home = row(match.teams.home);
    const away = row(match.teams.away);
    home.played += 1;
    away.played += 1;

    const { result } = state;
    if (result.kind === "no-result") {
      for (const r of [home, away]) {
        r.noResult += 1;
        r.points += points.noResult;
        r.form.push("N");
      }
      continue;
    }
    if (result.kind === "tied") {
      for (const r of [home, away]) {
        r.tied += 1;
        r.points += points.tie;
        r.form.push("T");
      }
    } else {
      const winner = result.winner === "home" ? home : away;
      const loser = result.winner === "home" ? away : home;
      winner.won += 1;
      winner.points += points.win;
      winner.form.push("W");
      loser.lost += 1;
      loser.form.push("L");
    }

    const { rules } = state.setup;
    const quota = rules.oversPerInnings * rules.ballsPerOver;
    for (const inn of state.innings) {
      const batting = row(match.teams[inn.battingSide]);
      const bowling = row(match.teams[inn.bowlingSide]);
      const balls = inn.wickets >= wicketsToFall(rules) ? quota : inn.legalBalls;
      batting.runsFor += inn.runs;
      batting.ballsFaced += balls;
      bowling.runsAgainst += inn.runs;
      bowling.ballsBowled += balls;
    }
  }

  for (const r of rows.values()) {
    if (r.ballsFaced > 0 && r.ballsBowled > 0) {
      r.nrr = (r.runsFor / r.ballsFaced) * 6 - (r.runsAgainst / r.ballsBowled) * 6;
    }
  }

  return [...rows.values()].sort(
    (a, b) =>
      b.points - a.points ||
      (b.nrr ?? Number.NEGATIVE_INFINITY) - (a.nrr ?? Number.NEGATIVE_INFINITY) ||
      b.won - a.won ||
      a.teamId.localeCompare(b.teamId),
  );
}

export function formatNrr(nrr: number | null): string {
  if (nrr === null) return "-";
  const fixed = nrr.toFixed(3);
  return nrr > 0 ? `+${fixed}` : fixed;
}

// ---------------------------------------------------------------------------
// Leaderboards
// ---------------------------------------------------------------------------

export interface BattingAggregate {
  player: PlayerId;
  innings: number;
  notOuts: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  highest: { runs: number; notOut: boolean } | null;
}

export interface BowlingAggregate {
  player: PlayerId;
  innings: number;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  dots: number;
  best: { wickets: number; runs: number } | null;
}

export interface Leaderboards {
  batting: BattingAggregate[];
  bowling: BowlingAggregate[];
}

/** Career numbers for every player across a set of matches, live ones included. */
export function aggregateStats(matches: readonly TournamentMatch[]): Leaderboards {
  const batting = new Map<PlayerId, BattingAggregate>();
  const bowling = new Map<PlayerId, BowlingAggregate>();

  const eachInnings = (fn: (inn: InningsState) => void) => {
    for (const match of matches) for (const inn of match.state.innings) fn(inn);
  };

  eachInnings((inn) => {
    for (const card of inn.batters) {
      let agg = batting.get(card.player);
      if (!agg) {
        agg = {
          player: card.player,
          innings: 0,
          notOuts: 0,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          highest: null,
        };
        batting.set(card.player, agg);
      }
      const notOut = card.status !== "out";
      agg.innings += 1;
      if (notOut) agg.notOuts += 1;
      agg.runs += card.runs;
      agg.balls += card.balls;
      agg.fours += card.fours;
      agg.sixes += card.sixes;
      const best = agg.highest;
      if (!best || card.runs > best.runs || (card.runs === best.runs && notOut && !best.notOut)) {
        agg.highest = { runs: card.runs, notOut };
      }
    }
    for (const card of inn.bowlers) {
      if (card.legalBalls === 0 && card.runs === 0 && card.wickets === 0) continue;
      let agg = bowling.get(card.player);
      if (!agg) {
        agg = {
          player: card.player,
          innings: 0,
          legalBalls: 0,
          runs: 0,
          wickets: 0,
          maidens: 0,
          dots: 0,
          best: null,
        };
        bowling.set(card.player, agg);
      }
      agg.innings += 1;
      agg.legalBalls += card.legalBalls;
      agg.runs += card.runs;
      agg.wickets += card.wickets;
      agg.maidens += card.maidens;
      agg.dots += card.dots;
      const best = agg.best;
      if (
        !best ||
        card.wickets > best.wickets ||
        (card.wickets === best.wickets && card.runs < best.runs)
      ) {
        agg.best = { wickets: card.wickets, runs: card.runs };
      }
    }
  });

  return {
    batting: [...batting.values()].sort(
      (a, b) => b.runs - a.runs || a.balls - b.balls || b.sixes - a.sixes,
    ),
    bowling: [...bowling.values()].sort(
      (a, b) => b.wickets - a.wickets || economyOf(a) - economyOf(b) || a.runs - b.runs,
    ),
  };
}

function economyOf(agg: BowlingAggregate): number {
  return agg.legalBalls > 0 ? agg.runs / agg.legalBalls : Number.POSITIVE_INFINITY;
}
