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
        self.assertIn("under_5_fillers", unlocked)
        self.assertIn("sweet_spot_150", unlocked)
        self.assertIn("crystal_clear", unlocked)
        self.assertIn("streak_3", unlocked)
        self.assertNotIn("streak_7", unlocked)
        self.assertNotIn("five_sessions", unlocked)

        # Verify weekly_summary computes 7-day metrics
        weekly = stats["weekly_summary"]
        self.assertEqual(weekly["attempts_count"], 3)
        self.assertEqual(weekly["active_days"], 3)
        self.assertAlmostEqual(weekly["avg_clarity"], 77.7, places=1)

    def test_weekly_summary_delta_and_sweet_spot_boundaries(self):
        goals = dict(database.DEFAULT_GOALS)
        attempts = [
            {
                "created_at": "2026-12-12T09:00:00+00:00",
                "wpm": 162.0,
                "filler_count": 5,
                "clarity_score": 82.0,
                "duration_seconds": 60.0,
            },
            {
                "created_at": "2026-12-03T09:00:00+00:00",
                "wpm": 120.0,
                "filler_count": 6,
                "clarity_score": 70.0,
                "duration_seconds": 60.0,
            },
        ]
        stats = database.compute_progress_stats(
            attempts, goals, today_date=date(2026, 12, 12)
        )
        unlocked = {b["id"] for b in stats["badges"] if b["unlocked"]}
        self.assertIn("first_step", unlocked)
        self.assertNotIn("under_5_fillers", unlocked)
        self.assertNotIn("sweet_spot_150", unlocked)

        weekly = stats["weekly_summary"]
        self.assertEqual(weekly["attempts_count"], 1)
        self.assertEqual(weekly["active_days"], 1)
        self.assertEqual(weekly["clarity_delta"], 12.0)

    def test_drills_endpoint_chooses_weakest_area_from_last_5_attempts(self):
        import drills

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "drills.db"
            user = {"id": 1, "name": "Test", "email": "test@example.com"}

            with patch.object(database, "get_db_path", return_value=db_path):
                # Older 6th attempt had terrible pace, should be ignored since only last 5 count
                old_pace_bad = _sample_analysis(wpm=70.0, fillers=0, score=65.0)
                old_pace_bad["clarity"]["breakdown"]["pace_points"] = 0.0
                database.save_attempt("Older attempt", old_pace_bad, user_id=1)

                # Last 5 attempts have great pace/pauses/volume, but terrible fillers
                for idx in range(5):
                    filler_bad = _sample_analysis(wpm=148.0, fillers=9, score=68.0)
                    filler_bad["clarity"]["breakdown"]["filler_points"] = 3.0
                    database.save_attempt(f"Recent {idx}", filler_bad, user_id=1)

                payload = main.get_drills(current_user=user)
                self.assertEqual(payload["weakest_area_drill"]["weakest_area"], "fillers")
                self.assertEqual(payload["weakest_area_drill"]["analyzed_count"], 5)
                self.assertGreaterEqual(len(payload["tongue_twisters"]), 3)
                self.assertGreaterEqual(len(payload["breathing_warmups"]), 2)

                starter = drills.recommend_weakest_area_drill([])
                self.assertEqual(starter["weakest_area"], "starter")

    def test_improvement_xp_rewards_beginners_and_triggers_level_up(self):
        # Beginner improving 45->58 clarity & 12->7 fillers earns more XP than flat 85->85
        beginner_prev = [{"clarity_score": 45.0, "wpm": 100.0, "filler_count": 12}]
        beginner_curr = _sample_analysis(wpm=120.0, fillers=7, score=58.0)
        beginner_xp = database.calculate_session_xp(beginner_curr, beginner_prev)

        flat_prev = [{"clarity_score": 85.0, "wpm": 145.0, "filler_count": 2}]
        flat_curr = _sample_analysis(wpm=145.0, fillers=2, score=85.0)
        flat_xp = database.calculate_session_xp(flat_curr, flat_prev)

        self.assertGreater(beginner_xp["xp_earned"], flat_xp["xp_earned"])

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "xp.db"
            with patch.object(database, "get_db_path", return_value=db_path):
                user = database.create_user("Ari", "ari@example.com", "hashedpw")
                # Session 1: 30 base + 20 welcome + 25+40+40 daily challenges = 155 XP -> Level 2!
                att1 = database.save_attempt(
                    "First attempt",
                    _sample_analysis(wpm=145.0, fillers=2, score=75.0),
                    user_id=user["id"],
                )
                res1 = database.award_session_xp(
                    user_id=user["id"],
                    analysis=_sample_analysis(wpm=145.0, fillers=2, score=75.0),
                    previous_attempts=[],
                    current_attempt=att1,
                )
                self.assertTrue(res1["leveled_up"])
                self.assertEqual(res1["previous_level"], 1)
                self.assertEqual(res1["new_level"], 2)
                self.assertGreaterEqual(len(res1["newly_completed_challenges"]), 1)

                # Session 2 on same day: daily challenges already claimed, does not re-award same challenge keys
                att2 = database.save_attempt(
                    "Second attempt",
                    _sample_analysis(wpm=148.0, fillers=1, score=82.0),
                    user_id=user["id"],
                )
                res2 = database.award_session_xp(
                    user_id=user["id"],
                    analysis=_sample_analysis(wpm=148.0, fillers=1, score=82.0),
                    previous_attempts=[att1],
                    current_attempt=att2,
                )
                self.assertEqual(res2["newly_completed_challenges"], [])
                self.assertGreater(res2["xp_earned"], 30)  # Includes improvement bonus

    def test_weekly_leaderboard_is_opt_in_and_exposes_display_names_only(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "lb.db"
            with patch.object(database, "get_db_path", return_value=db_path):
                u1 = database.create_user("Maya", "maya@secret.com", "pw1")
                u2 = database.create_user("Liam", "liam@secret.com", "pw2")

                for u in (u1, u2):
                    att = database.save_attempt(
                        "Hello",
                        _sample_analysis(wpm=145.0, fillers=1, score=85.0),
                        user_id=u["id"],
                    )
                    database.award_session_xp(
                        user_id=u["id"],
                        analysis=_sample_analysis(wpm=145.0, fillers=1, score=85.0),
                        previous_attempts=[],
                        current_attempt=att,
                    )

                # Default opt-in is False -> leaderboard is empty
                self.assertEqual(main.read_gamification(current_user=u1)["weekly_leaderboard"], [])

                # Maya opts in; Liam remains opted out
                toggled = main.update_leaderboard_opt_in(
                    main.LeaderboardOptInRequest(opt_in=True),
                    current_user=u1,
                )
                self.assertTrue(toggled["leaderboard_opt_in"])
                lb = toggled["weekly_leaderboard"]
                self.assertEqual(len(lb), 1)
                self.assertEqual(lb[0]["name"], "Maya")
                self.assertEqual(lb[0]["rank"], 1)
                self.assertGreater(lb[0]["weekly_xp"], 0)
                self.assertNotIn("email", lb[0])
                self.assertNotIn("password_hash", lb[0])

                # Streak flame tier check
                self.assertEqual(database.compute_streak_flame(7, 7)["tier"], "inferno")
                self.assertEqual(database.compute_streak_flame(0, 3)["tier"], "cold")


if __name__ == "__main__":
    unittest.main()
