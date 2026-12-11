"""Speech analysis module for ClearSpeak AI.

Analyzes faster-whisper style transcript output (word/segment timestamps)
and optional audio data (via librosa) to compute:
1. Words per minute (WPM), targeting 130-160 WPM
2. Filler word counts and timestamps (marking "like" and "actually" as possible)
3. Pauses longer than 1 second
4. Volume consistency using librosa
5. Overall clarity score out of 100
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import librosa
import numpy as np

TARGET_WPM_MIN = 130
TARGET_WPM_MAX = 160
PAUSE_THRESHOLD_SECONDS = 1.0

# Definite single-word fillers (normalized lowercase)
DEFINITE_SINGLE_FILLERS = {"basically"}
# Possible fillers: these words are valid in normal grammar, so mark them as possible
POSSIBLE_SINGLE_FILLERS = {"like", "actually"}
# Multi-word filler phrases (sequence of normalized words)
MULTI_WORD_FILLERS = {("you", "know"): "you know"}


def _get_attr_or_key(item: Any, key: str, default: Any = None) -> Any:
    """Read a field from either a dict or a faster-whisper object."""
    if isinstance(item, dict):
        return item.get(key, default)
    return getattr(item, key, default)


def _clean_token(text: str) -> str:
    """Lowercase and strip surrounding punctuation from a word token."""
    cleaned = text.strip().lower()
    # Keep internal apostrophes (e.g. "don't"), strip surrounding punctuation
    cleaned = re.sub(r"^[^\w']+|[^\w']+$", "", cleaned)
    return cleaned


def _extract_words_and_segments(
    transcript: dict[str, Any] | list[Any],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], float | None]:
    """Normalize transcript input into word tokens, segments, and optional duration.

    Supports:
    - A dict with "segments" (each having "words" and/or "start"/"end"/"text")
      and optional "duration" or top-level "words".
    - A flat list of word dicts/objects or segment dicts/objects.
    """
    explicit_duration: float | None = None
    raw_segments: list[Any] = []
    raw_words: list[Any] = []

    if isinstance(transcript, dict):
        raw_duration = transcript.get("duration")
        if raw_duration is not None:
            explicit_duration = float(raw_duration)
        raw_segments = transcript.get("segments") or []
        raw_words = transcript.get("words") or []
    elif isinstance(transcript, list):
        # Distinguish a list of segments from a flat list of words
        if transcript and _get_attr_or_key(transcript[0], "word") is not None:
            raw_words = transcript
        else:
            raw_segments = transcript
    else:
        raw_duration = _get_attr_or_key(transcript, "duration")
        if raw_duration is not None:
            explicit_duration = float(raw_duration)
        raw_segments = _get_attr_or_key(transcript, "segments") or []
        raw_words = _get_attr_or_key(transcript, "words") or []

    normalized_segments: list[dict[str, Any]] = []
    normalized_words: list[dict[str, Any]] = []

    for seg in raw_segments:
        seg_start = float(_get_attr_or_key(seg, "start", 0.0) or 0.0)
        seg_end = float(_get_attr_or_key(seg, "end", seg_start) or seg_start)
        seg_text = str(_get_attr_or_key(seg, "text", "") or "")
        seg_words = _get_attr_or_key(seg, "words") or []

        normalized_segments.append(
            {"start": seg_start, "end": seg_end, "text": seg_text}
        )

        for w in seg_words:
            raw_text = str(_get_attr_or_key(w, "word", "") or "")
            clean = _clean_token(raw_text)
            if not clean:
                continue
            w_start = float(_get_attr_or_key(w, "start", seg_start) or 0.0)
            w_end = float(_get_attr_or_key(w, "end", w_start) or w_start)
            normalized_words.append(
                {
                    "word": raw_text.strip(),
                    "clean_word": clean,
                    "start": w_start,
                    "end": max(w_start, w_end),
                }
            )

    # Also support top-level word list when segments didn't already supply words
    if not normalized_words and raw_words:
        for w in raw_words:
            raw_text = str(_get_attr_or_key(w, "word", "") or "")
            clean = _clean_token(raw_text)
            if not clean:
                continue
            w_start = float(_get_attr_or_key(w, "start", 0.0) or 0.0)
            w_end = float(_get_attr_or_key(w, "end", w_start) or w_start)
            normalized_words.append(
                {
                    "word": raw_text.strip(),
                    "clean_word": clean,
                    "start": w_start,
                    "end": max(w_start, w_end),
                }
            )

    # Sort chronologically so cross-segment checks stay accurate
    normalized_words.sort(key=lambda item: (item["start"], item["end"]))
    normalized_segments.sort(key=lambda item: (item["start"], item["end"]))

    return normalized_words, normalized_segments, explicit_duration


def _resolve_duration_seconds(
    words: list[dict[str, Any]],
    segments: list[dict[str, Any]],
    explicit_duration: float | None,
    audio_duration: float | None,
) -> float:
    """Determine speech duration in seconds from explicit/audio/transcript bounds."""
    if explicit_duration is not None and explicit_duration > 0:
        return float(explicit_duration)
    if audio_duration is not None and audio_duration > 0:
        return float(audio_duration)
    if words:
        span = words[-1]["end"] - words[0]["start"]
        return float(span if span > 0 else words[-1]["end"])
    if segments:
        span = segments[-1]["end"] - segments[0]["start"]
        return float(span if span > 0 else segments[-1]["end"])
    return 0.0


def calculate_wpm(
    words: list[dict[str, Any]],
    duration_seconds: float,
    segments: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Calculate words per minute and compare against the 130-160 WPM target."""
    if words:
        word_count = len(words)
    elif segments:
        # Fallback if transcript only contains segment-level text
        word_count = sum(
            len([tok for tok in (_clean_token(t) for t in seg["text"].split()) if tok])
            for seg in segments
        )
    else:
        word_count = 0

    if word_count == 0 or duration_seconds <= 0:
        return {
            "word_count": word_count,
            "duration_seconds": round(max(duration_seconds, 0.0), 2),
            "wpm": 0.0,
            "target_min": TARGET_WPM_MIN,
            "target_max": TARGET_WPM_MAX,
            "status": "no_speech",
        }

    wpm = word_count / (duration_seconds / 60.0)

    if wpm < TARGET_WPM_MIN:
        status = "too_slow"
    elif wpm > TARGET_WPM_MAX:
        status = "too_fast"
    else:
        status = "optimal"

    return {
        "word_count": word_count,
        "duration_seconds": round(duration_seconds, 2),
        "wpm": round(wpm, 1),
        "target_min": TARGET_WPM_MIN,
        "target_max": TARGET_WPM_MAX,
        "status": status,
    }


def _match_single_filler(clean_word: str) -> tuple[str, bool] | None:
    """Return (canonical_filler, is_possible) if clean_word is a single filler."""
    if re.fullmatch(r"u+m+", clean_word):
        return ("um", False)
    if re.fullmatch(r"u+h+", clean_word):
        return ("uh", False)
    if clean_word in DEFINITE_SINGLE_FILLERS:
        return (clean_word, False)
    if clean_word in POSSIBLE_SINGLE_FILLERS:
        return (clean_word, True)
    return None


def detect_fillers(words: list[dict[str, Any]]) -> dict[str, Any]:
    """Detect filler words/phrases and return counts and timestamps.

    Tracked fillers:
    - Definite fillers: "um", "uh", "you know", "basically"
    - Possible fillers: "like", "actually" (flagged with possible_filler=True)
    """
    items: list[dict[str, Any]] = []
    definite_count = 0
    possible_count = 0

    i = 0
    while i < len(words):
        current = words[i]
        matched = False

        # Check 2-word filler phrase ("you know") before single-word matching
        if i + 1 < len(words):
            pair = (current["clean_word"], words[i + 1]["clean_word"])
            if pair in MULTI_WORD_FILLERS:
                phrase = MULTI_WORD_FILLERS[pair]
                items.append(
                    {
                        "word": phrase,
                        "timestamp": round(current["start"], 2),
                        "start": round(current["start"], 2),
                        "end": round(words[i + 1]["end"], 2),
                        "possible_filler": False,
                    }
                )
                definite_count += 1
                i += 2
                matched = True

        if not matched:
            single_match = _match_single_filler(current["clean_word"])
            if single_match is not None:
                canonical_word, is_possible = single_match
                items.append(
                    {
                        "word": canonical_word,
                        "timestamp": round(current["start"], 2),
                        "start": round(current["start"], 2),
                        "end": round(current["end"], 2),
                        "possible_filler": is_possible,
                    }
                )
                if is_possible:
                    possible_count += 1
                else:
                    definite_count += 1
            i += 1

    return {
        "total_count": len(items),
        "definite_count": definite_count,
        "possible_count": possible_count,
        "items": items,
    }


def detect_pauses(
    words: list[dict[str, Any]],
    segments: list[dict[str, Any]] | None = None,
    min_pause_seconds: float = PAUSE_THRESHOLD_SECONDS,
) -> dict[str, Any]:
    """Detect gaps strictly longer than min_pause_seconds (default 1.0s)."""
    timeline = words if len(words) >= 2 else (segments or [])
    pauses: list[dict[str, Any]] = []

    for idx in range(len(timeline) - 1):
        gap = timeline[idx + 1]["start"] - timeline[idx]["end"]
        if gap > min_pause_seconds:
            pauses.append(
                {
                    "start": round(timeline[idx]["end"], 2),
                    "end": round(timeline[idx + 1]["start"], 2),
                    "duration": round(gap, 2),
                }
            )

    total_pause_duration = sum(p["duration"] for p in pauses)
    return {
        "threshold_seconds": min_pause_seconds,
        "count": len(pauses),
        "total_pause_duration": round(total_pause_duration, 2),
        "items": pauses,
    }


def analyze_volume_consistency(
    audio_path: str | Path | None = None,
    audio_data: tuple[np.ndarray, int] | None = None,
) -> tuple[dict[str, Any], float | None]:
    """Measure speaking volume consistency using librosa RMS energy.

    Returns (volume_metrics_dict, audio_duration_seconds).
    """
    if audio_path is None and audio_data is None:
        return (
            {
                "available": False,
                "consistency_score": None,
                "coefficient_of_variation": None,
                "mean_db": None,
                "std_db": None,
                "status": "no_audio",
            },
            None,
        )

    if audio_data is not None:
        y_raw, sr = audio_data
        y = np.asarray(y_raw, dtype=np.float32)
        if y.ndim > 1:
            y = librosa.to_mono(y)
    else:
        y, sr = librosa.load(str(audio_path), sr=None, mono=True)

    audio_duration = float(len(y) / sr) if sr and len(y) > 0 else 0.0

    if len(y) == 0 or float(np.max(np.abs(y))) < 1e-6:
        return (
            {
                "available": True,
                "consistency_score": 0.0,
                "coefficient_of_variation": None,
                "mean_db": None,
                "std_db": None,
                "status": "silent",
            },
            audio_duration,
        )

    # Isolate active speech intervals (above -35 dB from peak) so natural pauses
    # do not distort speaking-volume consistency.
    intervals = librosa.effects.split(y, top_db=35)
    if len(intervals) > 0:
        active_y = np.concatenate([y[start:end] for start, end in intervals])
    else:
        active_y = y

    frame_length = min(2048, len(active_y))
    hop_length = max(1, frame_length // 4)
    rms = librosa.feature.rms(
        y=active_y, frame_length=frame_length, hop_length=hop_length
    )[0]

    mean_rms = float(np.mean(rms))
    if mean_rms <= 1e-8:
        return (
            {
                "available": True,
                "consistency_score": 0.0,
                "coefficient_of_variation": None,
                "mean_db": None,
                "std_db": None,
                "status": "silent",
            },
            audio_duration,
        )

    std_rms = float(np.std(rms))
    # Coefficient of Variation (CV = std / mean): 0 means perfectly steady volume;
    # >= 1.0 means large swings between quiet and loud speech.
    cv = std_rms / mean_rms
    consistency_score = max(0.0, min(100.0, 100.0 * (1.0 - min(cv, 1.0))))

    rms_db = librosa.amplitude_to_db(np.maximum(rms, 1e-8), ref=np.max(rms))
    mean_db = float(np.mean(rms_db))
    std_db = float(np.std(rms_db))

    if consistency_score >= 75.0:
        status = "consistent"
    elif consistency_score >= 50.0:
        status = "moderate"
    else:
        status = "inconsistent"

    return (
        {
            "available": True,
            "consistency_score": round(consistency_score, 1),
            "coefficient_of_variation": round(cv, 3),
            "mean_db": round(mean_db, 1),
            "std_db": round(std_db, 1),
            "status": status,
        },
        audio_duration,
    )


def calculate_clarity_score(
    pace: dict[str, Any],
    fillers: dict[str, Any],
    pauses: dict[str, Any],
    volume: dict[str, Any],
) -> dict[str, Any]:
    """Calculate an overall clarity score out of 100.

    Clarity Score Formula (100 points total):
    -----------------------------------------
    1. Speaking Pace (30 points):
       - Target range is 130-160 WPM -> full 30 points.
       - Outside 130-160 WPM, deduct 0.5 points for every 1 WPM away from
         the nearest boundary (so <= 70 WPM or >= 220 WPM scores 0 points).
       - If no words were spoken, pace_points = 0.

    2. Filler Words (30 points):
       - Definite fillers ("um", "uh", "you know", "basically") count 1.0 each.
       - Possible fillers ("like", "actually") count 0.5 each because they can
         also be valid words in normal sentences.
       - effective_fillers = definite_count + 0.5 * possible_count
       - filler_rate = effective_fillers / max(word_count, 1)
       - 0% fillers -> 30 points; >= 10% effective filler words -> 0 points:
         filler_points = 30 * max(0, 1 - filler_rate / 0.10)

    3. Pause Control (20 points):
       - Measures long pauses (> 1.0s) normalized by speech duration in minutes:
         pauses_per_min = pause_count / max(duration_seconds / 60, 1 / 60)
       - Deduct 2.5 points per long pause per minute:
         pause_points = max(0, 20 - 2.5 * pauses_per_min)

    4. Volume Consistency (20 points):
       - Uses librosa's volume consistency_score (0-100):
         volume_points = (consistency_score / 100) * 20
       - If no audio is provided, the score is normalized out of the remaining
         80 points (pace + fillers + pauses) scaled up to 100.

    Total Score = clamp(pace + fillers + pauses + volume, 0, 100)
    """
    word_count = pace["word_count"]
    wpm = pace["wpm"]
    duration_seconds = pace["duration_seconds"]

    # 1. Pace points (0-30)
    if word_count == 0 or wpm <= 0:
        pace_points = 0.0
    elif TARGET_WPM_MIN <= wpm <= TARGET_WPM_MAX:
        pace_points = 30.0
    elif wpm < TARGET_WPM_MIN:
        pace_points = max(0.0, 30.0 - 0.5 * (TARGET_WPM_MIN - wpm))
    else:
        pace_points = max(0.0, 30.0 - 0.5 * (wpm - TARGET_WPM_MAX))

    # 2. Filler points (0-30)
    if word_count == 0:
        filler_points = 0.0
    else:
        effective_fillers = fillers["definite_count"] + 0.5 * fillers["possible_count"]
        filler_rate = effective_fillers / word_count
        filler_points = 30.0 * max(0.0, 1.0 - (filler_rate / 0.10))

    # 3. Pause points (0-20)
    if word_count == 0:
        pause_points = 0.0
    else:
        duration_minutes = max(duration_seconds / 60.0, 1.0 / 60.0)
        pauses_per_min = pauses["count"] / duration_minutes
        pause_points = max(0.0, 20.0 - 2.5 * pauses_per_min)

    # 4. Volume consistency points (0-20) and total aggregation
    if word_count == 0:
        volume_points: float | None = 0.0 if volume["available"] else None
        total_score = 0.0
    elif volume["available"] and volume["consistency_score"] is not None:
        volume_points = (volume["consistency_score"] / 100.0) * 20.0
        total_score = pace_points + filler_points + pause_points + volume_points
    else:
        volume_points = None
        # Re-scale 80 transcript-only points to 100 when audio is unavailable
        total_score = ((pace_points + filler_points + pause_points) / 80.0) * 100.0

    total_score = round(max(0.0, min(100.0, total_score)), 1)

    if total_score >= 85:
        rating = "Excellent"
    elif total_score >= 70:
        rating = "Good"
    elif total_score >= 50:
        rating = "Fair"
    else:
        rating = "Needs Practice"

    return {
        "score": total_score,
        "max_score": 100,
        "rating": rating,
        "breakdown": {
            "pace_points": round(pace_points, 1),
            "filler_points": round(filler_points, 1),
            "pause_points": round(pause_points, 1),
            "volume_points": round(volume_points, 1)
            if volume_points is not None
            else None,
        },
    }


def analyze_speech(
    transcript: dict[str, Any] | list[Any],
    audio_path: str | Path | None = None,
    audio_data: tuple[np.ndarray, int] | None = None,
) -> dict[str, Any]:
    """Run all speech analyses and return a JSON-serializable dictionary."""
    words, segments, explicit_duration = _extract_words_and_segments(transcript)
    volume, audio_duration = analyze_volume_consistency(
        audio_path=audio_path, audio_data=audio_data
    )
    duration_seconds = _resolve_duration_seconds(
        words, segments, explicit_duration, audio_duration
    )

    pace = calculate_wpm(words, duration_seconds, segments=segments)
    fillers = detect_fillers(words)
    pauses = detect_pauses(words, segments=segments)
    clarity = calculate_clarity_score(pace, fillers, pauses, volume)

    return {
        "pace": pace,
        "fillers": fillers,
        "pauses": pauses,
        "volume_consistency": volume,
        "clarity": clarity,
    }


def analyze_speech_json(
    transcript: dict[str, Any] | list[Any],
    audio_path: str | Path | None = None,
    audio_data: tuple[np.ndarray, int] | None = None,
    indent: int = 2,
) -> str:
    """Convenience wrapper that returns the analysis result as a JSON string."""
    result = analyze_speech(
        transcript=transcript, audio_path=audio_path, audio_data=audio_data
    )
    return json.dumps(result, indent=indent)
