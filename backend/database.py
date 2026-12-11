"""SQLite storage for ClearSpeak AI speech analysis history.

Stores only analysis metrics and transcript text — audio files are never saved.
"""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "clearspeak.db"


def get_db_path() -> Path:
    """Return the active SQLite database path."""
    env_path = os.getenv("CLEARSPEAK_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


@contextmanager
def _connect(db_path: str | Path | None = None) -> Iterator[sqlite3.Connection]:
    path = Path(db_path) if db_path is not None else get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db(db_path: str | Path | None = None) -> None:
    """Create the attempts table if it does not already exist."""
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS attempts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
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
                analysis_json TEXT NOT NULL
            )
            """
        )
        conn.commit()


def save_attempt(
    transcript_text: str,
    analysis: dict[str, Any],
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
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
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


def get_attempts(db_path: str | Path | None = None) -> list[dict[str, Any]]:
    """Return all saved attempts ordered newest first."""
    init_db(db_path)
    with _connect(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM attempts ORDER BY id DESC"
        ).fetchall()
    return [_row_to_dict(row) for row in rows]


def delete_attempt(attempt_id: int, db_path: str | Path | None = None) -> bool:
    """Delete an attempt by ID. Returns True if a row was deleted."""
    init_db(db_path)
    with _connect(db_path) as conn:
        cursor = conn.execute("DELETE FROM attempts WHERE id = ?", (attempt_id,))
        conn.commit()
        return cursor.rowcount > 0
