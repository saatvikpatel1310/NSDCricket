import type {
  BattingAggregate,
  BowlingAggregate,
  MatchEvent,
  MatchRules,
  MatchState,
  Side,
  StandingRow,
} from "@crease/engine";

/** Shapes returned by the Crease API. Mirrors apps/server/src/store.ts. */

export interface Tournament {
  id: string;
  slug: string;
  name: string;
  season: string | null;
  venue: string | null;
  createdAt: string;
}

export interface TournamentListItem extends Tournament {
  teamCount: number;
  matchCount: number;
  liveCount: number;
}

export interface Player {
  id: string;
  teamId: string;
  name: string;
}

export interface TeamBadge {
  id: string;
  name: string;
  shortName: string;
  color: string;
}

export interface Team extends TeamBadge {
  tournamentId: string;
  players: Player[];
}

export interface Toss {
  winner: Side;
  decision: "bat" | "bowl";
  call?: "heads" | "tails";
}

export interface Match {
  id: string;
  tournamentId: string;
  homeTeamId: string;
  awayTeamId: string;
  title: string | null;
  rules: MatchRules;
  battingFirst: Side;
  toss: Toss | null;
  status: MatchState["status"];
  version: number;
  createdAt: string;
  updatedAt: string;
  tournament: { slug: string; name: string };
}

export interface MatchSummary {
  id: string;
  tournamentId: string;
  title: string | null;
  status: MatchState["status"];
  home: TeamBadge;
  away: TeamBadge;
  scores: { side: Side; runs: number; wickets: number; overs: string }[];
  situation: string;
  result: string | null;
  winner: Side | null;
  oversPerInnings: number;
  createdAt: string;
  updatedAt: string;
  tournament?: { slug: string; name: string };
}

export interface Named {
  name?: string;
  teamId?: string;
}

export interface TournamentDetail {
  tournament: Tournament;
  teams: Team[];
  matches: MatchSummary[];
  standings: StandingRow[];
  leaders: {
    batting: (BattingAggregate & Named)[];
    bowling: (BowlingAggregate & Named)[];
  };
}

export interface MatchDetail {
  match: Match;
  teams: Record<Side, Team>;
  events: MatchEvent[];
}
