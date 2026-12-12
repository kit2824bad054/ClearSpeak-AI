"""Speech-to-text transcription module using faster-whisper."""

from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Any

import librosa
import numpy as np
from faster_whisper import WhisperModel

DEFAULT_MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "base")
TARGET_SAMPLE_RATE = 16000
SUPPORTED_LANGUAGES = {"en": "English", "ta": "Tamil", "hi": "Hindi"}

_model_lock = threading.Lock()
_cached_models: dict[str, WhisperModel] = {}


def get_whisper_model(model_size: str = DEFAULT_MODEL_SIZE) -> WhisperModel:
    """Thread-safe lazy loader so only one model instance is kept in memory."""
    with _model_lock:
        if model_size not in _cached_models:
            _cached_models[model_size] = WhisperModel(
                model_size, device="cpu", compute_type="int8"
            )
        return _cached_models[model_size]


def _prepare_audio_input(audio_input: str | Path | np.ndarray) -> str | np.ndarray:
    """Decode local audio files into a 16 kHz mono float32 array to avoid PyAV kwargs issues."""
    if isinstance(audio_input, np.ndarray):
        return np.asarray(audio_input, dtype=np.float32).reshape(-1)

    path = Path(audio_input)
    if path.is_file():
        samples, _ = librosa.load(str(path), sr=TARGET_SAMPLE_RATE, mono=True)
        return np.asarray(samples, dtype=np.float32).reshape(-1)

    return str(audio_input)


def transcribe_audio(
    audio_path: str | Path | np.ndarray,
    model_size: str = DEFAULT_MODEL_SIZE,
    language: str | None = None,
) -> dict[str, Any]:
    """Transcribe an audio file or 16 kHz float32 array and return text + word-level timestamps."""
    model = get_whisper_model(model_size)
    audio_payload = _prepare_audio_input(audio_path)
    transcribe_kwargs: dict[str, Any] = {"word_timestamps": True}
    if language:
        transcribe_kwargs["language"] = language
    segments_iter, info = model.transcribe(
        audio_payload,
        **transcribe_kwargs,
    )

    segments: list[dict[str, Any]] = []
    text_parts: list[str] = []

    for seg in segments_iter:
        seg_text = (seg.text or "").strip()
        if seg_text:
            text_parts.append(seg_text)

        words = [
            {
                "word": w.word,
                "start": round(float(w.start), 3),
                "end": round(float(w.end), 3),
            }
            for w in (getattr(seg, "words", None) or [])
        ]

        segments.append(
            {
                "start": round(float(seg.start), 3),
                "end": round(float(seg.end), 3),
                "text": seg_text,
                "words": words,
            }
        )

    return {
        "text": " ".join(text_parts).strip(),
        "language": getattr(info, "language", None),
        "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 2),
        "segments": segments,
    }
