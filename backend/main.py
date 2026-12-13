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
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from analyzer import analyze_speech, compare_attempts, compare_script
from drills import build_drills_payload
from grammar import GrammarServiceError, check_transcript_grammar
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
    generate_debate_argument,
    generate_practice_topic,
    score_debate_rebuttal,
    suggest_word_and_sentence_upgrades,
)
from database import (
    DuplicateEmailError,
    award_grammar_practice_xp,
    award_session_xp,
    compute_progress_stats,
    create_user,
    delete_attempt,
    delete_grammar_mistake,
    get_attempt_by_id,
    get_attempts,
    get_goals,
    get_grammar_notebook,
    get_user_by_email,
    get_user_gamification,
    get_weekly_leaderboard,
    init_db,
    save_attempt,
    save_goals,
    save_user_grammar_results,
    set_leaderboard_opt_in,
)
from transcriber import SUPPORTED_LANGUAGES, transcribe_audio

MAX_RECORDING_SECONDS = 180.0  # 3-minute limit
TARGET_SAMPLE_RATE = 16000
MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB safety limit (supports video uploads)
FFMPEG_TIMEOUT_SECONDS = 30
SILENCE_PEAK_THRESHOLD = 1e-4
SILENCE_RMS_THRESHOLD = 1e-4
ALLOWED_AUDIO_EXTENSIONS = {
    ".webm",
    ".wav",
    ".mp3",
    ".ogg",
    ".m4a",
    ".mp4",
    ".mov",
    ".mkv",
    ".avi",
}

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
                "-vn",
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
        stderr_lower = (result.stderr or "").lower()
        if (
            "does not contain any stream" in stderr_lower
            or "output file #0 does not contain" in stderr_lower
        ):
            raise HTTPException(
                status_code=400,
                detail="The uploaded video or file has no audio track to analyze.",
            )
        raise HTTPException(
            status_code=400,
            detail="Could not decode the uploaded audio or video file. Please upload a valid webm, wav, mp3, m4a, ogg, mp4, mov, mkv, or avi file.",
        )


def _process_uploaded_audio(
    contents: bytes,
    filename: str | None,
    user_id: int,
    language: str = "en",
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
            transcript = transcribe_audio(
                np.asarray(y, dtype=np.float32), language=language
            )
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

        goals = get_goals(user_id=user_id)
        prev_attempts = get_attempts(user_id=user_id)
        prev_stats = compute_progress_stats(prev_attempts, goals)
        prev_unlocked = {
            b["id"] for b in prev_stats["badges"] if b.get("unlocked")
        }

        saved = save_attempt(transcript["text"], analysis, user_id=user_id)
        updated_stats = compute_progress_stats([saved, *prev_attempts], goals)
        newly_unlocked_badges = [
            b
            for b in updated_stats["badges"]
            if b.get("unlocked") and b["id"] not in prev_unlocked
        ]
        xp_reward = award_session_xp(
            user_id=user_id,
            analysis=analysis,
            previous_attempts=prev_attempts,
            current_attempt=saved,
        )

        return {
            "attempt_id": saved["id"],
            "created_at": saved["created_at"],
            "language": language,
            "transcript": transcript,
            "analysis": analysis,
            "newly_unlocked_badges": newly_unlocked_badges,
            "xp_earned": xp_reward["xp_earned"],
            "xp_reasons": xp_reward["xp_reasons"],
            "xp_info": xp_reward["xp_info"],
            "leveled_up": xp_reward["leveled_up"],
            "previous_level": xp_reward["previous_level"],
            "new_level": xp_reward["new_level"],
            "newly_completed_challenges": xp_reward["newly_completed_challenges"],
        }


@app.post("/analyze")
def analyze_audio(
    file: UploadFile = File(...),
    language: str = Form("en"),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Accept browser-recorded audio or uploaded audio/video, convert to 16 kHz WAV, transcribe, and analyze."""
    raw_lang = language if isinstance(language, str) else "en"
    selected_language = raw_lang.strip().lower() or "en"
    if selected_language not in SUPPORTED_LANGUAGES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported language. Choose English ('en'), Tamil ('ta'), or Hindi ('hi').",
        )

    content_type = (file.content_type or "").lower()
    if content_type.startswith(("text/", "image/")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload an audio or video file.",
        )

    # Read at most MAX_UPLOAD_BYTES + 1 bytes so oversized payloads cannot exhaust RAM
    contents = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not contents:
        raise HTTPException(
            status_code=400,
            detail="Uploaded file is empty. Please record speech or upload a valid audio/video file.",
        )

    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Uploaded file is too large (max 100 MB). Recordings must be 3 minutes or shorter.",
        )

    return _process_uploaded_audio(
        contents,
        file.filename,
        user_id=current_user["id"],
        language=selected_language,
    )


class ScriptDiffRequest(BaseModel):
    script: str = Field(..., min_length=1, max_length=20000)
    transcript: str = Field(..., min_length=1, max_length=20000)


@app.post("/analyze/script-diff")
def analyze_script_diff(
    payload: ScriptDiffRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Compare a pasted script against spoken transcript for missed/added/changed words."""
    if not payload.script.strip():
        raise HTTPException(
            status_code=400, detail="Please paste a reference script first."
        )
    if not payload.transcript.strip():
        raise HTTPException(
            status_code=400, detail="Spoken transcript is empty."
        )
    return compare_script(payload.script, payload.transcript)


@app.get("/history/compare")
def compare_history_attempts(
    baseline_id: int,
    current_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Compare two saved attempts side by side with improvement percentages."""
    user_id = current_user["id"]
    baseline = get_attempt_by_id(baseline_id, user_id=user_id)
    current = get_attempt_by_id(current_id, user_id=user_id)
    if baseline is None or current is None:
        raise HTTPException(
            status_code=404,
            detail="One or both selected attempts were not found.",
        )
    return compare_attempts(baseline, current)


@app.get("/drills")
def get_drills(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return tongue twisters, breathing warm-ups, and weakest-area daily exercise."""
    attempts = get_attempts(user_id=current_user["id"])
    return build_drills_payload(attempts)


class LeaderboardOptInRequest(BaseModel):
    opt_in: bool


@app.get("/gamification")
def read_gamification(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return XP, level, daily challenges, streak flame, badges, and opt-in weekly leaderboard."""
    return get_user_gamification(user_id=current_user["id"])


@app.put("/gamification/leaderboard-opt-in")
def update_leaderboard_opt_in(
    payload: LeaderboardOptInRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Opt in or out of appearing (display name only) on the weekly XP leaderboard."""
    opted_in = set_leaderboard_opt_in(
        user_id=current_user["id"], opt_in=payload.opt_in
    )
    leaderboard = get_weekly_leaderboard(current_user_id=current_user["id"])
    return {
        "leaderboard_opt_in": opted_in,
        "weekly_leaderboard": leaderboard,
    }


@app.get("/history")
def list_history(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return the signed-in user's saved attempts, goals, streaks, badges, and gamification."""
    user_id = current_user["id"]
    attempts = get_attempts(user_id=user_id)
    goals = get_goals(user_id=user_id)
    stats = compute_progress_stats(attempts, goals)
    gamification = get_user_gamification(user_id=user_id)
    return {
        "attempts": attempts,
        "goals": goals,
        "stats": stats,
        "gamification": gamification,
    }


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
    pitch_expressiveness: dict[str, Any] | None = None


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=1000)
    report: ChatReportContext
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)


def _run_coach_call(fn, *args, **kwargs) -> Any:
    """Translate coach and grammar AI exceptions into clean HTTP status codes."""
    try:
        return fn(*args, **kwargs)
    except CoachConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except CoachRateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except (CoachAPIError, GrammarServiceError) as exc:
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


class CoachSuggestionsRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=20000)
    fillers: dict[str, Any] | None = None
    clarity_score: float = 0.0
    pace_wpm: float = 0.0


@app.post("/chat/suggestions")
def suggest_coach_upgrades(
    payload: CoachSuggestionsRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Suggest stronger word replacements and rewrite one weak sentence without inventing facts."""
    transcript = payload.transcript.strip()
    if not transcript:
        raise HTTPException(
            status_code=400,
            detail="Transcript is empty and cannot be analyzed for word upgrades.",
        )

    return _run_coach_call(
        suggest_word_and_sentence_upgrades,
        transcript=transcript,
        fillers=payload.fillers,
        clarity_score=payload.clarity_score,
        pace_wpm=payload.pace_wpm,
    )


class GrammarCheckRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=20000)
    attempt_id: int | None = None


class GrammarPracticeCompleteRequest(BaseModel):
    mistake_id: int | None = None
    target_sentence: str = Field(..., min_length=1, max_length=2000)
    spoken_text: str = Field(..., min_length=1, max_length=2000)
    accuracy: float = Field(..., ge=0.0, le=100.0)


@app.post("/grammar")
def check_grammar(
    payload: GrammarCheckRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Check spoken transcript grammar and save the user's mistakes in SQLite."""
    transcript = payload.transcript.strip()
    if not transcript:
        raise HTTPException(
            status_code=400,
            detail="Transcript is empty and cannot be checked for grammar.",
        )

    result = _run_coach_call(check_transcript_grammar, transcript=transcript)
    save_user_grammar_results(
        user_id=current_user["id"],
        grammar_result=result,
        attempt_id=payload.attempt_id,
    )
    return result


@app.get("/grammar/notebook")
def read_grammar_notebook(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Return the signed-in user's Mistake Notebook grouped by category + weekly improvement."""
    return get_grammar_notebook(user_id=current_user["id"])


@app.post("/grammar/practice/complete")
def complete_grammar_practice(
    payload: GrammarPracticeCompleteRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Verify aloud practice completion for a corrected sentence and award XP."""
    if not payload.spoken_text.strip():
        raise HTTPException(
            status_code=400,
            detail="No spoken words were detected. Please say the sentence aloud.",
        )
    if payload.accuracy < 70.0:
        raise HTTPException(
            status_code=400,
            detail="Try speaking the full corrected sentence clearly (at least 70% match) to earn XP.",
        )

    return award_grammar_practice_xp(
        user_id=current_user["id"],
        mistake_id=payload.mistake_id,
        accuracy=payload.accuracy,
    )


@app.delete("/grammar/mistakes/{mistake_id}")
def remove_grammar_mistake(
    mistake_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Delete a saved mistake from the user's Mistake Notebook."""
    deleted = delete_grammar_mistake(mistake_id, user_id=current_user["id"])
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"Grammar mistake {mistake_id} was not found.",
        )
    return {"status": "deleted", "id": mistake_id}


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


class DebateTopicRequest(BaseModel):
    topic: str | None = Field(default=None, max_length=500)


class DebateEvaluateRequest(BaseModel):
    topic: str = Field(..., min_length=1, max_length=500)
    ai_argument: str = Field(..., min_length=1, max_length=2000)
    transcript: str = Field(..., min_length=1, max_length=10000)


@app.post("/games/debate/topic")
def create_debate_topic(
    payload: DebateTopicRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Generate a simple debate topic and a <80-word opening AI argument."""
    return _run_coach_call(generate_debate_argument, topic=payload.topic)


@app.post("/games/debate/evaluate")
def evaluate_debate_rebuttal(
    payload: DebateEvaluateRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Score the user's 30-second spoken debate rebuttal via Gemini (<80 words)."""
    if not payload.transcript.strip():
        raise HTTPException(
            status_code=400,
            detail="No spoken words were captured in your debate rebuttal.",
        )

    return _run_coach_call(
        score_debate_rebuttal,
        topic=payload.topic,
        ai_argument=payload.ai_argument,
        user_transcript=payload.transcript,
    )


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    reload_enabled = os.getenv("UVICORN_RELOAD", "true").lower() == "true"
    uvicorn.run("main:app", host=host, port=port, reload=reload_enabled)
