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

            with patch.object(database, "get_db_path", return_value=db_path):
                saved = database.save_attempt(
                    "Practice run",
                    _sample_analysis(wpm=150.0, fillers=0, score=96.0),
                )

                listed = main.list_history()
                self.assertEqual(len(listed["attempts"]), 1)
                self.assertEqual(listed["attempts"][0]["id"], saved["id"])

                deleted = main.remove_history_attempt(saved["id"])
                self.assertEqual(deleted, {"status": "deleted", "id": saved["id"]})

                empty = main.list_history()
                self.assertEqual(empty["attempts"], [])

                with self.assertRaises(HTTPException) as ctx:
                    main.remove_history_attempt(9999)
                self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
