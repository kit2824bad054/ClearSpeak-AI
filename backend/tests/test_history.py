from datetime import date
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

import database
import main


def _sample_analysis(wpm: float = 145.0, fillers: int = 2, score: float = 88.5) -> dict:
    return {
        "pace": {
            "word_count": 30,
            "duration_seconds": 12.4,
            "wpm": wpm,
            "target_min": 130,
            "target_max": 160,
            "status": "optimal",
        },
        "fillers": {
            "total_count": fillers,
            "definite_count": fillers,
            "possible_count": 0,
            "items": [],
        },
        "pauses": {
            "threshold_seconds": 1.0,
            "count": 0,
            "total_pause_duration": 0.0,
            "items": [],
        },
        "volume_consistency": {
            "available": True,
            "consistency_score": 90.0,
            "coefficient_of_variation": 0.1,
            "mean_db": -6.0,
            "std_db": 1.5,
            "status": "consistent",
        },
        "clarity": {
            "score": score,
            "max_score": 100,
            "rating": "Excellent",
            "breakdown": {
                "pace_points": 30.0,
                "filler_points": 24.0,
                "pause_points": 20.0,
                "volume_points": 14.5,
            },
        },
    }


class TestDatabaseAndHistory(unittest.TestCase):
    def test_save_list_and_delete_attempts_in_sqlite(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "history.db"

            first = database.save_attempt(
                "First speech transcript",
                _sample_analysis(wpm=120.0, fillers=4, score=72.0),
                db_path=db_path,
            )
            second = database.save_attempt(
                "Second clearer transcript",
                _sample_analysis(wpm=148.0, fillers=1, score=91.5),
                db_path=db_path,
            )

            attempts = database.get_attempts(db_path=db_path)
            self.assertEqual(len(attempts), 2)
            # Ordered newest first
            self.assertEqual(attempts[0]["id"], second["id"])
            self.assertEqual(attempts[0]["clarity_score"], 91.5)
            self.assertEqual(attempts[0]["wpm"], 148.0)
            self.assertEqual(attempts[0]["filler_count"], 1)
            self.assertEqual(attempts[0]["transcript"], "Second clearer transcript")
            self.assertEqual(attempts[1]["id"], first["id"])

            # Delete first attempt
            self.assertTrue(database.delete_attempt(first["id"], db_path=db_path))
            self.assertFalse(database.delete_attempt(first["id"], db_path=db_path))

            remaining = database.get_attempts(db_path=db_path)
            self.assertEqual(len(remaining), 1)
            self.assertEqual(remaining[0]["id"], second["id"])

    def test_history_endpoints_list_and_delete(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "api_history.db"
            user = {"id": 1, "name": "Test", "email": "test@example.com"}

            with patch.object(database, "get_db_path", return_value=db_path):
                saved = database.save_attempt(
                    "Practice run",
                    _sample_analysis(wpm=150.0, fillers=0, score=96.0),
                    user_id=user["id"],
                )

                listed = main.list_history(current_user=user)
                self.assertEqual(len(listed["attempts"]), 1)
                self.assertEqual(listed["attempts"][0]["id"], saved["id"])

                deleted = main.remove_history_attempt(saved["id"], current_user=user)
                self.assertEqual(deleted, {"status": "deleted", "id": saved["id"]})

                empty = main.list_history(current_user=user)
                self.assertEqual(empty["attempts"], [])

                with self.assertRaises(HTTPException) as ctx:
                    main.remove_history_attempt(9999, current_user=user)
                self.assertEqual(ctx.exception.status_code, 404)

    def test_goals_crud_and_validation(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "goals.db"
            user = {"id": 1, "name": "Test", "email": "test@example.com"}
            with patch.object(database, "get_db_path", return_value=db_path):
                initial = main.read_goals(current_user=user)["goals"]
                self.assertEqual(initial["target_clarity"], 80.0)
                self.assertEqual(initial["daily_goal_attempts"], 1)

                updated = main.update_goals(
                    main.GoalsUpdateRequest(
                        target_clarity=85.0,
                        target_wpm_min=135,
                        target_wpm_max=155,
                        max_fillers=2,
                        daily_goal_attempts=3,
                    ),
                    current_user=user,
                )["goals"]
                self.assertEqual(updated["target_clarity"], 85.0)
                self.assertEqual(updated["daily_goal_attempts"], 3)

                with self.assertRaises(HTTPException) as ctx:
                    main.update_goals(
                        main.GoalsUpdateRequest(
                            target_wpm_min=160,
                            target_wpm_max=140,
                        ),
                        current_user=user,
                    )
                self.assertEqual(ctx.exception.status_code, 400)

    def test_streaks_and_badges_from_history(self):
        goals = dict(database.DEFAULT_GOALS)
        attempts = [
            {
                "created_at": "2026-12-12T09:00:00+00:00",
                "wpm": 145.0,
                "filler_count": 2,
                "clarity_score": 85.0,
            },
            {
                "created_at": "2026-12-11T18:00:00+00:00",
                "wpm": 120.0,
                "filler_count": 5,
                "clarity_score": 72.0,
            },
            {
                "created_at": "2026-12-10T10:00:00+00:00",
                "wpm": 135.0,
                "filler_count": 4,
                "clarity_score": 76.0,
            },
        ]

        stats = database.compute_progress_stats(
            attempts, goals, today_date=date(2026, 12, 12)
        )
        self.assertEqual(stats["current_streak"], 3)
        self.assertEqual(stats["longest_streak"], 3)
        self.assertEqual(stats["today_attempts"], 1)
        self.assertTrue(stats["daily_goal_met"])

        unlocked = {b["id"] for b in stats["badges"] if b["unlocked"]}
        self.assertIn("first_step", unlocked)
        self.assertIn("steady_pace", unlocked)
        self.assertIn("filler_fighter", unlocked)
        self.assertIn("crystal_clear", unlocked)
        self.assertIn("streak_3", unlocked)
        self.assertNotIn("streak_7", unlocked)
        self.assertNotIn("five_sessions", unlocked)


if __name__ == "__main__":
    unittest.main()
