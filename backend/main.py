from __future__ import annotations

import shutil
import subprocess
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import librosa
import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from analyzer import analyze_speech
from database import delete_attempt, get_attempts, init_db, save_attempt
from transcriber import transcribe_audio

MAX_RECORDING_SECONDS = 180.0  # 3-minute limit
TARGET_SAMPLE_RATE = 16000
MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB safety limit
SILENCE_PEAK_THRESHOLD = 1e-4
SILENCE_RMS_THRESHOLD = 1e-4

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

# Allow the Vite React dev server to make requests to this backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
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


def _convert_to_16khz_wav(input_path: Path, output_wav_path: Path) -> None:
    """Convert browser-recorded audio (e.g., webm) to 16 kHz mono PCM WAV using ffmpeg."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise HTTPException(
            status_code=500,
            detail=(
                "ffmpeg is not installed or not found on PATH. "
                "Please install ffmpeg to convert recorded audio."
            ),
        )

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
        capture_output=True,
        text=True,
        check=False,
    )

    if (
        result.returncode != 0
        or not output_wav_path.exists()
        or output_wav_path.stat().st_size == 0
    ):
        raise HTTPException(
            status_code=400,
            detail="Could not decode the uploaded audio file. Please upload a valid webm recording.",
        )


def _process_uploaded_audio(contents: bytes, filename: str | None) -> dict[str, Any]:
    """Save upload to temp dir, convert, validate, transcribe, and analyze."""
    suffix = Path(filename or "recording.webm").suffix.lower() or ".webm"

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

        transcript = transcribe_audio(wav_path)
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

        saved = save_attempt(transcript["text"], analysis)

        return {
            "attempt_id": saved["id"],
            "created_at": saved["created_at"],
            "transcript": transcript,
            "analysis": analysis,
        }


@app.post("/analyze")
def analyze_audio(file: UploadFile = File(...)) -> dict[str, Any]:
    """Accept browser-recorded audio (webm), convert to 16 kHz WAV, transcribe, and analyze."""
    content_type = (file.content_type or "").lower()
    if content_type.startswith(("text/", "image/")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload a recorded webm audio file.",
        )

    contents = file.file.read()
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

    return _process_uploaded_audio(contents, file.filename)


@app.get("/history")
def list_history() -> dict[str, Any]:
    """Return all saved speech analysis attempts (newest first)."""
    return {"attempts": get_attempts()}


@app.delete("/history/{attempt_id}")
def remove_history_attempt(attempt_id: int) -> dict[str, Any]:
    """Delete a saved speech analysis attempt by ID."""
    deleted = delete_attempt(attempt_id)
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"Attempt {attempt_id} was not found.",
        )
    return {"status": "deleted", "id": attempt_id}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
