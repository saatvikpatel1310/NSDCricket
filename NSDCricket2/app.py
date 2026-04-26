import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime

from flask import Flask, jsonify, render_template, request, url_for


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE = os.path.join(BASE_DIR, "cricket.db")

app = Flask(__name__)


def get_db_connection():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn


def ensure_column(cursor, table_name, column_name, definition):
    columns = {row["name"] for row in cursor.execute(f"PRAGMA table_info({table_name})").fetchall()}
    if column_name not in columns:
        cursor.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")


def init_db():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS tournaments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS matches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tournament_id INTEGER NOT NULL,
            team_a TEXT NOT NULL,
            team_b TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'In Progress',
            toss_result TEXT,
            toss_winner TEXT,
            toss_decision TEXT,
            winner TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (tournament_id) REFERENCES tournaments (id)
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS innings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            match_id INTEGER NOT NULL,
            innings_number INTEGER NOT NULL,
            batting_team TEXT NOT NULL,
            bowling_team TEXT NOT NULL,
            total_runs INTEGER NOT NULL DEFAULT 0,
            wickets INTEGER NOT NULL DEFAULT 0,
            overs TEXT NOT NULL DEFAULT '0.0',
            total_balls INTEGER NOT NULL DEFAULT 0,
            striker_name TEXT,
            non_striker_name TEXT,
            current_bowler_name TEXT,
            next_batter_number INTEGER NOT NULL DEFAULT 3,
            next_bowler_number INTEGER NOT NULL DEFAULT 2,
            is_locked INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (match_id) REFERENCES matches (id)
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS batting_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            innings_id INTEGER NOT NULL,
            player_name TEXT NOT NULL,
            runs INTEGER NOT NULL DEFAULT 0,
            balls INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (innings_id) REFERENCES innings (id)
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS bowling_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            innings_id INTEGER NOT NULL,
            player_name TEXT NOT NULL,
            overs TEXT NOT NULL DEFAULT '0.0',
            balls_bowled INTEGER NOT NULL DEFAULT 0,
            runs_conceded INTEGER NOT NULL DEFAULT 0,
            wickets INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (innings_id) REFERENCES innings (id)
        )
        """
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            innings_id INTEGER NOT NULL,
            event_type TEXT NOT NULL,
            runs INTEGER NOT NULL DEFAULT 0,
            metadata TEXT,
            snapshot_before TEXT,
            timestamp TEXT NOT NULL,
            FOREIGN KEY (innings_id) REFERENCES innings (id)
        )
        """
    )

    ensure_column(cursor, "matches", "winner", "TEXT")
    ensure_column(cursor, "matches", "toss_result", "TEXT")
    ensure_column(cursor, "matches", "toss_winner", "TEXT")
    ensure_column(cursor, "matches", "toss_decision", "TEXT")
    ensure_column(cursor, "innings", "batting_team", "TEXT NOT NULL DEFAULT ''")
    ensure_column(cursor, "innings", "bowling_team", "TEXT NOT NULL DEFAULT ''")
    ensure_column(cursor, "innings", "total_balls", "INTEGER NOT NULL DEFAULT 0")
    ensure_column(cursor, "innings", "striker_name", "TEXT")
    ensure_column(cursor, "innings", "non_striker_name", "TEXT")
    ensure_column(cursor, "innings", "current_bowler_name", "TEXT")
    ensure_column(cursor, "innings", "next_batter_number", "INTEGER NOT NULL DEFAULT 3")
    ensure_column(cursor, "innings", "next_bowler_number", "INTEGER NOT NULL DEFAULT 2")
    ensure_column(cursor, "bowling_stats", "balls_bowled", "INTEGER NOT NULL DEFAULT 0")
    ensure_column(cursor, "events", "metadata", "TEXT")
    ensure_column(cursor, "events", "snapshot_before", "TEXT")

    cursor.execute("INSERT OR IGNORE INTO tournaments (id, name) VALUES (1, 'Tape Tennis')")
    cursor.execute("INSERT OR IGNORE INTO tournaments (id, name) VALUES (2, 'Hard Tennis')")

    conn.commit()
    conn.close()


def overs_from_balls(balls):
    return f"{balls // 6}.{balls % 6}"


def normalize_name(value, fallback=None):
    name = (value or "").strip()
    if name:
        return name
    if fallback:
        return fallback
    raise ValueError("Player name cannot be empty.")


def normalize_toss_decision(value):
    decision = (value or "").strip().lower()
    if not decision:
        return None
    if decision == "ball":
        return "bowl"
    if decision in {"bat", "bowl"}:
        return decision
    raise ValueError("Invalid toss decision.")


def upsert_player(cursor, name):
    cursor.execute("INSERT OR IGNORE INTO players (name) VALUES (?)", (name,))


def get_or_create_batting_stat(cursor, innings_id, player_name):
    stat = cursor.execute(
        "SELECT * FROM batting_stats WHERE innings_id = ? AND player_name = ?",
        (innings_id, player_name),
    ).fetchone()
    if stat:
        return stat
    cursor.execute(
        "INSERT INTO batting_stats (innings_id, player_name, runs, balls) VALUES (?, ?, 0, 0)",
        (innings_id, player_name),
    )
    return cursor.execute(
        "SELECT * FROM batting_stats WHERE id = ?",
        (cursor.lastrowid,),
    ).fetchone()


def get_or_create_bowling_stat(cursor, innings_id, player_name):
    stat = cursor.execute(
        "SELECT * FROM bowling_stats WHERE innings_id = ? AND player_name = ?",
        (innings_id, player_name),
    ).fetchone()
    if stat:
        return stat
    cursor.execute(
        """
        INSERT INTO bowling_stats (innings_id, player_name, overs, balls_bowled, runs_conceded, wickets)
        VALUES (?, ?, '0.0', 0, 0, 0)
        """,
        (innings_id, player_name),
    )
    return cursor.execute(
        "SELECT * FROM bowling_stats WHERE id = ?",
        (cursor.lastrowid,),
    ).fetchone()


def serialize_innings_state(cursor, innings_id):
    innings_row = cursor.execute("SELECT * FROM innings WHERE id = ?", (innings_id,)).fetchone()
    batting_rows = cursor.execute(
        "SELECT * FROM batting_stats WHERE innings_id = ? ORDER BY id",
        (innings_id,),
    ).fetchall()
    bowling_rows = cursor.execute(
        "SELECT * FROM bowling_stats WHERE innings_id = ? ORDER BY id",
        (innings_id,),
    ).fetchall()

    return {
        "innings": dict(innings_row) if innings_row else None,
        "batting_stats": [dict(row) for row in batting_rows],
        "bowling_stats": [dict(row) for row in bowling_rows],
    }


def restore_innings_state(cursor, snapshot):
    innings_state = snapshot["innings"]
    cursor.execute(
        """
        UPDATE innings
        SET total_runs = ?,
            wickets = ?,
            overs = ?,
            total_balls = ?,
            striker_name = ?,
            non_striker_name = ?,
            current_bowler_name = ?,
            next_batter_number = ?,
            next_bowler_number = ?,
            is_locked = ?
        WHERE id = ?
        """,
        (
            innings_state["total_runs"],
            innings_state["wickets"],
            innings_state["overs"],
            innings_state["total_balls"],
            innings_state["striker_name"],
            innings_state["non_striker_name"],
            innings_state["current_bowler_name"],
            innings_state["next_batter_number"],
            innings_state["next_bowler_number"],
            innings_state["is_locked"],
            innings_state["id"],
        ),
    )

    cursor.execute("DELETE FROM batting_stats WHERE innings_id = ?", (innings_state["id"],))
    for stat in snapshot["batting_stats"]:
        cursor.execute(
            """
            INSERT INTO batting_stats (id, innings_id, player_name, runs, balls)
            VALUES (?, ?, ?, ?, ?)
            """,
            (stat["id"], stat["innings_id"], stat["player_name"], stat["runs"], stat["balls"]),
        )

    cursor.execute("DELETE FROM bowling_stats WHERE innings_id = ?", (innings_state["id"],))
    for stat in snapshot["bowling_stats"]:
        cursor.execute(
            """
            INSERT INTO bowling_stats (id, innings_id, player_name, overs, balls_bowled, runs_conceded, wickets)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                stat["id"],
                stat["innings_id"],
                stat["player_name"],
                stat["overs"],
                stat["balls_bowled"],
                stat["runs_conceded"],
                stat["wickets"],
            ),
        )


def calculate_winner(innings_payload):
    if len(innings_payload) < 2:
        return None
    first = innings_payload[0]["total_runs"]
    second = innings_payload[1]["total_runs"]
    if second > first:
        return innings_payload[1]["batting_team"]
    if first > second:
        return innings_payload[0]["batting_team"]
    return "Match Tied"


def complete_match(cursor, match_id):
    cursor.execute("UPDATE innings SET is_locked = 1 WHERE match_id = ?", (match_id,))
    innings_rows = cursor.execute(
        "SELECT * FROM innings WHERE match_id = ? ORDER BY innings_number",
        (match_id,),
    ).fetchall()
    winner = calculate_winner([dict(row) for row in innings_rows])
    cursor.execute(
        "UPDATE matches SET status = 'Completed', winner = ? WHERE id = ?",
        (winner, match_id),
    )


def load_match_state(match_id):
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        match = cursor.execute(
            """
            SELECT matches.*, tournaments.name AS tournament_name
            FROM matches
            JOIN tournaments ON tournaments.id = matches.tournament_id
            WHERE matches.id = ?
            """,
            (match_id,),
        ).fetchone()
        if not match:
            return None

        innings_rows = cursor.execute(
            "SELECT * FROM innings WHERE match_id = ? ORDER BY innings_number",
            (match_id,),
        ).fetchall()

        innings_payload = []
        for innings_row in innings_rows:
            innings_id = innings_row["id"]
            batting_stats = cursor.execute(
                "SELECT player_name, runs, balls FROM batting_stats WHERE innings_id = ? ORDER BY id",
                (innings_id,),
            ).fetchall()
            bowling_stats = cursor.execute(
                """
                SELECT player_name, overs, runs_conceded, wickets
                FROM bowling_stats
                WHERE innings_id = ?
                ORDER BY id
                """,
                (innings_id,),
            ).fetchall()
            innings_payload.append(
                {
                    **dict(innings_row),
                    "batting_stats": [dict(row) for row in batting_stats],
                    "bowling_stats": [dict(row) for row in bowling_stats],
                }
            )

        winner = match["winner"]
        if not winner and len(innings_payload) > 1 and all(innings["is_locked"] for innings in innings_payload):
            winner = calculate_winner(innings_payload)

        innings_one = innings_payload[0] if innings_payload else None
        toss_decision = match["toss_decision"]
        if innings_one and match["toss_winner"]:
            if innings_one["batting_team"] == match["toss_winner"]:
                toss_decision = "bat"
            elif innings_one["bowling_team"] == match["toss_winner"]:
                toss_decision = "bowl"

        toss_summary = None
        if match["toss_result"] and match["toss_winner"] and toss_decision:
            toss_summary = (
                f"{match['toss_winner']} won the toss on {match['toss_result']} and chose to "
                f"{'bat first' if toss_decision == 'bat' else 'bowl first'}"
            )

        active_innings = None
        for innings_row in innings_payload:
            if not innings_row["is_locked"]:
                active_innings = innings_row
                break

        target = innings_payload[0]["total_runs"] + 1 if len(innings_payload) > 1 else None
        required_runs = None
        if active_innings and active_innings["innings_number"] == 2 and target is not None:
            required_runs = max(0, target - active_innings["total_runs"])

        return {
            "match": {
                **dict(match),
                "winner": winner,
                "toss_decision": toss_decision,
                "toss_summary": toss_summary,
                "innings_one_batting_team": innings_one["batting_team"] if innings_one else None,
                "innings_one_bowling_team": innings_one["bowling_team"] if innings_one else None,
            },
            "innings": innings_payload,
            "active_innings": active_innings,
            "target": target,
            "required_runs": required_runs,
        }


def rename_player_in_innings(cursor, innings_row, old_name, new_name, role):
    old_name = normalize_name(old_name)
    new_name = normalize_name(new_name)
    if old_name == new_name:
        return

    upsert_player(cursor, new_name)
    innings_id = innings_row["id"]

    if role in {"striker", "non_striker", "batter"}:
        current = cursor.execute(
            "SELECT id FROM batting_stats WHERE innings_id = ? AND player_name = ?",
            (innings_id, new_name),
        ).fetchone()
        if current:
            raise ValueError("That batter name already exists in this innings.")
        updated = cursor.execute(
            """
            UPDATE batting_stats
            SET player_name = ?
            WHERE innings_id = ? AND player_name = ?
            """,
            (new_name, innings_id, old_name),
        )
        if updated.rowcount == 0:
            raise ValueError("Batter not found in this innings.")
        if innings_row["striker_name"] == old_name:
            cursor.execute("UPDATE innings SET striker_name = ? WHERE id = ?", (new_name, innings_id))
        if innings_row["non_striker_name"] == old_name:
            cursor.execute("UPDATE innings SET non_striker_name = ? WHERE id = ?", (new_name, innings_id))
    elif role in {"bowler", "current_bowler"}:
        current = cursor.execute(
            "SELECT id FROM bowling_stats WHERE innings_id = ? AND player_name = ?",
            (innings_id, new_name),
        ).fetchone()
        if current:
            raise ValueError("That bowler name already exists in this innings.")
        updated = cursor.execute(
            """
            UPDATE bowling_stats
            SET player_name = ?
            WHERE innings_id = ? AND player_name = ?
            """,
            (new_name, innings_id, old_name),
        )
        if updated.rowcount == 0:
            raise ValueError("Bowler not found in this innings.")
        if innings_row["current_bowler_name"] == old_name:
            cursor.execute("UPDATE innings SET current_bowler_name = ? WHERE id = ?", (new_name, innings_id))
    else:
        raise ValueError("Unsupported player role.")


def summarize_match(cursor, match_row):
    innings_rows = cursor.execute(
        "SELECT * FROM innings WHERE match_id = ? ORDER BY innings_number",
        (match_row["id"],),
    ).fetchall()
    pieces = []
    for innings_row in innings_rows:
        pieces.append(
            f"{innings_row['batting_team']} {innings_row['total_runs']}/{innings_row['wickets']} ({innings_row['overs']})"
        )
    return " | ".join(pieces) if pieces else "Match not started"


def list_matches_for_tournament(tournament_id):
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        matches = cursor.execute(
            """
            SELECT * FROM matches
            WHERE tournament_id = ?
            ORDER BY datetime(created_at) DESC, id DESC
            """,
            (tournament_id,),
        ).fetchall()
        payload = []
        for match_row in matches:
            payload.append(
                {
                    **dict(match_row),
                    "summary": summarize_match(cursor, match_row),
                }
            )
        return payload


def ensure_match_editable(cursor, innings_id):
    innings_row = cursor.execute("SELECT * FROM innings WHERE id = ?", (innings_id,)).fetchone()
    if not innings_row:
        return None, ("Innings not found.", 404)
    match_row = cursor.execute("SELECT * FROM matches WHERE id = ?", (innings_row["match_id"],)).fetchone()
    if not match_row:
        return None, ("Match not found.", 404)
    if innings_row["is_locked"] or match_row["status"] == "Completed":
        return None, ("This innings is locked.", 400)
    return (innings_row, match_row), None


def create_default_name(team_name, role, number):
    return f"{team_name} {role} {number}"


def create_match_record(tournament_id, team_a, team_b, toss_result=None, toss_winner=None, toss_decision=None):
    created_at = datetime.utcnow().isoformat()
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        toss_decision = normalize_toss_decision(toss_decision)

        batting_first = team_a
        bowling_first = team_b
        if toss_winner and toss_decision:
            if toss_decision == "bat":
                batting_first = toss_winner
                bowling_first = team_b if toss_winner == team_a else team_a
            elif toss_decision == "bowl":
                batting_first = team_b if toss_winner == team_a else team_a
                bowling_first = toss_winner

        cursor.execute(
            """
            INSERT INTO matches (
                tournament_id, team_a, team_b, status, toss_result, toss_winner, toss_decision, created_at
            )
            VALUES (?, ?, ?, 'In Progress', ?, ?, ?, ?)
            """,
            (tournament_id, team_a, team_b, toss_result, toss_winner, toss_decision, created_at),
        )
        match_id = cursor.lastrowid

        striker = create_default_name(batting_first, "Batter", 1)
        non_striker = create_default_name(batting_first, "Batter", 2)
        bowler = create_default_name(bowling_first, "Bowler", 1)

        for name in (striker, non_striker, bowler):
            upsert_player(cursor, name)

        cursor.execute(
            """
            INSERT INTO innings (
                match_id, innings_number, batting_team, bowling_team, total_runs, wickets, overs, total_balls,
                striker_name, non_striker_name, current_bowler_name, next_batter_number, next_bowler_number, is_locked
            )
            VALUES (?, 1, ?, ?, 0, 0, '0.0', 0, ?, ?, ?, 3, 2, 0)
            """,
            (match_id, batting_first, bowling_first, striker, non_striker, bowler),
        )
        innings_id = cursor.lastrowid

        cursor.execute(
            "INSERT INTO batting_stats (innings_id, player_name, runs, balls) VALUES (?, ?, 0, 0)",
            (innings_id, striker),
        )
        cursor.execute(
            "INSERT INTO batting_stats (innings_id, player_name, runs, balls) VALUES (?, ?, 0, 0)",
            (innings_id, non_striker),
        )
        cursor.execute(
            """
            INSERT INTO bowling_stats (innings_id, player_name, overs, balls_bowled, runs_conceded, wickets)
            VALUES (?, ?, '0.0', 0, 0, 0)
            """,
            (innings_id, bowler),
        )
        conn.commit()
        return match_id


def start_second_innings(cursor, match_row):
    existing = cursor.execute(
        "SELECT id FROM innings WHERE match_id = ? AND innings_number = 2",
        (match_row["id"],),
    ).fetchone()
    if existing:
        return

    first_innings = cursor.execute(
        "SELECT * FROM innings WHERE match_id = ? AND innings_number = 1",
        (match_row["id"],),
    ).fetchone()
    if not first_innings:
        return

    batting_team = first_innings["bowling_team"]
    bowling_team = first_innings["batting_team"]

    striker = create_default_name(batting_team, "Batter", 1)
    non_striker = create_default_name(batting_team, "Batter", 2)
    bowler = create_default_name(bowling_team, "Bowler", 1)

    for name in (striker, non_striker, bowler):
        upsert_player(cursor, name)

    cursor.execute(
        """
        INSERT INTO innings (
            match_id, innings_number, batting_team, bowling_team, total_runs, wickets, overs, total_balls,
            striker_name, non_striker_name, current_bowler_name, next_batter_number, next_bowler_number, is_locked
        )
        VALUES (?, 2, ?, ?, 0, 0, '0.0', 0, ?, ?, ?, 3, 2, 0)
        """,
        (match_row["id"], batting_team, bowling_team, striker, non_striker, bowler),
    )
    innings_id = cursor.lastrowid

    cursor.execute(
        "INSERT INTO batting_stats (innings_id, player_name, runs, balls) VALUES (?, ?, 0, 0)",
        (innings_id, striker),
    )
    cursor.execute(
        "INSERT INTO batting_stats (innings_id, player_name, runs, balls) VALUES (?, ?, 0, 0)",
        (innings_id, non_striker),
    )
    cursor.execute(
        """
        INSERT INTO bowling_stats (innings_id, player_name, overs, balls_bowled, runs_conceded, wickets)
        VALUES (?, ?, '0.0', 0, 0, 0)
        """,
        (innings_id, bowler),
    )


def finalize_match_state_after_event(cursor, innings_id):
    innings_row = cursor.execute("SELECT * FROM innings WHERE id = ?", (innings_id,)).fetchone()
    if not innings_row:
        return

    match_row = cursor.execute("SELECT * FROM matches WHERE id = ?", (innings_row["match_id"],)).fetchone()
    if not match_row or match_row["status"] == "Completed":
        return

    if innings_row["innings_number"] == 1 and innings_row["wickets"] >= 10:
        cursor.execute("UPDATE innings SET is_locked = 1 WHERE id = ?", (innings_id,))
        start_second_innings(cursor, match_row)
        return

    if innings_row["innings_number"] != 2:
        return

    first_innings = cursor.execute(
        "SELECT * FROM innings WHERE match_id = ? AND innings_number = 1",
        (match_row["id"],),
    ).fetchone()
    if not first_innings:
        return

    target = first_innings["total_runs"] + 1
    chase_complete = innings_row["total_runs"] >= target
    chasing_all_out = innings_row["wickets"] >= 10

    if chase_complete or chasing_all_out:
        complete_match(cursor, match_row["id"])


def apply_event_logic(cursor, innings_row, payload):
    event_type = payload.get("event_type")
    runs = int(payload.get("runs", 0))
    innings_id = innings_row["id"]
    striker_name = innings_row["striker_name"]
    non_striker_name = innings_row["non_striker_name"]
    bowler_name = innings_row["current_bowler_name"]

    if not striker_name or not non_striker_name or not bowler_name:
        raise ValueError("Current players are not configured for this innings.")

    striker_stat = get_or_create_batting_stat(cursor, innings_id, striker_name)
    bowler_stat = get_or_create_bowling_stat(cursor, innings_id, bowler_name)

    total_runs = innings_row["total_runs"]
    wickets = innings_row["wickets"]
    total_balls = innings_row["total_balls"]
    next_batter_number = innings_row["next_batter_number"]
    next_bowler_number = innings_row["next_bowler_number"]

    legal_delivery = event_type in {"run", "wicket"}
    metadata = {}

    if event_type == "run":
        if runs < 0 or runs > 7:
            raise ValueError("Runs must be between 0 and 7.")
        total_runs += runs
        total_balls += 1
        cursor.execute(
            "UPDATE batting_stats SET runs = runs + ?, balls = balls + 1 WHERE id = ?",
            (runs, striker_stat["id"]),
        )
        cursor.execute(
            """
            UPDATE bowling_stats
            SET runs_conceded = runs_conceded + ?, balls_bowled = balls_bowled + 1
            WHERE id = ?
            """,
            (runs, bowler_stat["id"]),
        )
        if runs % 2 == 1:
            striker_name, non_striker_name = non_striker_name, striker_name

    elif event_type == "wicket":
        replacement = payload.get("new_batter_name") or create_default_name(
            innings_row["batting_team"], "Batter", next_batter_number
        )
        replacement = normalize_name(replacement)
        upsert_player(cursor, replacement)

        total_balls += 1
        wickets += 1
        cursor.execute(
            "UPDATE batting_stats SET balls = balls + 1 WHERE id = ?",
            (striker_stat["id"],),
        )
        cursor.execute(
            """
            UPDATE bowling_stats
            SET wickets = wickets + 1, balls_bowled = balls_bowled + 1
            WHERE id = ?
            """,
            (bowler_stat["id"],),
        )
        metadata["dismissed_batter"] = striker_name

        if wickets < 10:
            striker_name = replacement
            get_or_create_batting_stat(cursor, innings_id, striker_name)
            next_batter_number += 1
        else:
            striker_name = None

    elif event_type == "wide":
        total_runs += 1
        cursor.execute(
            "UPDATE bowling_stats SET runs_conceded = runs_conceded + 1 WHERE id = ?",
            (bowler_stat["id"],),
        )

    elif event_type == "noball":
        total_runs += 1
        cursor.execute(
            "UPDATE bowling_stats SET runs_conceded = runs_conceded + 1 WHERE id = ?",
            (bowler_stat["id"],),
        )
    else:
        raise ValueError("Unsupported event type.")

    over_completed = legal_delivery and total_balls > 0 and total_balls % 6 == 0
    if over_completed and wickets < 10:
        striker_name, non_striker_name = non_striker_name, striker_name
        next_bowler = payload.get("new_bowler_name") or create_default_name(
            innings_row["bowling_team"], "Bowler", next_bowler_number
        )
        next_bowler = normalize_name(next_bowler)
        upsert_player(cursor, next_bowler)
        get_or_create_bowling_stat(cursor, innings_id, next_bowler)
        bowler_name = next_bowler
        next_bowler_number += 1
        metadata["over_completed"] = True
    else:
        metadata["over_completed"] = False

    overs = overs_from_balls(total_balls)
    cursor.execute(
        """
        UPDATE innings
        SET total_runs = ?,
            wickets = ?,
            overs = ?,
            total_balls = ?,
            striker_name = ?,
            non_striker_name = ?,
            current_bowler_name = ?,
            next_batter_number = ?,
            next_bowler_number = ?
        WHERE id = ?
        """,
        (
            total_runs,
            wickets,
            overs,
            total_balls,
            striker_name,
            non_striker_name,
            bowler_name,
            next_batter_number,
            next_bowler_number,
            innings_id,
        ),
    )

    updated_bowling = cursor.execute(
        "SELECT id, balls_bowled FROM bowling_stats WHERE id = ?",
        (bowler_stat["id"],),
    ).fetchone()
    if updated_bowling:
        cursor.execute(
            "UPDATE bowling_stats SET overs = ? WHERE id = ?",
            (overs_from_balls(updated_bowling["balls_bowled"]), updated_bowling["id"]),
        )
    if over_completed and bowler_name != innings_row["current_bowler_name"]:
        new_bowler_stat = cursor.execute(
            """
            SELECT id, balls_bowled FROM bowling_stats
            WHERE innings_id = ? AND player_name = ?
            """,
            (innings_id, bowler_name),
        ).fetchone()
        if new_bowler_stat:
            cursor.execute(
                "UPDATE bowling_stats SET overs = ? WHERE id = ?",
                (overs_from_balls(new_bowler_stat["balls_bowled"]), new_bowler_stat["id"]),
            )

    metadata["striker_name"] = striker_name
    metadata["non_striker_name"] = non_striker_name
    metadata["current_bowler_name"] = bowler_name
    return runs, metadata


@app.route("/")
def index():
    with closing(get_db_connection()) as conn:
        tournaments = conn.execute("SELECT * FROM tournaments ORDER BY id").fetchall()
        return render_template("index.html", tournaments=tournaments)


@app.route("/tournament/<int:tournament_id>")
def tournament_page(tournament_id):
    with closing(get_db_connection()) as conn:
        tournament = conn.execute("SELECT * FROM tournaments WHERE id = ?", (tournament_id,)).fetchone()
        if not tournament:
            return "Tournament not found.", 404
    matches = list_matches_for_tournament(tournament_id)
    return render_template("tournament.html", tournament=tournament, matches=matches)


@app.route("/match/<int:match_id>")
def match_page(match_id):
    state = load_match_state(match_id)
    if not state:
        return "Match not found.", 404
    if request.args.get("format") == "json":
        return jsonify(state)
    return render_template("match.html", state=state)


@app.get("/tournaments")
def get_tournaments():
    with closing(get_db_connection()) as conn:
        tournaments = conn.execute("SELECT * FROM tournaments ORDER BY id").fetchall()
        return jsonify([dict(row) for row in tournaments])


@app.get("/matches/<int:tournament_id>")
def get_matches(tournament_id):
    return jsonify(list_matches_for_tournament(tournament_id))


@app.post("/matches")
def create_match():
    data = request.get_json(silent=True) or request.form
    try:
        tournament_id = int(data.get("tournament_id"))
        team_a = normalize_name(data.get("team_a"))
        team_b = normalize_name(data.get("team_b"))
        toss_result = (data.get("toss_result") or "").strip() or None
        toss_winner = (data.get("toss_winner") or "").strip() or None
        toss_decision = normalize_toss_decision(data.get("toss_decision"))
    except (TypeError, ValueError) as exc:
        return jsonify({"error": str(exc) if str(exc) else "Tournament and team names are required."}), 400

    if team_a.lower() == team_b.lower():
        return jsonify({"error": "Teams must have different names."}), 400
    if toss_winner and toss_winner not in {team_a, team_b}:
        return jsonify({"error": "Toss winner must match one of the teams."}), 400
    if toss_result and toss_result not in {"Heads", "Tails"}:
        return jsonify({"error": "Invalid toss result."}), 400
    if toss_result and not toss_winner:
        return jsonify({"error": "Toss winner is required when toss result is set."}), 400
    if toss_winner and not toss_decision:
        return jsonify({"error": "Toss decision is required."}), 400

    match_id = create_match_record(tournament_id, team_a, team_b, toss_result, toss_winner, toss_decision)
    return jsonify({"ok": True, "match_id": match_id, "redirect_url": url_for("match_page", match_id=match_id)}), 201


@app.post("/innings/<int:innings_id>/event")
def add_event(innings_id):
    payload = request.get_json(silent=True) or {}
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        editable, error = ensure_match_editable(cursor, innings_id)
        if error:
            message, status = error
            return jsonify({"error": message}), status
        innings_row, _match_row = editable

        try:
            snapshot_before = serialize_innings_state(cursor, innings_id)
            runs, metadata = apply_event_logic(cursor, innings_row, payload)
        except ValueError as exc:
            conn.rollback()
            return jsonify({"error": str(exc)}), 400

        cursor.execute(
            """
            INSERT INTO events (innings_id, event_type, runs, metadata, snapshot_before, timestamp)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                innings_id,
                payload.get("event_type"),
                runs,
                json.dumps(metadata),
                json.dumps(snapshot_before),
                datetime.utcnow().isoformat(),
            ),
        )
        finalize_match_state_after_event(cursor, innings_id)
        conn.commit()

    return jsonify(load_match_state(innings_row["match_id"]))


@app.post("/innings/<int:innings_id>/undo")
def undo_event(innings_id):
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        editable, error = ensure_match_editable(cursor, innings_id)
        if error:
            message, status = error
            return jsonify({"error": message}), status
        innings_row, _match_row = editable

        event = cursor.execute(
            "SELECT * FROM events WHERE innings_id = ? ORDER BY id DESC LIMIT 1",
            (innings_id,),
        ).fetchone()
        if not event:
            return jsonify({"error": "No events to undo."}), 400

        snapshot = json.loads(event["snapshot_before"])
        restore_innings_state(cursor, snapshot)
        cursor.execute("DELETE FROM events WHERE id = ?", (event["id"],))
        conn.commit()

    return jsonify(load_match_state(innings_row["match_id"]))


@app.post("/innings/<int:innings_id>/end")
def end_innings(innings_id):
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        editable, error = ensure_match_editable(cursor, innings_id)
        if error:
            message, status = error
            return jsonify({"error": message}), status
        innings_row, match_row = editable

        cursor.execute("UPDATE innings SET is_locked = 1 WHERE id = ?", (innings_id,))
        if innings_row["innings_number"] == 1:
            start_second_innings(cursor, match_row)
        conn.commit()

    return jsonify(load_match_state(match_row["id"]))


@app.post("/innings/<int:innings_id>/player")
def update_player_name(innings_id):
    payload = request.get_json(silent=True) or {}
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        editable, error = ensure_match_editable(cursor, innings_id)
        if error:
            message, status = error
            return jsonify({"error": message}), status
        innings_row, match_row = editable

        try:
            rename_player_in_innings(
                cursor,
                innings_row,
                payload.get("old_name"),
                payload.get("new_name"),
                payload.get("role"),
            )
        except ValueError as exc:
            conn.rollback()
            return jsonify({"error": str(exc)}), 400

        conn.commit()

    return jsonify(load_match_state(match_row["id"]))


@app.post("/match/<int:match_id>/end")
def end_match(match_id):
    with closing(get_db_connection()) as conn:
        cursor = conn.cursor()
        match_row = cursor.execute("SELECT * FROM matches WHERE id = ?", (match_id,)).fetchone()
        if not match_row:
            return jsonify({"error": "Match not found."}), 404
        if match_row["status"] == "Completed":
            return jsonify({"error": "Match is already complete."}), 400

        complete_match(cursor, match_id)
        conn.commit()

    return jsonify(load_match_state(match_id))


@app.template_filter("status_class")
def status_class(value):
    return "completed" if value == "Completed" else "live"


if __name__ == "__main__":
    init_db()
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=True)
else:
    init_db()
