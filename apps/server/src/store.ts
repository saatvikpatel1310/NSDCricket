import {
  applyEvent,
  type MatchEvent,
  type MatchRules,
  type MatchState,
  otherSide,
  oversLabel,
  replay,
  resultText,
  ScoringError,
  type Side,
  situationText,
} from "@crease/engine";
import { type Database, transaction } from "./db.ts";
import { HttpError } from "./errors.ts";
import { hashKey, newId, newScorerKey, slugify } from "./security.ts";

// ---------------------------------------------------------------------------
// Row types (camelCase views over the SQL tables)
// ---------------------------------------------------------------------------

export interface Tournament {
  id: string;
  slug: string;
  name: string;
  season: string | null;
  venue: string | null;
  createdAt: string;
}

export interface Player {
  id: string;
  teamId: string;
  name: string;
}

export interface Team {
  id: string;
  tournamentId: string;
  name: string;
  shortName: string;
  color: string;
  players: Player[];
}

export interface Toss {
  winner: Side;
  decision: "bat" | "bowl";
  call?: "heads" | "tails" | undefined;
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
}

export interface TeamBadge {
  id: string;
  name: string;
  shortName: string;
  color: string;
}

/** Team colours handed out in order when none is chosen. */
export const TEAM_COLORS = [
  "#1f6f4a",
  "#b3261e",
  "#1d4e89",
  "#c27c0e",
  "#6b3fa0",
  "#0f766e",
  "#9f1d5a",
  "#44403c",
];

type Row = Record<string, unknown>;

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export class Store {
  /** Replayed state per match, valid while its version matches the database. */
  private readonly cache = new Map<string, MatchState>();

  constructor(readonly db: Database) {}

  // --- Tournaments -----------------------------------------------------------

  listTournaments(): (Tournament & { teamCount: number; matchCount: number; liveCount: number })[] {
    const rows = this.db
      .prepare(
        `SELECT t.*,
           (SELECT COUNT(*) FROM teams WHERE tournament_id = t.id) AS team_count,
           (SELECT COUNT(*) FROM matches WHERE tournament_id = t.id) AS match_count,
           (SELECT COUNT(*) FROM matches WHERE tournament_id = t.id
              AND status IN ('live', 'innings-break')) AS live_count
         FROM tournaments t ORDER BY t.created_at DESC`,
      )
      .all() as Row[];
    return rows.map((r) => ({
      ...toTournament(r),
      teamCount: Number(r.team_count),
      matchCount: Number(r.match_count),
      liveCount: Number(r.live_count),
    }));
  }

  findTournament(slugOrId: string): Tournament {
    const row = this.db
      .prepare("SELECT * FROM tournaments WHERE slug = ? OR id = ?")
      .get(slugOrId, slugOrId) as Row | undefined;
    if (!row) throw new HttpError(404, "not_found", "Tournament not found.");
    return toTournament(row);
  }

  createTournament(input: {
    name: string;
    season?: string | undefined;
    venue?: string | undefined;
  }): Tournament {
    const base = slugify(input.name);
    let slug = base;
    for (let n = 2; this.db.prepare("SELECT 1 FROM tournaments WHERE slug = ?").get(slug); n++) {
      slug = `${base}-${n}`;
    }
    const tournament: Tournament = {
      id: newId(),
      slug,
      name: input.name,
      season: input.season || null,
      venue: input.venue || null,
      createdAt: now(),
    };
    this.db
      .prepare(
        "INSERT INTO tournaments (id, slug, name, season, venue, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        tournament.id,
        slug,
        tournament.name,
        tournament.season,
        tournament.venue,
        tournament.createdAt,
      );
    return tournament;
  }

  // --- Teams & players -------------------------------------------------------

  listTeams(tournamentId: string): Team[] {
    const teams = this.db
      .prepare("SELECT * FROM teams WHERE tournament_id = ? ORDER BY name COLLATE NOCASE")
      .all(tournamentId) as Row[];
    const players = this.db
      .prepare(
        `SELECT p.* FROM players p JOIN teams t ON t.id = p.team_id
         WHERE t.tournament_id = ? ORDER BY p.created_at, p.rowid`,
      )
      .all(tournamentId) as Row[];
    return teams.map((t) => ({
      ...toTeam(t),
      players: players.filter((p) => p.team_id === t.id).map(toPlayer),
    }));
  }

  getTeam(id: string): Team {
    const row = this.db.prepare("SELECT * FROM teams WHERE id = ?").get(id) as Row | undefined;
    if (!row) throw new HttpError(404, "not_found", "Team not found.");
    const players = this.db
      .prepare("SELECT * FROM players WHERE team_id = ? ORDER BY created_at, rowid")
      .all(id) as Row[];
    return { ...toTeam(row), players: players.map(toPlayer) };
  }

  createTeam(
    tournamentId: string,
    input: {
      name: string;
      shortName?: string | undefined;
      color?: string | undefined;
      players?: string[] | undefined;
    },
  ): Team {
    const clash = this.db
      .prepare("SELECT 1 FROM teams WHERE tournament_id = ? AND name = ? COLLATE NOCASE")
      .get(tournamentId, input.name);
    if (clash)
      throw new HttpError(409, "duplicate", `There is already a team called ${input.name}.`);

    const count = (
      this.db
        .prepare("SELECT COUNT(*) AS n FROM teams WHERE tournament_id = ?")
        .get(tournamentId) as Row
    ).n as number;
    const id = newId();
    return transaction(this.db, () => {
      this.db
        .prepare(
          "INSERT INTO teams (id, tournament_id, name, short_name, color, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          id,
          tournamentId,
          input.name,
          (input.shortName || abbreviate(input.name)).toUpperCase(),
          input.color || TEAM_COLORS[count % TEAM_COLORS.length]!,
          now(),
        );
      for (const player of input.players ?? []) this.addPlayer(id, player);
      return this.getTeam(id);
    });
  }

  /** Add a player, or return the existing one with that name (case-insensitive). */
  addPlayer(teamId: string, name: string): Player {
    const existing = this.db
      .prepare("SELECT * FROM players WHERE team_id = ? AND name = ? COLLATE NOCASE")
      .get(teamId, name) as Row | undefined;
    if (existing) return toPlayer(existing);
    const player: Player = { id: newId(), teamId, name };
    this.db
      .prepare("INSERT INTO players (id, team_id, name, created_at) VALUES (?, ?, ?, ?)")
      .run(player.id, teamId, name, now());
    return player;
  }

  // --- Matches ---------------------------------------------------------------

  createMatch(
    tournamentId: string,
    input: {
      homeTeamId: string;
      awayTeamId: string;
      title?: string | undefined;
      rules: MatchRules;
      toss: Toss;
    },
  ): { match: Match; scorerKey: string } {
    for (const teamId of [input.homeTeamId, input.awayTeamId]) {
      if (this.getTeam(teamId).tournamentId !== tournamentId) {
        throw new HttpError(400, "invalid", "Both teams must belong to this tournament.");
      }
    }
    const battingFirst: Side =
      input.toss.decision === "bat" ? input.toss.winner : otherSide(input.toss.winner);
    const scorerKey = newScorerKey();
    const id = newId();
    const timestamp = now();
    this.db
      .prepare(
        `INSERT INTO matches (id, tournament_id, home_team_id, away_team_id, title, rules,
           batting_first, toss, status, version, scorer_key_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'upcoming', 0, ?, ?, ?)`,
      )
      .run(
        id,
        tournamentId,
        input.homeTeamId,
        input.awayTeamId,
        input.title || null,
        JSON.stringify(input.rules),
        battingFirst,
        JSON.stringify(input.toss),
        hashKey(scorerKey),
        timestamp,
        timestamp,
      );
    return { match: this.getMatch(id), scorerKey };
  }

  getMatch(id: string): Match {
    return toMatch(this.matchRow(id));
  }

  scorerKeyHash(id: string): string {
    return this.matchRow(id).scorer_key_hash as string;
  }

  private matchRow(id: string): Row {
    const row = this.db.prepare("SELECT * FROM matches WHERE id = ?").get(id) as Row | undefined;
    if (!row) throw new HttpError(404, "not_found", "Match not found.");
    return row;
  }

  listMatches(tournamentId: string): Match[] {
    return (
      this.db
        .prepare("SELECT * FROM matches WHERE tournament_id = ? ORDER BY created_at DESC")
        .all(tournamentId) as Row[]
    ).map(toMatch);
  }

  listLiveMatches(limit = 12): Match[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM matches WHERE status IN ('live', 'innings-break')
           ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(limit) as Row[]
    ).map(toMatch);
  }

  getEvents(matchId: string): MatchEvent[] {
    return (
      this.db
        .prepare("SELECT payload FROM match_events WHERE match_id = ? ORDER BY seq")
        .all(matchId) as Row[]
    ).map((r) => JSON.parse(r.payload as string) as MatchEvent);
  }

  /** Current state of a match, replayed from its events and cached by version. */
  getState(match: Match): MatchState {
    const cached = this.cache.get(match.id);
    if (cached && cached.version === match.version) return cached;
    const state = replay(
      { rules: match.rules, battingFirst: match.battingFirst },
      this.getEvents(match.id),
    );
    this.cache.set(match.id, state);
    return state;
  }

  /**
   * Append one event with optimistic concurrency: the caller states the version
   * it last saw, so two scorers on one match can never silently overwrite each
   * other. The engine validates the event before anything is written.
   */
  appendEvent(matchId: string, expectedVersion: number, event: MatchEvent): MatchState {
    const match = this.getMatch(matchId);
    if (match.version !== expectedVersion) {
      throw new HttpError(409, "version_conflict", "The scorecard changed on another device.", {
        version: match.version,
      });
    }
    const state = this.getState(match);
    this.assertRoster(match, state, event);

    let next: MatchState;
    try {
      next = applyEvent(state, event);
    } catch (error) {
      if (error instanceof ScoringError) throw new HttpError(422, "illegal_event", error.message);
      throw error;
    }

    transaction(this.db, () => {
      this.db
        .prepare(
          "INSERT INTO match_events (match_id, seq, payload, created_at) VALUES (?, ?, ?, ?)",
        )
        .run(matchId, expectedVersion, JSON.stringify(event), now());
      this.db
        .prepare("UPDATE matches SET version = ?, status = ?, updated_at = ? WHERE id = ?")
        .run(next.version, next.status, now(), matchId);
    });
    this.cache.set(matchId, next);
    return next;
  }

  /** Remove the most recent event. */
  undo(matchId: string, expectedVersion: number): MatchState {
    const match = this.getMatch(matchId);
    if (match.version !== expectedVersion) {
      throw new HttpError(409, "version_conflict", "The scorecard changed on another device.", {
        version: match.version,
      });
    }
    if (match.version === 0) throw new HttpError(422, "nothing_to_undo", "Nothing to undo.");
    const events = this.getEvents(matchId).slice(0, -1);
    const state = replay({ rules: match.rules, battingFirst: match.battingFirst }, events);
    transaction(this.db, () => {
      this.db
        .prepare("DELETE FROM match_events WHERE match_id = ? AND seq = ?")
        .run(matchId, match.version - 1);
      this.db
        .prepare("UPDATE matches SET version = ?, status = ?, updated_at = ? WHERE id = ?")
        .run(state.version, state.status, now(), matchId);
    });
    this.cache.set(matchId, state);
    return state;
  }

  /** Players named in an event must belong to the right team. */
  private assertRoster(match: Match, state: MatchState, event: MatchEvent) {
    const teamOf = (side: Side) => (side === "home" ? match.homeTeamId : match.awayTeamId);
    const battingSide =
      state.pending?.kind === "openers"
        ? state.pending.battingSide
        : state.innings.at(-1)?.battingSide;
    if (!battingSide) return;
    const batting = new Set(this.getTeam(teamOf(battingSide)).players.map((p) => p.id));
    const bowling = new Set(this.getTeam(teamOf(otherSide(battingSide))).players.map((p) => p.id));

    const need = (ids: (string | null | undefined)[], roster: Set<string>, role: string) => {
      for (const id of ids) {
        if (id && !roster.has(id)) {
          throw new HttpError(422, "illegal_event", `That ${role} is not in the right squad.`);
        }
      }
    };
    switch (event.type) {
      case "innings.start":
        need([event.striker, event.nonStriker], batting, "batter");
        need([event.bowler], bowling, "bowler");
        break;
      case "batter.in":
        need([event.player], batting, "batter");
        break;
      case "bowler.set":
        need([event.player], bowling, "bowler");
        break;
      case "delivery":
        need([event.wicket?.fielder], bowling, "fielder");
        break;
    }
  }

  // --- Summaries -------------------------------------------------------------

  summarize(match: Match, teams?: Map<string, TeamBadge>): MatchSummary {
    const badge = (id: string): TeamBadge => {
      const known = teams?.get(id);
      if (known) return known;
      const { players: _players, tournamentId: _t, ...rest } = this.getTeam(id);
      return rest;
    };
    const home = badge(match.homeTeamId);
    const away = badge(match.awayTeamId);
    const state = this.getState(match);
    const names = { home: home.name, away: away.name };
    return {
      id: match.id,
      tournamentId: match.tournamentId,
      title: match.title,
      status: state.status,
      home,
      away,
      scores: state.innings.map((inn) => ({
        side: inn.battingSide,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: oversLabel(inn.legalBalls, match.rules.ballsPerOver),
      })),
      situation: situationText(state, names),
      result: resultText(state.result, names),
      winner: state.result?.kind === "won" ? state.result.winner : null,
      oversPerInnings: match.rules.oversPerInnings,
      createdAt: match.createdAt,
      updatedAt: match.updatedAt,
    };
  }
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

function toTournament(r: Row): Tournament {
  return {
    id: r.id as string,
    slug: r.slug as string,
    name: r.name as string,
    season: (r.season as string | null) ?? null,
    venue: (r.venue as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

function toTeam(r: Row): Omit<Team, "players"> {
  return {
    id: r.id as string,
    tournamentId: r.tournament_id as string,
    name: r.name as string,
    shortName: r.short_name as string,
    color: r.color as string,
  };
}

function toPlayer(r: Row): Player {
  return { id: r.id as string, teamId: r.team_id as string, name: r.name as string };
}

function toMatch(r: Row): Match {
  return {
    id: r.id as string,
    tournamentId: r.tournament_id as string,
    homeTeamId: r.home_team_id as string,
    awayTeamId: r.away_team_id as string,
    title: (r.title as string | null) ?? null,
    rules: JSON.parse(r.rules as string) as MatchRules,
    battingFirst: r.batting_first as Side,
    toss: r.toss ? (JSON.parse(r.toss as string) as Toss) : null,
    status: r.status as Match["status"],
    version: Number(r.version),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

/** "Royal Challengers" → "RC", "Falcons" → "FAL". */
export function abbreviate(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length >= 2)
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  return name.slice(0, 3).toUpperCase();
}
