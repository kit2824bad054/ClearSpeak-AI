from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

import librosa
import numpy as np
import soundfile as sf
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from analyzer import analyze_speech
from auth import (
    create_access_token,
    get_current_user,
    hash_password,
    validate_email,
    validate_password,
    verify_password,
)
from coach import (
    CoachAPIError,
    CoachConfigError,
    CoachRateLimitError,
    ask_speech_coach,
    evaluate_practice_answer,
    generate_practice_topic,
)
from database import (
    DuplicateEmailError,
    compute_progress_stats,
    create_user,
    delete_attempt,
    get_attempts,
    get_goals,
    get_user_by_email,
    init_db,
    save_attempt,
    save_goals,
)
from transcriber import transcribe_audio

MAX_RECORDING_SECONDS = 180.0  # 3-minute limit
TARGET_SAMPLE_RATE = 16000
MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB safety limit
FFMPEG_TIMEOUT_SECONDS = 30
SILENCE_PEAK_THRESHOLD = 1e-4
SILENCE_RMS_THRESHOLD = 1e-4
ALLOWED_AUDIO_EXTENSIONS = {".webm", ".wav", ".mp3", ".ogg", ".m4a", ".mp4"}

DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("FRONTEND_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
    if origin.strip()
]

@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="ClearSpeak AI API",
    description="Backend API for ClearSpeak AI speech analysis.",
    version="0.1.0",
    lifespan=lifespan,
)

# Allow local dev and configured production frontend origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/")
def read_root() -> dict[str, str]:
    return {
        "message": "ClearSpeak AI API is running. Visit /health or /docs."
    }


@app.get("/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "ClearSpeak AI Backend",
        "version": "0.1.0",
    }


class SignupRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


@app.post("/auth/signup", status_code=201)
def signup(payload: SignupRequest) -> dict[str, Any]:
    """Register a new user with bcrypt-hashed password and return a 1-day JWT."""
    cleaned_name = payload.name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Name cannot be empty.")

    cleaned_email = validate_email(payload.email)
    validate_password(payload.password)
    pw_hash = hash_password(payload.password)

    try:
        user = create_user(
            name=cleaned_name,
            email=cleaned_email,
            password_hash=pw_hash,
        )
    except DuplicateEmailError as exc:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists.",
        ) from exc

    token = create_access_token(user_id=user["id"], email=user["email"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user,
    }


@app.post("/auth/login")
def login(payload: LoginRequest) -> dict[str, Any]:
    """Verify email/password and return a 1-day JWT access token."""
    cleaned_email = validate_email(payload.email)
    user_record = get_user_by_email(cleaned_email)
    if user_record is None:
        raise HTTPException(
            status_code=401,
            detail="No account found with this email address.",
        )

    if not verify_password(payload.password, user_record["password_hash"]):
        raise HTTPException(
            status_code=401,
            detail="Incorrect password. Please check your password and try again.",
        )

    public_user = {
        "id": user_record["id"],
        "name": user_record["name"],
        "email": user_record["email"],
        "created_at": user_record["created_at"],
    }
    token = create_access_token(
        user_id=public_user["id"], email=public_user["email"]
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": public_user,
    }


@app.get("/auth/me")
def read_current_user(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return the authenticated user's profile."""
    return {"user": current_user}


def _get_ffmpeg_binary() -> str | None:
    """Return ffmpeg on PATH, or fall back to imageio-ffmpeg's bundled binary."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        return ffmpeg_bin
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _convert_to_16khz_wav(input_path: Path, output_wav_path: Path) -> None:
    """Convert browser-recorded audio (e.g., webm) to 16 kHz mono PCM WAV using ffmpeg."""
    ffmpeg_bin = _get_ffmpeg_binary()
    if not ffmpeg_bin:
        raise HTTPException(
            status_code=500,
            detail=(
                "ffmpeg is not installed or not found on PATH. "
                "Please install ffmpeg to convert recorded audio."
            ),
        )

    try:
        result = subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                str(input_path),
                "-ar",
                str(TARGET_SAMPLE_RATE),
                "-ac",
                "1",
                "-c:a",
                "pcm_s16le",
                str(output_wav_path),
            ],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=FFMPEG_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(
            status_code=504,
            detail="Audio conversion timed out. Please try a shorter recording.",
        ) from exc

    if (
        result.returncode != 0
        or not output_wav_path.exists()
        or output_wav_path.stat().st_size == 0
    ):
        raise HTTPException(
            status_code=400,
            detail="Could not decode the uploaded audio file. Please upload a valid webm recording.",
        )


def _process_uploaded_audio(
    contents: bytes, filename: str | None, user_id: int
) -> dict[str, Any]:
    """Save upload to temp dir, convert, validate, transcribe, and analyze."""
    raw_suffix = Path(filename or "recording.webm").suffix.lower()
    suffix = raw_suffix if raw_suffix in ALLOWED_AUDIO_EXTENSIONS else ".webm"

    # TemporaryDirectory guarantees both input and converted WAV are deleted afterwards
    with tempfile.TemporaryDirectory(prefix="clearspeak_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        input_path = tmp_path / f"input{suffix}"
        wav_path = tmp_path / "audio_16khz.wav"

        input_path.write_bytes(contents)
        _convert_to_16khz_wav(input_path, wav_path)

        try:
            audio_info = sf.info(str(wav_path))
            duration = float(audio_info.duration)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail="Converted audio file could not be read.",
            ) from exc

        if duration <= 0:
            raise HTTPException(
                status_code=400,
                detail="Audio recording is empty or has zero duration.",
            )

        if duration > MAX_RECORDING_SECONDS:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Recording is {duration:.1f} seconds long, which exceeds the "
                    f"3-minute ({int(MAX_RECORDING_SECONDS)} seconds) limit."
                ),
            )

        try:
            y, sr = librosa.load(str(wav_path), sr=TARGET_SAMPLE_RATE, mono=True)
            if len(y) == 0:
                raise HTTPException(
                    status_code=400,
                    detail="Audio recording contains no playable samples.",
                )

            peak = float(np.max(np.abs(y)))
            rms = float(np.sqrt(np.mean(np.square(y))))
            if peak < SILENCE_PEAK_THRESHOLD or rms < SILENCE_RMS_THRESHOLD:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "No speech detected — the recording appears to be silent. "
                        "Please check your microphone and try again."
                    ),
                )

            # Pass the already-decoded 16 kHz mono array so faster-whisper skips PyAV decoding
            transcript = transcribe_audio(np.asarray(y, dtype=np.float32))
            if not transcript.get("text", "").strip():
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "No spoken words were detected in the recording. "
                        "Please speak clearly and try again."
                    ),
                )

            analysis = analyze_speech(transcript, audio_data=(y, sr))
            if analysis["pace"]["word_count"] == 0:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "No spoken words were detected in the recording. "
                        "Please speak clearly and try again."
                    ),
                )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=500,
                detail=f"Speech analysis failed: {exc}",
            ) from exc

        saved = save_attempt(transcript["text"], analysis, user_id=user_id)

        return {
            "attempt_id": saved["id"],
            "created_at": saved["created_at"],
            "transcript": transcript,
            "analysis": analysis,
        }


@app.post("/analyze")
def analyze_audio(
    file: UploadFile = File(...),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Accept browser-recorded audio (webm), convert to 16 kHz WAV, transcribe, and analyze."""
    content_type = (file.content_type or "").lower()
    if content_type.startswith(("text/", "image/")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload a recorded webm audio file.",
        )

    # Read at most MAX_UPLOAD_BYTES + 1 bytes so oversized payloads cannot exhaust RAM
    contents = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not contents:
        raise HTTPException(
            status_code=400,
            detail="Uploaded audio file is empty. Please record some audio and try again.",
        )

    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Uploaded file is too large. Recordings must be 3 minutes or shorter.",
        )

    return _process_uploaded_audio(contents, file.filename, user_id=current_user["id"])


@app.get("/history")
def list_history(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return the signed-in user's saved attempts, goals, streaks, and badges."""
    user_id = current_user["id"]
    attempts = get_attempts(user_id=user_id)
    goals = get_goals(user_id=user_id)
    stats = compute_progress_stats(attempts, goals)
    return {"attempts": attempts, "goals": goals, "stats": stats}


class GoalsUpdateRequest(BaseModel):
    target_clarity: float = Field(80.0, ge=50.0, le=100.0)
    target_wpm_min: int = Field(130, ge=60, le=200)
    target_wpm_max: int = Field(160, ge=80, le=240)
    max_fillers: int = Field(3, ge=0, le=50)
    daily_goal_attempts: int = Field(1, ge=1, le=20)


@app.get("/goals")
def read_goals(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return the signed-in user's saved practice goals."""
    return {"goals": get_goals(user_id=current_user["id"])}


@app.put("/goals")
def update_goals(
    payload: GoalsUpdateRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Update the signed-in user's practice goals in SQLite."""
    if payload.target_wpm_min >= payload.target_wpm_max:
        raise HTTPException(
            status_code=400,
            detail="Minimum target WPM must be lower than maximum target WPM.",
        )
    updated = save_goals(
        target_clarity=payload.target_clarity,
        target_wpm_min=payload.target_wpm_min,
        target_wpm_max=payload.target_wpm_max,
        max_fillers=payload.max_fillers,
        daily_goal_attempts=payload.daily_goal_attempts,
        user_id=current_user["id"],
    )
    return {"goals": updated}


@app.delete("/history/{attempt_id}")
def remove_history_attempt(
    attempt_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Delete a saved speech analysis attempt belonging to the signed-in user."""
    deleted = delete_attempt(attempt_id, user_id=current_user["id"])
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"Attempt {attempt_id} was not found.",
        )
    return {"status": "deleted", "id": attempt_id}


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=2000)


class ChatReportContext(BaseModel):
    transcript: str = Field(default="", max_length=20000)
    pace: dict[str, Any]
    fillers: dict[str, Any]
    pauses: dict[str, Any]
    clarity: dict[str, Any]
    volume_consistency: dict[str, Any] | None = None


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=1000)
    report: ChatReportContext
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)


def _run_coach_call(fn, *args, **kwargs) -> Any:
    """Translate coach exceptions into clean HTTP status codes."""
    try:
        return fn(*args, **kwargs)
    except CoachConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except CoachRateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except CoachAPIError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/chat")
def chat_with_coach(
    payload: ChatRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Answer a user's question about their current speech report via Gemini."""
    question = payload.question.strip()
    if not question:
        raise HTTPException(
            status_code=400,
            detail="Please enter a question for the AI coach.",
        )

    reply = _run_coach_call(
        ask_speech_coach,
        question=question,
        report=payload.report.model_dump(),
        history=[msg.model_dump() for msg in payload.history],
    )
    return {"reply": reply}


PracticeMode = Literal["interview", "presentation", "self_introduction"]


class PracticeTopicRequest(BaseModel):
    mode: PracticeMode
    duration_minutes: Literal[1, 2] = 1


class PracticeEvaluateRequest(BaseModel):
    mode: PracticeMode
    topic: str = Field(..., min_length=1, max_length=1000)
    duration_minutes: Literal[1, 2] = 1
    transcript: str = Field(..., min_length=1, max_length=20000)
    pace_wpm: float = 0.0
    filler_count: int = 0
    clarity_score: float = 0.0


@app.post("/practice/topic")
def create_practice_topic(payload: PracticeTopicRequest) -> dict[str, Any]:
    """Generate a practice topic and structure hints for the selected mode."""
    return _run_coach_call(
        generate_practice_topic,
        mode=payload.mode,
        duration_minutes=payload.duration_minutes,
    )


@app.post("/practice/evaluate")
def evaluate_practice(payload: PracticeEvaluateRequest) -> dict[str, Any]:
    """Evaluate topic relevance & structure and return a non-hallucinated rewrite."""
    if not payload.transcript.strip():
        raise HTTPException(
            status_code=400,
            detail="Transcript is empty and cannot be evaluated.",
        )

    return _run_coach_call(
        evaluate_practice_answer,
        mode=payload.mode,
        topic=payload.topic,
        duration_minutes=payload.duration_minutes,
        transcript=payload.transcript,
        pace_wpm=payload.pace_wpm,
        filler_count=payload.filler_count,
        clarity_score=payload.clarity_score,
    )


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    reload_enabled = os.getenv("UVICORN_RELOAD", "true").lower() == "true"
    uvicorn.run("main:app", host=host, port=port, reload=reload_enabled)
