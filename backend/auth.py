"""Authentication helpers (bcrypt password hashing + 1-day JWT tokens)."""

from __future__ import annotations

import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from database import get_user_by_id

ENV_PATH = Path(__file__).resolve().parent / ".env"
JWT_ALGORITHM = "HS256"
JWT_EXPIRY_DAYS = 1
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_BYTES = 72  # bcrypt hard limit
EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

_bearer_scheme = HTTPBearer(auto_error=False)


def _get_jwt_secret() -> str:
    """Load JWT_SECRET_KEY from backend/.env or environment."""
    load_dotenv(dotenv_path=ENV_PATH, override=False)
    secret = (os.getenv("JWT_SECRET_KEY") or "").strip()
    if not secret or secret == "replace_with_a_long_random_secret_key":
        raise HTTPException(
            status_code=500,
            detail="JWT_SECRET_KEY is not configured in backend/.env.",
        )
    return secret


def validate_email(email: str) -> str:
    """Normalize and validate an email address."""
    cleaned = email.strip().lower()
    if not EMAIL_REGEX.fullmatch(cleaned):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address.",
        )
    return cleaned


def validate_password(password: str) -> str:
    """Enforce minimum password length and bcrypt's 72-byte ceiling."""
    if len(password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Password must be at least {MIN_PASSWORD_LENGTH} characters long.",
        )
    if len(password.encode("utf-8")) > MAX_PASSWORD_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Password cannot exceed 72 bytes.",
        )
    return password


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    hashed = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())
    return hashed.decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(
            password.encode("utf-8"), password_hash.encode("utf-8")
        )
    except ValueError:
        return False


def create_access_token(user_id: int, email: str) -> str:
    """Create a signed JWT access token valid for 1 day."""
    secret = _get_jwt_secret()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "email": email,
        "iat": now,
        "exp": now + timedelta(days=JWT_EXPIRY_DAYS),
    }
    return jwt.encode(payload, secret, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    """Verify and decode a JWT access token."""
    secret = _get_jwt_secret()
    try:
        return jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=401,
            detail="Session expired. Please log in again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication token.",
        ) from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> dict[str, Any]:
    """FastAPI dependency returning the authenticated user from Bearer JWT."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please log in.",
        )

    payload = decode_access_token(credentials.credentials)
    raw_sub = payload.get("sub")
    try:
        user_id = int(raw_sub)
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication token.",
        ) from exc

    user = get_user_by_id(user_id)
    if user is None:
        raise HTTPException(
            status_code=401,
            detail="User account not found.",
        )
    return user
