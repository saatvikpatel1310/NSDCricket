import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

/**
 * Ordered schema migrations. Each runs once, tracked by `PRAGMA user_version`.
 * Never edit a shipped migration: append a new one instead.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE tournaments (
    id          TEXT PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    season      TEXT,
    venue       TEXT,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE teams (
    id             TEXT PRIMARY KEY,
    tournament_id  TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    short_name     TEXT NOT NULL,
    color          TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    UNIQUE (tournament_id, name COLLATE NOCASE)
  );

  CREATE TABLE players (
    id          TEXT PRIMARY KEY,
    team_id     TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    UNIQUE (team_id, name COLLATE NOCASE)
  );

  CREATE TABLE matches (
    id               TEXT PRIMARY KEY,
    tournament_id    TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    home_team_id     TEXT NOT NULL REFERENCES teams(id),
    away_team_id     TEXT NOT NULL REFERENCES teams(id),
    title            TEXT,
    rules            TEXT NOT NULL,
    batting_first    TEXT NOT NULL CHECK (batting_first IN ('home', 'away')),
    toss             TEXT,
    status           TEXT NOT NULL DEFAULT 'upcoming',
    version          INTEGER NOT NULL DEFAULT 0,
    scorer_key_hash  TEXT NOT NULL,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
  );
  CREATE INDEX matches_by_tournament ON matches (tournament_id, created_at DESC);
  CREATE INDEX matches_by_status ON matches (status);

  CREATE TABLE match_events (
    match_id    TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    seq         INTEGER NOT NULL,
    payload     TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    PRIMARY KEY (match_id, seq)
  ) WITHOUT ROWID;
  `,
];

export function openDatabase(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON;");
  if (path !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  }
  migrate(db);
  return db;
}

function migrate(db: Database) {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let version = row.user_version; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

/** Run `fn` inside a transaction, rolling back if it throws. */
export function transaction<T>(db: Database, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
