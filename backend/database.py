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
    """Create users, attempts, user_goals, and xp_events tables if they do not exist."""
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                xp INTEGER NOT NULL DEFAULT 0,
                leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )
        # Migrate existing users table if xp or leaderboard_opt_in columns are missing
        user_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(users)").fetchall()
        }
        if "xp" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN xp INTEGER NOT NULL DEFAULT 0")
        if "leaderboard_opt_in" not in user_cols:
            conn.execute(
                "ALTER TABLE users ADD COLUMN leaderboard_opt_in INTEGER NOT NULL DEFAULT 0"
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
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS xp_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                amount INTEGER NOT NULL,
                reason TEXT NOT NULL,
                challenge_key TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS grammar_cache (
                cache_key TEXT PRIMARY KEY,
                result_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS grammar_mistakes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                attempt_id INTEGER,
                created_at TEXT NOT NULL,
                original TEXT NOT NULL,
                corrected TEXT NOT NULL,
                flagged_sentence TEXT NOT NULL,
                corrected_sentence TEXT NOT NULL,
                category TEXT NOT NULL,
                reason TEXT NOT NULL,
                practiced_count INTEGER NOT NULL DEFAULT 0,
                mastered INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS grammar_checks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                attempt_id INTEGER,
                created_at TEXT NOT NULL,
                grammar_score REAL NOT NULL,
                mistake_count INTEGER NOT NULL,
                word_count INTEGER NOT NULL,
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


def get_attempt_by_id(
    attempt_id: int,
    user_id: int | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    """Return a single saved attempt by ID, scoped to user_id when provided."""
    init_db(db_path)
    with _connect(db_path) as conn:
        if user_id is not None:
            row = conn.execute(
                "SELECT * FROM attempts WHERE id = ? AND user_id = ?",
                (attempt_id, user_id),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT * FROM attempts WHERE id = ?", (attempt_id,)
            ).fetchone()
    return _row_to_dict(row) if row is not None else None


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
    hit_under_5_fillers = any(a["filler_count"] < 5 for a in attempts)
    hit_150_sweet_spot = any(145.0 <= a["wpm"] <= 155.0 for a in attempts)
    hit_clarity_goal = any(a["clarity_score"] >= target_clarity for a in attempts)

    # Weekly progress summary (last 7 days inclusive vs prior 7 days)
    week_start = today - timedelta(days=6)
    prev_week_start = today - timedelta(days=13)
    prev_week_end = today - timedelta(days=7)

    this_week: list[dict[str, Any]] = []
    prev_week: list[dict[str, Any]] = []
    this_week_days: set[date] = set()

    for item in attempts:
        d = _parse_attempt_date(str(item.get("created_at") or ""))
        if d is None:
            continue
        if week_start <= d <= today:
            this_week.append(item)
            this_week_days.add(d)
        elif prev_week_start <= d <= prev_week_end:
            prev_week.append(item)

    weekly_avg_clarity = (
        round(sum(a["clarity_score"] for a in this_week) / len(this_week), 1)
        if this_week
        else None
    )
    prev_avg_clarity = (
        round(sum(a["clarity_score"] for a in prev_week) / len(prev_week), 1)
        if prev_week
        else None
    )
    weekly_clarity_delta = (
        round(weekly_avg_clarity - prev_avg_clarity, 1)
        if weekly_avg_clarity is not None and prev_avg_clarity is not None
        else None
    )

    weekly_days_activity = [
        {
            "date": (week_start + timedelta(days=offset)).isoformat(),
            "practiced": (week_start + timedelta(days=offset)) in this_week_days,
        }
        for offset in range(7)
    ]

    weekly_summary = {
        "attempts_count": len(this_week),
        "active_days": len(this_week_days),
        "total_minutes": round(
            sum(float(a.get("duration_seconds") or 0.0) for a in this_week) / 60.0,
            1,
        ),
        "avg_clarity": weekly_avg_clarity,
        "avg_wpm": round(sum(a["wpm"] for a in this_week) / len(this_week), 1)
        if this_week
        else None,
        "avg_fillers": round(
            sum(a["filler_count"] for a in this_week) / len(this_week), 1
        )
        if this_week
        else None,
        "clarity_delta": weekly_clarity_delta,
        "days": weekly_days_activity,
    }

    badges = [
        {
            "id": "first_step",
            "title": "First Recording",
            "description": "Complete your first speech recording.",
            "unlocked": total_attempts >= 1,
        },
        {
            "id": "streak_3",
            "title": "3-Day Streak",
            "description": "Practice for 3 consecutive days.",
            "unlocked": longest_streak >= 3,
        },
        {
            "id": "under_5_fillers",
            "title": "Under 5 Fillers",
            "description": "Finish a recording with fewer than 5 filler words.",
            "unlocked": hit_under_5_fillers,
        },
        {
            "id": "sweet_spot_150",
            "title": "150 WPM Sweet Spot",
            "description": "Hit the 145-155 WPM golden conversational pace.",
            "unlocked": hit_150_sweet_spot,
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

    streak_flame = compute_streak_flame(current_streak, longest_streak)

    return {
        "total_attempts": total_attempts,
        "today_attempts": today_count,
        "daily_goal_attempts": daily_goal,
        "daily_goal_met": today_count >= daily_goal,
        "current_streak": current_streak,
        "longest_streak": longest_streak,
        "streak_flame": streak_flame,
        "weekly_summary": weekly_summary,
        "badges": badges,
    }


LEVEL_TITLES = [
    "Starter Voice",
    "Steady Speaker",
    "Clear Communicator",
    "Confident Presenter",
    "Articulate Pro",
    "Master Orator",
]


def _xp_required_for_level(level: int) -> int:
    """Cumulative XP needed to reach a given 1-based level (L1=0, L2=100, L3=300, ...)."""
    if level <= 1:
        return 0
    return 50 * level * (level - 1)


def calculate_level_info(total_xp: int) -> dict[str, Any]:
    """Compute 1-based level, title, and progress bar info from total XP."""
    safe_xp = max(0, int(total_xp or 0))
    level = 1
    while safe_xp >= _xp_required_for_level(level + 1):
        level += 1

    current_floor = _xp_required_for_level(level)
    next_target = _xp_required_for_level(level + 1)
    span = max(1, next_target - current_floor)
    into_level = safe_xp - current_floor
    progress_percent = round((into_level / span) * 100.0, 1)
    title = LEVEL_TITLES[min(level - 1, len(LEVEL_TITLES) - 1)]

    return {
        "level": level,
        "title": title,
        "total_xp": safe_xp,
        "current_level_xp": current_floor,
        "next_level_xp": next_target,
        "xp_into_level": into_level,
        "xp_needed_for_next": max(0, next_target - safe_xp),
        "progress_percent": progress_percent,
    }


def compute_streak_flame(current_streak: int, longest_streak: int) -> dict[str, Any]:
    """Return streak flame tier & encouraging label."""
    if current_streak >= 7:
        tier = "inferno"
        label = f"{current_streak}-Day Inferno"
    elif current_streak >= 3:
        tier = "blaze"
        label = f"{current_streak}-Day Blaze"
    elif current_streak >= 1:
        tier = "spark"
        label = f"{current_streak}-Day Spark"
    else:
        tier = "cold"
        label = "Light your flame today"

    return {
        "active": current_streak > 0,
        "tier": tier,
        "label": label,
        "current_streak": current_streak,
        "longest_streak": longest_streak,
    }


def _pace_target_distance(wpm: float) -> float:
    if 130.0 <= wpm <= 160.0:
        return 0.0
    if wpm < 130.0:
        return 130.0 - wpm
    return wpm - 160.0


def get_daily_challenges(
    attempts: list[dict[str, Any]],
    claimed_keys: set[str] | None = None,
    today_date: date | None = None,
) -> list[dict[str, Any]]:
    """Return today's 3 daily challenges and their completion status."""
    today = today_date or datetime.now(timezone.utc).date()
    today_iso = today.isoformat()
    claimed = claimed_keys or set()

    # Separate today's attempts (newest first) and earlier baseline attempts
    today_attempts: list[dict[str, Any]] = []
    for item in attempts:
        d = _parse_attempt_date(str(item.get("created_at") or ""))
        if d == today:
            today_attempts.append(item)

    # Challenge 1: Complete 1 recording today
    c1_done = len(today_attempts) >= 1 or f"{today_iso}:daily_warmup" in claimed

    # Challenge 2: Hit 130-160 WPM OR improve pace distance over previous attempt today
    c2_done = f"{today_iso}:daily_pace_progress" in claimed
    # Challenge 3: Fewer than 5 fillers OR reduced fillers vs previous attempt today
    c3_done = f"{today_iso}:daily_clean_delivery" in claimed

    for idx, att in enumerate(attempts):
        d = _parse_attempt_date(str(att.get("created_at") or ""))
        if d != today:
            continue
        wpm = float(att.get("wpm") or 0.0)
        fillers = int(att.get("filler_count") or 0)
        prev = attempts[idx + 1] if idx + 1 < len(attempts) else None

        if 130.0 <= wpm <= 160.0:
            c2_done = True
        elif prev is not None and _pace_target_distance(wpm) < _pace_target_distance(
            float(prev.get("wpm") or 0.0)
        ):
            c2_done = True

        if fillers < 5:
            c3_done = True
        elif prev is not None and fillers < int(prev.get("filler_count") or 0):
            c3_done = True

    return [
        {
            "id": "daily_warmup",
            "challenge_key": f"{today_iso}:daily_warmup",
            "title": "Daily Warm-Up",
            "description": "Complete at least 1 speech recording today.",
            "xp_reward": 25,
            "completed": c1_done,
        },
        {
            "id": "daily_pace_progress",
            "challenge_key": f"{today_iso}:daily_pace_progress",
            "title": "Steady Pace Progress",
            "description": "Hit 130-160 WPM or get closer to target than your previous clip.",
            "xp_reward": 40,
            "completed": c2_done,
        },
        {
            "id": "daily_clean_delivery",
            "challenge_key": f"{today_iso}:daily_clean_delivery",
            "title": "Clean Delivery",
            "description": "Finish with under 5 fillers or fewer fillers than your last clip.",
            "xp_reward": 40,
            "completed": c3_done,
        },
    ]


def calculate_session_xp(
    analysis: dict[str, Any],
    previous_attempts: list[dict[str, Any]],
    current_streak: int = 0,
) -> dict[str, Any]:
    """Compute beginner-fair XP rewarding effort and improvement over previous attempts."""
    reasons: list[dict[str, Any]] = []
    total = 0

    # 1. Base effort XP for practicing regardless of raw clarity score
    base_xp = 30
    total += base_xp
    reasons.append({"label": "Practice session completed", "xp": base_xp})

    curr_clarity = float((analysis.get("clarity") or {}).get("score") or 0.0)
    curr_wpm = float((analysis.get("pace") or {}).get("wpm") or 0.0)
    curr_fillers = int((analysis.get("fillers") or {}).get("total_count") or 0)

    if not previous_attempts:
        welcome_xp = 20
        total += welcome_xp
        reasons.append({"label": "First recording welcome bonus", "xp": welcome_xp})
    else:
        prev = previous_attempts[0]
        prev_clarity = float(prev.get("clarity_score") or 0.0)
        prev_wpm = float(prev.get("wpm") or 0.0)
        prev_fillers = int(prev.get("filler_count") or 0)

        # Fair clarity improvement reward (+10 to +35 XP)
        if curr_clarity > prev_clarity:
            delta_c = curr_clarity - prev_clarity
            bonus_c = min(35, max(10, int(round(delta_c * 3))))
            total += bonus_c
            reasons.append(
                {
                    "label": f"Clarity improved (+{delta_c:.1f} pts vs last clip)",
                    "xp": bonus_c,
                }
            )

        # Fair filler reduction reward (+5 per filler cut, up to +25 XP)
        if curr_fillers < prev_fillers:
            cut = prev_fillers - curr_fillers
            bonus_f = min(25, cut * 5)
            total += bonus_f
            reasons.append(
                {
                    "label": f"Reduced fillers ({prev_fillers} -> {curr_fillers})",
                    "xp": bonus_f,
                }
            )

        # Pace closer to 130-160 WPM reward
        if _pace_target_distance(curr_wpm) < _pace_target_distance(prev_wpm):
            bonus_p = 15
            total += bonus_p
            reasons.append(
                {"label": "Speaking pace moved closer to 130-160 WPM", "xp": bonus_p}
            )

    if current_streak >= 2:
        streak_xp = 10
        total += streak_xp
        reasons.append({"label": f"{current_streak}-day streak momentum", "xp": streak_xp})

    return {"xp_earned": total, "reasons": reasons}


def award_session_xp(
    user_id: int,
    analysis: dict[str, Any],
    previous_attempts: list[dict[str, Any]],
    current_attempt: dict[str, Any],
    today_date: date | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Persist earned session + daily-challenge XP in SQLite and detect level-ups."""
    init_db(db_path)
    today = today_date or datetime.now(timezone.utc).date()
    today_iso = today.isoformat()
    created_at = datetime.now(timezone.utc).isoformat()

    goals = get_goals(user_id=user_id, db_path=db_path)
    all_attempts = [current_attempt, *previous_attempts]
    updated_stats = compute_progress_stats(all_attempts, goals, today_date=today)

    session_reward = calculate_session_xp(
        analysis=analysis,
        previous_attempts=previous_attempts,
        current_streak=updated_stats["current_streak"],
    )

    with _connect(db_path) as conn:
        user_row = conn.execute(
            "SELECT xp FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        prev_xp = int(user_row["xp"]) if user_row is not None else 0

        claimed_rows = conn.execute(
            "SELECT challenge_key FROM xp_events WHERE user_id = ? AND challenge_key IS NOT NULL",
            (user_id,),
        ).fetchall()
        claimed_keys = {str(r["challenge_key"]) for r in claimed_rows}

        challenges = get_daily_challenges(
            all_attempts, claimed_keys=claimed_keys, today_date=today
        )

        reasons = list(session_reward["reasons"])
        total_awarded = int(session_reward["xp_earned"])
        newly_completed_challenges: list[dict[str, Any]] = []

        # Log base + improvement XP
        if total_awarded > 0:
            conn.execute(
                """
                INSERT INTO xp_events (user_id, created_at, amount, reason, challenge_key)
                VALUES (?, ?, ?, ?, NULL)
                """,
                (user_id, created_at, total_awarded, "session_and_improvement"),
            )

        # Award newly completed daily challenges once per day
        for ch in challenges:
            if ch["completed"] and ch["challenge_key"] not in claimed_keys:
                reward = int(ch["xp_reward"])
                total_awarded += reward
                reasons.append(
                    {"label": f"Daily Challenge: {ch['title']}", "xp": reward}
                )
                newly_completed_challenges.append(ch)
                conn.execute(
                    """
                    INSERT INTO xp_events (user_id, created_at, amount, reason, challenge_key)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (user_id, created_at, reward, ch["id"], ch["challenge_key"]),
                )

        new_xp = prev_xp + total_awarded
        if user_row is not None:
            conn.execute(
                "UPDATE users SET xp = ? WHERE id = ?", (new_xp, user_id)
            )
        conn.commit()

    before_info = calculate_level_info(prev_xp)
    after_info = calculate_level_info(new_xp)

    return {
        "xp_earned": total_awarded,
        "xp_reasons": reasons,
        "xp_info": after_info,
        "leveled_up": after_info["level"] > before_info["level"],
        "previous_level": before_info["level"],
        "new_level": after_info["level"],
        "newly_completed_challenges": newly_completed_challenges,
    }


def get_user_gamification(
    user_id: int,
    today_date: date | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Return full XP, level, streak flame, daily challenges, and opt-in leaderboard."""
    init_db(db_path)
    today = today_date or datetime.now(timezone.utc).date()

    attempts = get_attempts(user_id=user_id, db_path=db_path)
    goals = get_goals(user_id=user_id, db_path=db_path)
    stats = compute_progress_stats(attempts, goals, today_date=today)

    with _connect(db_path) as conn:
        user_row = conn.execute(
            "SELECT xp, leaderboard_opt_in FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        total_xp = int(user_row["xp"]) if user_row is not None else 0
        opt_in = bool(user_row["leaderboard_opt_in"]) if user_row is not None else False

        claimed_rows = conn.execute(
            "SELECT challenge_key FROM xp_events WHERE user_id = ? AND challenge_key IS NOT NULL",
            (user_id,),
        ).fetchall()
        claimed_keys = {str(r["challenge_key"]) for r in claimed_rows}

    xp_info = calculate_level_info(total_xp)
    daily_challenges = get_daily_challenges(
        attempts, claimed_keys=claimed_keys, today_date=today
    )
    leaderboard = get_weekly_leaderboard(
        current_user_id=user_id, today_date=today, db_path=db_path
    )

    return {
        "xp_info": xp_info,
        "streak_flame": stats["streak_flame"],
        "daily_challenges": daily_challenges,
        "badges": stats["badges"],
        "weekly_summary": stats["weekly_summary"],
        "leaderboard_opt_in": opt_in,
        "weekly_leaderboard": leaderboard,
    }


def set_leaderboard_opt_in(
    user_id: int, opt_in: bool, db_path: str | Path | None = None
) -> bool:
    """Toggle whether the user appears (display name only) on the weekly leaderboard."""
    init_db(db_path)
    flag = 1 if opt_in else 0
    with _connect(db_path) as conn:
        conn.execute(
            "UPDATE users SET leaderboard_opt_in = ? WHERE id = ?",
            (flag, user_id),
        )
        conn.commit()
    return bool(opt_in)


def get_weekly_leaderboard(
    current_user_id: int | None = None,
    today_date: date | None = None,
    db_path: str | Path | None = None,
    limit: int = 10,
) -> list[dict[str, Any]]:
    """Return opted-in weekly XP leaderboard with display names only (never emails)."""
    init_db(db_path)
    today = today_date or datetime.now(timezone.utc).date()
    week_start = today - timedelta(days=6)

    with _connect(db_path) as conn:
        opted_users = conn.execute(
            "SELECT id, name, xp FROM users WHERE leaderboard_opt_in = 1"
        ).fetchall()
        if not opted_users:
            return []

        event_rows = conn.execute(
            """
            SELECT e.user_id, e.amount, e.created_at
            FROM xp_events e
            JOIN users u ON u.id = e.user_id
            WHERE u.leaderboard_opt_in = 1
            """
        ).fetchall()

    weekly_xp_by_user: dict[int, int] = {int(u["id"]): 0 for u in opted_users}
    for row in event_rows:
        d = _parse_attempt_date(str(row["created_at"] or ""))
        if d is not None and week_start <= d <= today:
            uid = int(row["user_id"])
            weekly_xp_by_user[uid] = weekly_xp_by_user.get(uid, 0) + int(row["amount"])

    entries = []
    for u in opted_users:
        uid = int(u["id"])
        level_info = calculate_level_info(int(u["xp"]))
        entries.append(
            {
                "name": str(u["name"]),
                "weekly_xp": weekly_xp_by_user.get(uid, 0),
                "level": level_info["level"],
                "title": level_info["title"],
                "is_current_user": uid == current_user_id,
            }
        )

    entries.sort(key=lambda item: (-item["weekly_xp"], -item["level"], item["name"].lower()))
    ranked = []
    for idx, entry in enumerate(entries[:limit], start=1):
        ranked.append({"rank": idx, **entry})
    return ranked


def get_cached_grammar(
    cache_key: str, db_path: str | Path | None = None
) -> dict[str, Any] | None:
    """Return a cached grammar analysis payload by hash key, or None on cache miss."""
    init_db(db_path)
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT result_json FROM grammar_cache WHERE cache_key = ?",
            (cache_key,),
        ).fetchone()
    if row is None:
        return None
    try:
        parsed = json.loads(row["result_json"])
    except (json.JSONDecodeError, TypeError):
        return None
    return parsed if isinstance(parsed, dict) else None


def save_cached_grammar(
    cache_key: str,
    result: dict[str, Any],
    db_path: str | Path | None = None,
) -> None:
    """Persist a grammar analysis result in SQLite cache (transcript text only)."""
    init_db(db_path)
    created_at = datetime.now(timezone.utc).isoformat()
    payload_json = json.dumps(result)
    with _connect(db_path) as conn:
        conn.execute(
            """
            INSERT INTO grammar_cache (cache_key, result_json, created_at)
            VALUES (?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                result_json = excluded.result_json,
                created_at = excluded.created_at
            """,
            (cache_key, payload_json, created_at),
        )
        conn.commit()


def _resolve_corrected_sentence(
    mistake: dict[str, Any],
    flagged_lookup: dict[str, str],
) -> str:
    flagged = str(mistake.get("sentence") or "").strip()
    if flagged and flagged in flagged_lookup:
        return flagged_lookup[flagged]
    orig = str(mistake.get("original") or "")
    sugg = str(mistake.get("suggested_correction") or "")
    if flagged and orig and sugg and orig in flagged:
        return flagged.replace(orig, sugg, 1)
    return sugg or flagged or orig


def save_user_grammar_results(
    user_id: int,
    grammar_result: dict[str, Any],
    attempt_id: int | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Persist each grammar mistake and check summary in SQLite per user."""
    init_db(db_path)
    created_at = datetime.now(timezone.utc).isoformat()
    score = float(grammar_result.get("score") or 0.0)
    mistakes = list(grammar_result.get("mistakes") or [])
    word_count = int(grammar_result.get("word_count") or 0)

    flagged_lookup: dict[str, str] = {}
    for item in grammar_result.get("flagged_sentences") or []:
        if isinstance(item, dict):
            f_sent = str(item.get("flagged_sentence") or "").strip()
            c_sent = str(item.get("corrected_sentence") or "").strip()
            if f_sent and c_sent:
                flagged_lookup[f_sent] = c_sent

    with _connect(db_path) as conn:
        if attempt_id is not None:
            existing = conn.execute(
                "SELECT id FROM grammar_checks WHERE user_id = ? AND attempt_id = ?",
                (user_id, attempt_id),
            ).fetchone()
            if existing is not None:
                return {"saved_count": 0, "skipped_duplicate": True}

        conn.execute(
            """
            INSERT INTO grammar_checks (
                user_id, attempt_id, created_at, grammar_score, mistake_count, word_count
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (user_id, attempt_id, created_at, score, len(mistakes), word_count),
        )

        for m in mistakes:
            original = str(m.get("original") or "").strip()
            corrected = str(m.get("suggested_correction") or "").strip()
            flagged_sentence = str(m.get("sentence") or original).strip()
            corrected_sentence = _resolve_corrected_sentence(m, flagged_lookup)
            category = str(m.get("category") or "word choice").strip().lower()
            reason = str(m.get("reason") or "").strip()
            conn.execute(
                """
                INSERT INTO grammar_mistakes (
                    user_id, attempt_id, created_at, original, corrected,
                    flagged_sentence, corrected_sentence, category, reason
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    attempt_id,
                    created_at,
                    original,
                    corrected,
                    flagged_sentence,
                    corrected_sentence,
                    category,
                    reason,
                ),
            )
        conn.commit()

    return {"saved_count": len(mistakes), "skipped_duplicate": False}


def _row_to_mistake(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "attempt_id": row["attempt_id"],
        "created_at": str(row["created_at"]),
        "original": str(row["original"]),
        "corrected": str(row["corrected"]),
        "flagged_sentence": str(row["flagged_sentence"]),
        "corrected_sentence": str(row["corrected_sentence"]),
        "category": str(row["category"]),
        "reason": str(row["reason"]),
        "practiced_count": int(row["practiced_count"]),
        "mastered": bool(row["mastered"]),
    }


def get_grammar_notebook(
    user_id: int,
    today_date: date | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Return user's mistake notebook grouped by category, counts over time, and weekly chart."""
    init_db(db_path)
    today = today_date or datetime.now(timezone.utc).date()

    with _connect(db_path) as conn:
        mistake_rows = conn.execute(
            """
            SELECT * FROM grammar_mistakes
            WHERE user_id = ?
            ORDER BY id DESC
            """,
            (user_id,),
        ).fetchall()
        check_rows = conn.execute(
            """
            SELECT * FROM grammar_checks
            WHERE user_id = ?
            ORDER BY id ASC
            """,
            (user_id,),
        ).fetchall()

    mistakes = [_row_to_mistake(r) for r in mistake_rows]

    # Count recurring patterns across the user's mistakes
    pattern_counts: dict[tuple[str, str, str], int] = {}
    for m in mistakes:
        pkey = (
            m["category"],
            m["original"].lower(),
            m["corrected"].lower(),
        )
        pattern_counts[pkey] = pattern_counts.get(pkey, 0) + 1

    # Group mistakes by category with daily counts over time
    grouped: dict[str, dict[str, Any]] = {}
    for m in mistakes:
        cat = m["category"]
        m_date = _parse_attempt_date(m["created_at"]) or today
        m_date_iso = m_date.isoformat()
        pkey = (cat, m["original"].lower(), m["corrected"].lower())
        item = {**m, "occurrences": pattern_counts[pkey]}

        if cat not in grouped:
            grouped[cat] = {
                "category": cat,
                "total_count": 0,
                "mastered_count": 0,
                "counts_by_date": {},
                "mistakes": [],
            }
        bucket = grouped[cat]
        bucket["total_count"] += 1
        if m["mastered"]:
            bucket["mastered_count"] += 1
        bucket["counts_by_date"][m_date_iso] = (
            bucket["counts_by_date"].get(m_date_iso, 0) + 1
        )
        bucket["mistakes"].append(item)

    # Last 7 days calendar buckets for consistent over-time plotting
    last_7_days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    last_7_isos = [d.isoformat() for d in last_7_days]

    categories_list: list[dict[str, Any]] = []
    for bucket in grouped.values():
        counts_by_date = bucket.pop("counts_by_date")
        all_dates = sorted(set(last_7_isos) | set(counts_by_date.keys()))
        over_time = [
            {
                "date": d_iso,
                "label": date.fromisoformat(d_iso).strftime("%b %d"),
                "count": counts_by_date.get(d_iso, 0),
            }
            for d_iso in all_dates
        ]
        categories_list.append(
            {
                **bucket,
                "over_time": over_time,
            }
        )

    categories_list.sort(
        key=lambda c: (-c["total_count"], c["category"])
    )

    top_category = categories_list[0]["category"] if categories_list else None
    if categories_list:
        top = categories_list[0]
        plural_suffix = "" if top["total_count"] == 1 else "s"
        summary_insight = (
            f"You make {top['category']} mistakes most often "
            f"({top['total_count']} time{plural_suffix})."
        )
    elif check_rows:
        summary_insight = (
            "Great work! Your analyzed speech has zero grammar mistakes saved so far."
        )
    else:
        summary_insight = (
            "No grammar mistakes saved yet. Record or analyze speech to fill your Mistake Notebook."
        )

    # Weekly grammar improvement series (last 7 days)
    scores_by_day: dict[str, list[float]] = {}
    mistakes_by_day: dict[str, int] = {}
    for row in check_rows:
        c_date = _parse_attempt_date(str(row["created_at"] or "")) or today
        c_iso = c_date.isoformat()
        scores_by_day.setdefault(c_iso, []).append(float(row["grammar_score"] or 0.0))
        mistakes_by_day[c_iso] = mistakes_by_day.get(c_iso, 0) + int(
            row["mistake_count"] or 0
        )

    weekly_improvement: list[dict[str, Any]] = []
    active_scores: list[float] = []
    for d in last_7_days:
        d_iso = d.isoformat()
        day_scores = scores_by_day.get(d_iso, [])
        avg_score = (
            round(sum(day_scores) / len(day_scores), 1) if day_scores else None
        )
        if avg_score is not None:
            active_scores.append(avg_score)
        weekly_improvement.append(
            {
                "date": d_iso,
                "label": d.strftime("%a %d"),
                "avg_score": avg_score,
                "mistake_count": mistakes_by_day.get(d_iso, 0),
                "checks_count": len(day_scores),
            }
        )

    improvement_delta = (
        round(active_scores[-1] - active_scores[0], 1)
        if len(active_scores) >= 2
        else 0.0
    )

    practice_queue = sorted(
        [
            {**m, "occurrences": pattern_counts[(m["category"], m["original"].lower(), m["corrected"].lower())]}
            for m in mistakes
        ],
        key=lambda item: (item["mastered"], -item["occurrences"], -item["id"]),
    )

    return {
        "total_mistakes": len(mistakes),
        "mastered_mistakes": sum(1 for m in mistakes if m["mastered"]),
        "checks_count": len(check_rows),
        "top_category": top_category,
        "summary_insight": summary_insight,
        "categories": categories_list,
        "practice_queue": practice_queue,
        "weekly_improvement": weekly_improvement,
        "weekly_stats": {
            "latest_score": active_scores[-1] if active_scores else None,
            "improvement_delta": improvement_delta,
        },
    }


def award_grammar_practice_xp(
    user_id: int,
    mistake_id: int | None = None,
    accuracy: float = 100.0,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Mark a grammar mistake as practiced/mastered and award XP to the user."""
    init_db(db_path)
    created_at = datetime.now(timezone.utc).isoformat()
    reasons: list[dict[str, Any]] = []
    updated_mistake: dict[str, Any] | None = None

    with _connect(db_path) as conn:
        user_row = conn.execute(
            "SELECT xp FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        prev_xp = int(user_row["xp"]) if user_row is not None else 0

        was_mastered = False
        if mistake_id is not None:
            m_row = conn.execute(
                "SELECT * FROM grammar_mistakes WHERE id = ? AND user_id = ?",
                (mistake_id, user_id),
            ).fetchone()
            if m_row is not None:
                was_mastered = bool(m_row["mastered"])
                conn.execute(
                    """
                    UPDATE grammar_mistakes
                    SET practiced_count = practiced_count + 1, mastered = 1
                    WHERE id = ? AND user_id = ?
                    """,
                    (mistake_id, user_id),
                )
                refreshed = conn.execute(
                    "SELECT * FROM grammar_mistakes WHERE id = ? AND user_id = ?",
                    (mistake_id, user_id),
                ).fetchone()
                if refreshed is not None:
                    updated_mistake = _row_to_mistake(refreshed)

        if not was_mastered:
            base_xp = 25
            xp_earned = base_xp
            reasons.append({"label": "Corrected sentence mastered", "xp": base_xp})
            if accuracy >= 95.0:
                bonus = 10
                xp_earned += bonus
                reasons.append({"label": "Exact spoken match bonus", "xp": bonus})
        else:
            xp_earned = 10
            reasons.append({"label": "Grammar review practice", "xp": 10})

        conn.execute(
            """
            INSERT INTO xp_events (user_id, created_at, amount, reason, challenge_key)
            VALUES (?, ?, ?, ?, NULL)
            """,
            (user_id, created_at, xp_earned, "grammar_practice"),
        )
        new_xp = prev_xp + xp_earned
        if user_row is not None:
            conn.execute(
                "UPDATE users SET xp = ? WHERE id = ?", (new_xp, user_id)
            )
        conn.commit()

    before_info = calculate_level_info(prev_xp)
    after_info = calculate_level_info(new_xp)

    return {
        "xp_earned": xp_earned,
        "xp_reasons": reasons,
        "xp_info": after_info,
        "leveled_up": after_info["level"] > before_info["level"],
        "previous_level": before_info["level"],
        "new_level": after_info["level"],
        "mistake": updated_mistake,
    }


def delete_grammar_mistake(
    mistake_id: int,
    user_id: int,
    db_path: str | Path | None = None,
) -> bool:
    """Delete a saved grammar mistake owned by user_id."""
    init_db(db_path)
    with _connect(db_path) as conn:
        cursor = conn.execute(
            "DELETE FROM grammar_mistakes WHERE id = ? AND user_id = ?",
            (mistake_id, user_id),
        )
        conn.commit()
        return cursor.rowcount > 0
