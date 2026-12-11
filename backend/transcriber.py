"""Speech-to-text transcription module using faster-whisper."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from faster_whisper import WhisperModel

DEFAULT_MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "base")


@lru_cache(maxsize=2)
def get_whisper_model(model_size: str = DEFAULT_MODEL_SIZE) -> WhisperModel:
    """Load and cache the faster-whisper model on CPU."""
    return WhisperModel(model_size, device="cpu", compute_type="int8")


def transcribe_audio(
    audio_path: str | Path,
    model_size: str = DEFAULT_MODEL_SIZE,
) -> dict[str, Any]:
    """Transcribe an audio file and return text + word-level timestamps."""
    model = get_whisper_model(model_size)
    segments_iter, info = model.transcribe(
        str(audio_path),
        word_timestamps=True,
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
