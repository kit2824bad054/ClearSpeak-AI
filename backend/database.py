"""SQLite storage for ClearSpeak AI speech analysis history.

Stores only analysis metrics and transcript text — audio files are never saved.
"""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "clearspeak.db"

DEFAULT_GOALS = {
    "target_clarity": 80.0,
    "target_wpm_min": 130,
    "target_wpm_max": 160,
    "max_fillers": 3,
    "daily_goal_attempts": 1,
}


class DuplicateEmailError(Exception):
    """Raised when attempting to register an already-used email address."""


def get_db_path() -> Path:
    """Return the active SQLite database path."""
    env_path = os.getenv("CLEARSPEAK_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


@contextmanager
def _connect(db_path: str | Path | None = None) -> Iterator[sqlite3.Connection]:
    path = Path(db_path) if db_path is not None else get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db(db_path: str | Path | None = None) -> None:
    """Create users, attempts, and user_goals tables if they do not exist."""
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                created_at TEXT NOT NULL,
                wpm REAL NOT NULL,
                word_count INTEGER NOT NULL,
                duration_seconds REAL NOT NULL,
                pace_status TEXT NOT NULL,
                filler_count INTEGER NOT NULL,
                definite_fillers INTEGER NOT NULL,
                possible_fillers INTEGER NOT NULL,
                clarity_score REAL NOT NULL,
                clarity_rating TEXT NOT NULL,
                transcript TEXT NOT NULL,
                analysis_json TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        # Migrate pre-auth attempts table if user_id column is missing
        attempt_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(attempts)").fetchall()
        }
        if "user_id" not in attempt_cols:
            conn.execute("ALTER TABLE attempts ADD COLUMN user_id INTEGER")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS user_goals (
                user_id INTEGER PRIMARY KEY,
                target_clarity REAL NOT NULL,
                target_wpm_min INTEGER NOT NULL,
                target_wpm_max INTEGER NOT NULL,
                max_fillers INTEGER NOT NULL,
                daily_goal_attempts INTEGER NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        conn.commit()


def create_user(
    name: str,
    email: str,
    password_hash: str,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Insert a new user and return their safe public profile."""
    init_db(db_path)
    normalized_email = email.strip().lower()
    created_at = datetime.now(timezone.utc).isoformat()

    try:
        with _connect(db_path) as conn:
            cursor = conn.execute(
                """
                INSERT INTO users (name, email, password_hash, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (name.strip(), normalized_email, password_hash, created_at),
            )
            user_id = int(cursor.lastrowid)
    except sqlite3.IntegrityError as exc:
        raise DuplicateEmailError(
            "An account with this email address already exists."
        ) from exc

    return {
        "id": user_id,
        "name": name.strip(),
        "email": normalized_email,
        "created_at": created_at,
    }


def get_user_by_email(
    email: str, db_path: str | Path | None = None
) -> dict[str, Any] | None:
    """Look up a user record (including password_hash) by normalized email."""
    init_db(db_path)
    normalized_email = email.strip().lower()
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE email = ?", (normalized_email,)
        ).fetchone()
    if row is None:
        return None
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "password_hash": row["password_hash"],
        "created_at": row["created_at"],
    }


def get_user_by_id(
    user_id: int, db_path: str | Path | None = None
) -> dict[str, Any] | None:
    """Return a user's safe public profile (without password_hash) by ID."""
    init_db(db_path)
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT id, name, email, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    if row is None:
        return None
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "created_at": row["created_at"],
    }


def save_attempt(
    transcript_text: str,
    analysis: dict[str, Any],
    user_id: int | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Save a completed speech analysis result (no audio stored) and return the record."""
    init_db(db_path)
    created_at = datetime.now(timezone.utc).isoformat()

    pace = analysis["pace"]
    fillers = analysis["fillers"]
    clarity = analysis["clarity"]

    with _connect(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO attempts (
                user_id,
                created_at,
                wpm,
                word_count,
                duration_seconds,
                pace_status,
                filler_count,
                definite_fillers,
                possible_fillers,
                clarity_score,
                clarity_rating,
                transcript,
                analysis_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                created_at,
                float(pace["wpm"]),
                int(pace["word_count"]),
                float(pace["duration_seconds"]),
                str(pace["status"]),
                int(fillers["total_count"]),
                int(fillers["definite_count"]),
                int(fillers["possible_count"]),
                float(clarity["score"]),
                str(clarity["rating"]),
                transcript_text,
                json.dumps(analysis),
            ),
        )
        conn.commit()
        attempt_id = int(cursor.lastrowid)

    return {
        "id": attempt_id,
        "user_id": user_id,
        "created_at": created_at,
        "wpm": float(pace["wpm"]),
        "word_count": int(pace["word_count"]),
        "duration_seconds": float(pace["duration_seconds"]),
        "pace_status": str(pace["status"]),
        "filler_count": int(fillers["total_count"]),
        "definite_fillers": int(fillers["definite_count"]),
        "possible_fillers": int(fillers["possible_count"]),
        "clarity_score": float(clarity["score"]),
        "clarity_rating": str(clarity["rating"]),
        "transcript": transcript_text,
        "analysis": analysis,
    }


def _row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "created_at": row["created_at"],
        "wpm": row["wpm"],
        "word_count": row["word_count"],
        "duration_seconds": row["duration_seconds"],
        "pace_status": row["pace_status"],
        "filler_count": row["filler_count"],
        "definite_fillers": row["definite_fillers"],
        "possible_fillers": row["possible_fillers"],
        "clarity_score": row["clarity_score"],
        "clarity_rating": row["clarity_rating"],
        "transcript": row["transcript"],
        "analysis": json.loads(row["analysis_json"]),
    }


def get_attempts(
    user_id: int | None = None,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Return saved attempts ordered newest first, scoped to user_id when given."""
    init_db(db_path)
    with _connect(db_path) as conn:
        if user_id is not None:
            rows = conn.execute(
                "SELECT * FROM attempts WHERE user_id = ? ORDER BY id DESC",
                (user_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM attempts ORDER BY id DESC"
            ).fetchall()
    return [_row_to_dict(row) for row in rows]


def delete_attempt(
    attempt_id: int,
    user_id: int | None = None,
    db_path: str | Path | None = None,
) -> bool:
    """Delete an attempt by ID (scoped to user_id when given)."""
    init_db(db_path)
    with _connect(db_path) as conn:
        if user_id is not None:
            cursor = conn.execute(
                "DELETE FROM attempts WHERE id = ? AND user_id = ?",
                (attempt_id, user_id),
            )
        else:
            cursor = conn.execute(
                "DELETE FROM attempts WHERE id = ?", (attempt_id,)
            )
        conn.commit()
        return cursor.rowcount > 0


def get_goals(
    user_id: int = 1, db_path: str | Path | None = None
) -> dict[str, Any]:
    """Return a user's goals from SQLite, or defaults if not customized yet."""
    init_db(db_path)
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM user_goals WHERE user_id = ?", (user_id,)
        ).fetchone()
    if row is None:
        return dict(DEFAULT_GOALS)
    return {
        "target_clarity": float(row["target_clarity"]),
        "target_wpm_min": int(row["target_wpm_min"]),
        "target_wpm_max": int(row["target_wpm_max"]),
        "max_fillers": int(row["max_fillers"]),
        "daily_goal_attempts": int(row["daily_goal_attempts"]),
    }


def save_goals(
    target_clarity: float,
    target_wpm_min: int,
    target_wpm_max: int,
    max_fillers: int,
    daily_goal_attempts: int,
    user_id: int = 1,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Upsert a user's practice goals in SQLite."""
    init_db(db_path)
    updated_at = datetime.now(timezone.utc).isoformat()
    with _connect(db_path) as conn:
        conn.execute(
            """
            INSERT INTO user_goals (
                user_id, target_clarity, target_wpm_min, target_wpm_max,
                max_fillers, daily_goal_attempts, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                target_clarity = excluded.target_clarity,
                target_wpm_min = excluded.target_wpm_min,
                target_wpm_max = excluded.target_wpm_max,
                max_fillers = excluded.max_fillers,
                daily_goal_attempts = excluded.daily_goal_attempts,
                updated_at = excluded.updated_at
            """,
            (
                user_id,
                float(target_clarity),
                int(target_wpm_min),
                int(target_wpm_max),
                int(max_fillers),
                int(daily_goal_attempts),
                updated_at,
            ),
        )
        conn.commit()
    return get_goals(user_id=user_id, db_path=db_path)


def _parse_attempt_date(iso_str: str) -> date | None:
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        return dt.date()
    except ValueError:
        return None


def compute_progress_stats(
    attempts: list[dict[str, Any]],
    goals: dict[str, Any],
    today_date: date | None = None,
) -> dict[str, Any]:
    """Compute daily streaks, today's goal progress, and unlocked badges."""
    today = today_date or datetime.now(timezone.utc).date()

    attempt_dates: list[date] = []
    today_count = 0
    for item in attempts:
        d = _parse_attempt_date(str(item.get("created_at") or ""))
        if d is not None:
            attempt_dates.append(d)
            if d == today:
                today_count += 1

    unique_days = sorted(set(attempt_dates))

    # Longest consecutive streak across all saved history
    longest_streak = 0
    run = 0
    prev_day: date | None = None
    for d in unique_days:
        if prev_day is not None and (d - prev_day).days == 1:
            run += 1
        else:
            run = 1
        longest_streak = max(longest_streak, run)
        prev_day = d

    # Current streak: consecutive days ending today (or yesterday if not practiced today yet)
    day_set = set(unique_days)
    current_streak = 0
    cursor_day = today if today in day_set else today - timedelta(days=1)
    while cursor_day in day_set:
        current_streak += 1
        cursor_day -= timedelta(days=1)

    target_clarity = float(goals["target_clarity"])
    wpm_min = int(goals["target_wpm_min"])
    wpm_max = int(goals["target_wpm_max"])
    max_fillers = int(goals["max_fillers"])
    daily_goal = int(goals["daily_goal_attempts"])

    total_attempts = len(attempts)
    hit_pace_goal = any(wpm_min <= a["wpm"] <= wpm_max for a in attempts)
    hit_filler_goal = any(a["filler_count"] <= max_fillers for a in attempts)
    hit_clarity_goal = any(a["clarity_score"] >= target_clarity for a in attempts)

    badges = [
        {
            "id": "first_step",
            "title": "First Step",
            "description": "Complete your first speech analysis.",
            "unlocked": total_attempts >= 1,
        },
        {
            "id": "steady_pace",
            "title": "Steady Pace",
            "description": f"Speak within your {wpm_min}-{wpm_max} WPM target.",
            "unlocked": hit_pace_goal,
        },
        {
            "id": "filler_fighter",
            "title": "Filler Fighter",
            "description": f"Finish a clip with {max_fillers} or fewer fillers.",
            "unlocked": hit_filler_goal,
        },
        {
            "id": "crystal_clear",
            "title": "Crystal Clear",
            "description": f"Reach a clarity score of {int(target_clarity)}+.",
            "unlocked": hit_clarity_goal,
        },
        {
            "id": "streak_3",
            "title": "3-Day Streak",
            "description": "Practice for 3 consecutive days.",
            "unlocked": longest_streak >= 3,
        },
        {
            "id": "streak_7",
            "title": "7-Day Streak",
            "description": "Practice for 7 consecutive days.",
            "unlocked": longest_streak >= 7,
        },
        {
            "id": "five_sessions",
            "title": "Dedicated Speaker",
            "description": "Complete 5 or more saved sessions.",
            "unlocked": total_attempts >= 5,
        },
    ]

    return {
        "total_attempts": total_attempts,
        "today_attempts": today_count,
        "daily_goal_attempts": daily_goal,
        "daily_goal_met": today_count >= daily_goal,
        "current_streak": current_streak,
        "longest_streak": longest_streak,
        "badges": badges,
    }
