import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import jwt
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

import auth
import database
import main


def _sample_analysis(score: float = 88.0) -> dict:
    return {
        "pace": {
            "word_count": 20,
            "duration_seconds": 8.0,
            "wpm": 150.0,
            "target_min": 130,
            "target_max": 160,
            "status": "optimal",
        },
        "fillers": {
            "total_count": 1,
            "definite_count": 1,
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
            "status": "consistent",
        },
        "clarity": {
            "score": score,
            "max_score": 100,
            "rating": "Excellent",
            "breakdown": {
                "pace_points": 30.0,
                "filler_points": 25.0,
                "pause_points": 20.0,
                "volume_points": 13.0,
            },
        },
    }


class TestAuthentication(unittest.TestCase):
    def setUp(self):
        self.test_secret = "a" * 64

    def test_signup_hashes_password_with_bcrypt_and_returns_1_day_jwt(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "auth.db"
            with patch.object(database, "get_db_path", return_value=db_path), patch.object(
                auth, "load_dotenv"
            ), patch.dict(os.environ, {"JWT_SECRET_KEY": self.test_secret}, clear=False):
                res = main.signup(
                    main.SignupRequest(
                        name="Dharani",
                        email="Dharani@Example.com",
                        password="StrongPassword123",
                    )
                )

                self.assertEqual(res["token_type"], "bearer")
                self.assertEqual(res["user"]["email"], "dharani@example.com")
                self.assertNotIn("password_hash", res["user"])

                # Stored password hash must be bcrypt, never plaintext
                stored = database.get_user_by_email("dharani@example.com", db_path=db_path)
                self.assertIsNotNone(stored)
                self.assertNotEqual(stored["password_hash"], "StrongPassword123")
                self.assertTrue(stored["password_hash"].startswith("$2"))

                # JWT expires in ~1 day (86400s)
                decoded = jwt.decode(
                    res["access_token"], self.test_secret, algorithms=["HS256"]
                )
                self.assertEqual(decoded["sub"], str(res["user"]["id"]))
                self.assertEqual(decoded["exp"] - decoded["iat"], 86400)

    def test_signup_rejects_duplicate_email_invalid_email_and_short_password(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "auth_validation.db"
            with patch.object(database, "get_db_path", return_value=db_path), patch.object(
                auth, "load_dotenv"
            ), patch.dict(os.environ, {"JWT_SECRET_KEY": self.test_secret}, clear=False):
                # Invalid email
                with self.assertRaises(HTTPException) as bad_email:
                    main.signup(
                        main.SignupRequest(
                            name="Test", email="not-an-email", password="Password123"
                        )
                    )
                self.assertEqual(bad_email.exception.status_code, 400)

                # Short password (< 8 chars)
                with self.assertRaises(HTTPException) as short_pw:
                    main.signup(
                        main.SignupRequest(
                            name="Test", email="user@example.com", password="short"
                        )
                    )
                self.assertEqual(short_pw.exception.status_code, 400)
                self.assertIn("8 characters", short_pw.exception.detail)

                # Valid signup then duplicate email
                main.signup(
                    main.SignupRequest(
                        name="Test", email="user@example.com", password="Password123"
                    )
                )
                with self.assertRaises(HTTPException) as dup:
                    main.signup(
                        main.SignupRequest(
                            name="Test 2", email="USER@example.com", password="Password456"
                        )
                    )
                self.assertEqual(dup.exception.status_code, 409)
                self.assertIn("already exists", dup.exception.detail.lower())

    def test_login_verifies_password_and_returns_clear_errors(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "auth_login.db"
            with patch.object(database, "get_db_path", return_value=db_path), patch.object(
                auth, "load_dotenv"
            ), patch.dict(os.environ, {"JWT_SECRET_KEY": self.test_secret}, clear=False):
                main.signup(
                    main.SignupRequest(
                        name="Alice", email="alice@example.com", password="MySecretPassword"
                    )
                )

                # Wrong password
                with self.assertRaises(HTTPException) as wrong_pw:
                    main.login(
                        main.LoginRequest(
                            email="alice@example.com", password="WrongPassword"
                        )
                    )
                self.assertEqual(wrong_pw.exception.status_code, 401)
                self.assertIn("incorrect password", wrong_pw.exception.detail.lower())

                # Unknown email
                with self.assertRaises(HTTPException) as no_user:
                    main.login(
                        main.LoginRequest(
                            email="nobody@example.com", password="MySecretPassword"
                        )
                    )
                self.assertEqual(no_user.exception.status_code, 401)
                self.assertIn("no account", no_user.exception.detail.lower())

                # Valid login + /auth/me
                login_res = main.login(
                    main.LoginRequest(
                        email="alice@example.com", password="MySecretPassword"
                    )
                )
                creds = HTTPAuthorizationCredentials(
                    scheme="Bearer", credentials=login_res["access_token"]
                )
                current = auth.get_current_user(creds)
                me = main.read_current_user(current_user=current)
                self.assertEqual(me["user"]["email"], "alice@example.com")
                self.assertEqual(me["user"]["name"], "Alice")

    def test_protected_dependencies_reject_missing_invalid_and_expired_tokens(self):
        # Missing token
        with self.assertRaises(HTTPException) as missing:
            auth.get_current_user(None)
        self.assertEqual(missing.exception.status_code, 401)

        with patch.object(auth, "load_dotenv"), patch.dict(
            os.environ, {"JWT_SECRET_KEY": self.test_secret}, clear=False
        ):
            # Invalid token
            with self.assertRaises(HTTPException) as bad_tok:
                auth.get_current_user(
                    HTTPAuthorizationCredentials(scheme="Bearer", credentials="not.a.jwt")
                )
            self.assertEqual(bad_tok.exception.status_code, 401)

            # Expired token
            expired_payload = {
                "sub": "1",
                "email": "a@b.com",
                "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
            }
            expired_jwt = jwt.encode(
                expired_payload, self.test_secret, algorithm="HS256"
            )
            with self.assertRaises(HTTPException) as exp_tok:
                auth.get_current_user(
                    HTTPAuthorizationCredentials(scheme="Bearer", credentials=expired_jwt)
                )
            self.assertEqual(exp_tok.exception.status_code, 401)
            self.assertIn("expired", exp_tok.exception.detail.lower())

        # Verify FastAPI routes /analyze, /history, /chat all require get_current_user
        protected_paths = {"/analyze", "/history", "/history/{attempt_id}", "/chat"}
        for route in main.app.routes:
            path = getattr(route, "path", None)
            if path in protected_paths:
                dep_calls = [d.call for d in route.dependant.dependencies]
                self.assertIn(
                    auth.get_current_user,
                    dep_calls,
                    f"Route {path} must require get_current_user",
                )

    def test_user_data_isolation_between_two_users(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "isolation.db"
            with patch.object(database, "get_db_path", return_value=db_path), patch.object(
                auth, "load_dotenv"
            ), patch.dict(os.environ, {"JWT_SECRET_KEY": self.test_secret}, clear=False):
                u1 = main.signup(
                    main.SignupRequest(
                        name="User One", email="one@example.com", password="Password111"
                    )
                )["user"]
                u2 = main.signup(
                    main.SignupRequest(
                        name="User Two", email="two@example.com", password="Password222"
                    )
                )["user"]

                saved_u1 = database.save_attempt(
                    "User one secret speech", _sample_analysis(90.0), user_id=u1["id"]
                )
                database.save_attempt(
                    "User two speech", _sample_analysis(75.0), user_id=u2["id"]
                )

                u1_history = main.list_history(current_user=u1)
                u2_history = main.list_history(current_user=u2)

                self.assertEqual(len(u1_history["attempts"]), 1)
                self.assertEqual(
                    u1_history["attempts"][0]["transcript"], "User one secret speech"
                )
                self.assertEqual(len(u2_history["attempts"]), 1)
                self.assertEqual(
                    u2_history["attempts"][0]["transcript"], "User two speech"
                )

                # User 2 cannot delete User 1's attempt
                with self.assertRaises(HTTPException) as ctx:
                    main.remove_history_attempt(saved_u1["id"], current_user=u2)
                self.assertEqual(ctx.exception.status_code, 404)
                self.assertEqual(len(main.list_history(current_user=u1)["attempts"]), 1)

    def test_legacy_attempts_table_migrates_to_include_user_id(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "legacy.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                """
                CREATE TABLE attempts (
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
            conn.close()

            database.init_db(db_path=db_path)

            conn = sqlite3.connect(str(db_path))
            cols = {row[1] for row in conn.execute("PRAGMA table_info(attempts)").fetchall()}
            conn.close()
            self.assertIn("user_id", cols)


if __name__ == "__main__":
    unittest.main()
