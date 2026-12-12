"""AI speech coach powered by the Gemini API (google-genai SDK).

Reads GEMINI_API_KEY and GEMINI_MODEL from backend/.env — never exposed to the frontend.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from google import genai
from google.genai import types
from google.genai.errors import APIError

ENV_PATH = Path(__file__).resolve().parent / ".env"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
MAX_HISTORY_MESSAGES = 10


class CoachError(Exception):
    """Base error for AI coach failures."""


class CoachConfigError(CoachError):
    """Raised when GEMINI_API_KEY or GEMINI_MODEL is missing or invalid."""


class CoachRateLimitError(CoachError):
    """Raised when the Gemini API rate limit is exceeded."""


class CoachAPIError(CoachError):
    """Raised when the Gemini API fails or returns an empty response."""


def _load_env_config() -> tuple[str, str]:
    """Load API key and model name from backend/.env and environment."""
    load_dotenv(dotenv_path=ENV_PATH, override=True)
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    model_name = (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()

    if not api_key or api_key == "your_gemini_api_key_here":
        raise CoachConfigError(
            "AI coach is not configured yet. Add a valid GEMINI_API_KEY to backend/.env and restart the backend."
        )

    return api_key, model_name


def _format_report_summary(report: dict[str, Any]) -> str:
    """Format the current speech analysis report into structured context for Gemini."""
    pace = report.get("pace") or {}
    fillers = report.get("fillers") or {}
    pauses = report.get("pauses") or {}
    clarity = report.get("clarity") or {}
    volume = report.get("volume_consistency") or {}
    breakdown = clarity.get("breakdown") or {}
    transcript = (report.get("transcript") or "").strip()

    filler_items = fillers.get("items") or []
    if filler_items:
        filler_list = ", ".join(
            f'"{item.get("word")}" at {item.get("timestamp")}s'
            f'{" (possible)" if item.get("possible_filler") else ""}'
            for item in filler_items[:25]
        )
    else:
        filler_list = "None detected"

    pause_items = pauses.get("items") or []
    if pause_items:
        pause_list = ", ".join(
            f'{item.get("duration")}s ({item.get("start")}s-{item.get("end")}s)'
            for item in pause_items[:20]
        )
    else:
        pause_list = "None longer than 1.0s"

    volume_text = (
        f'{volume.get("consistency_score")}% ({volume.get("status")})'
        if volume.get("available") and volume.get("consistency_score") is not None
        else "Not available"
    )

    return (
        "CURRENT SPEECH REPORT:\n"
        f'- Clarity Score: {clarity.get("score")} / 100 ({clarity.get("rating")})\n'
        f'  Breakdown: Pace {breakdown.get("pace_points")}/30, '
        f'Fillers {breakdown.get("filler_points")}/30, '
        f'Pauses {breakdown.get("pause_points")}/20, '
        f'Volume {breakdown.get("volume_points")}/20\n'
        f'- Speaking Pace: {pace.get("wpm")} WPM (target 130-160 WPM, status: {pace.get("status")}), '
        f'{pace.get("word_count")} words in {pace.get("duration_seconds")}s\n'
        f'- Filler Words: {fillers.get("total_count")} total '
        f'({fillers.get("definite_count")} definite, {fillers.get("possible_count")} possible)\n'
        f"  Filler timestamps: {filler_list}\n"
        f'- Long Pauses (>1s): {pauses.get("count")} pauses, '
        f'total {pauses.get("total_pause_duration")}s ({pause_list})\n'
        f"- Volume Consistency: {volume_text}\n"
        f'- Transcript: "{transcript or "(empty)"}"'
    )


def _build_system_instruction(report: dict[str, Any]) -> str:
    report_context = _format_report_summary(report)
    return (
        "You are ClearSpeak Coach, a supportive speech coach for students.\n"
        "Follow these rules strictly in every response:\n"
        "1. Answer in simple, clear, encouraging English.\n"
        "2. Always quote real numbers or exact timestamps/words from the CURRENT SPEECH REPORT below.\n"
        "3. Include exactly ONE short, practical practice exercise the user can try right away.\n"
        "4. If the user asks about something NOT in the report or transcript "
        "(such as body language, eye contact, pronunciation/accent details, facial expressions, "
        "or background facts not spoken), clearly say that the report data cannot answer it — "
        "never guess or make up numbers.\n"
        "5. Keep responses concise (around 80-150 words).\n\n"
        f"{report_context}"
    )


def _build_contents(
    question: str,
    history: list[dict[str, str]],
) -> list[types.Content]:
    contents: list[types.Content] = []
    recent_history = history[-MAX_HISTORY_MESSAGES:]

    for msg in recent_history:
        role = "model" if msg.get("role") == "assistant" else "user"
        text = (msg.get("content") or "").strip()
        if text:
            contents.append(
                types.Content(role=role, parts=[types.Part.from_text(text=text)])
            )

    contents.append(
        types.Content(role="user", parts=[types.Part.from_text(text=question.strip())])
    )
    return contents


def _call_gemini(
    contents: Any,
    system_instruction: str,
    temperature: float = 0.4,
    response_mime_type: str | None = None,
) -> str:
    """Shared Gemini API caller with unified error and rate-limit handling."""
    api_key, model_name = _load_env_config()
    config_kwargs: dict[str, Any] = {
        "system_instruction": system_instruction,
        "temperature": temperature,
    }
    if response_mime_type:
        config_kwargs["response_mime_type"] = response_mime_type

    try:
        client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=25_000),
        )
        response = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(**config_kwargs),
        )
    except APIError as exc:
        status_code = getattr(exc, "code", None)
        message_lower = str(exc).lower()
        if status_code == 429 or "resource_exhausted" in message_lower or "quota" in message_lower:
            raise CoachRateLimitError(
                "AI coach rate limit reached. Please wait a few seconds and try again."
            ) from exc
        if status_code in (401, 403) or "api key" in message_lower:
            raise CoachConfigError(
                "Gemini API key was rejected. Check GEMINI_API_KEY in backend/.env."
            ) from exc
        if status_code == 404 or "not found" in message_lower:
            raise CoachConfigError(
                "Configured Gemini model was not found. Check GEMINI_MODEL in backend/.env."
            ) from exc
        if status_code == 503 or "unavailable" in message_lower or "high demand" in message_lower:
            raise CoachAPIError(
                "The Gemini AI model is temporarily busy (503). Please try again in a few seconds."
            ) from exc
        raise CoachAPIError(
            "AI coach encountered an API error. Please try again in a moment."
        ) from exc
    except Exception as exc:
        raise CoachAPIError(
            "Could not reach the Gemini AI service. Please check your connection and try again."
        ) from exc

    reply = (getattr(response, "text", None) or "").strip()
    if not reply:
        raise CoachAPIError(
            "AI coach returned an empty response. Please try asking again."
        )
    return reply


def _parse_json_response(raw_text: str) -> dict[str, Any]:
    """Parse JSON returned by Gemini, stripping markdown fences if present."""
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise CoachAPIError(
            "AI coach returned an unexpected format. Please try again."
        ) from exc
    if not isinstance(data, dict):
        raise CoachAPIError(
            "AI coach returned an unexpected format. Please try again."
        )
    return data


def ask_speech_coach(
    question: str,
    report: dict[str, Any],
    history: list[dict[str, str]] | None = None,
) -> str:
    """Send the question, report context, and recent chat history to Gemini."""
    system_instruction = _build_system_instruction(report)
    contents = _build_contents(question, history or [])
    return _call_gemini(
        contents=contents,
        system_instruction=system_instruction,
        temperature=0.4,
    )


PRACTICE_MODE_LABELS = {
    "interview": "Interview",
    "presentation": "Presentation",
    "self_introduction": "Self-introduction",
}


def generate_practice_topic(mode: str, duration_minutes: int) -> dict[str, Any]:
    """Use Gemini to generate a practice topic and 3 structure hints for a mode."""
    mode_label = PRACTICE_MODE_LABELS.get(mode)
    if not mode_label:
        raise ValueError(f"Unsupported practice mode: {mode}")

    system_instruction = (
        "You generate realistic speaking practice prompts for students in simple English.\n"
        "Return ONLY valid JSON with keys:\n"
        '- "topic": a clear 1-2 sentence prompt/question the student should answer.\n'
        '- "outline_hints": an array of exactly 3 short structure tips (under 12 words each).'
    )
    prompt = (
        f"Practice mode: {mode_label}\n"
        f"Target speaking time: {duration_minutes} minute(s)\n"
        "Generate one fresh, engaging topic appropriate for a college student or early-career speaker."
    )

    raw = _call_gemini(
        contents=prompt,
        system_instruction=system_instruction,
        temperature=0.8,
        response_mime_type="application/json",
    )
    parsed = _parse_json_response(raw)

    topic = str(parsed.get("topic") or "").strip()
    if not topic:
        raise CoachAPIError("Could not generate a practice topic. Please try again.")

    raw_hints = parsed.get("outline_hints") or []
    hints = [str(h).strip() for h in raw_hints if str(h).strip()][:3]

    return {
        "mode": mode,
        "duration_minutes": duration_minutes,
        "topic": topic,
        "outline_hints": hints,
    }


def evaluate_practice_answer(
    mode: str,
    topic: str,
    duration_minutes: int,
    transcript: str,
    pace_wpm: float = 0.0,
    filler_count: int = 0,
    clarity_score: float = 0.0,
) -> dict[str, Any]:
    """Evaluate topic relevance & structure and rewrite without inventing facts."""
    mode_label = PRACTICE_MODE_LABELS.get(mode)
    if not mode_label:
        raise ValueError(f"Unsupported practice mode: {mode}")

    system_instruction = (
        "You are ClearSpeak Coach evaluating a student's spoken practice answer.\n"
        "Write in simple, clear, encouraging English.\n"
        "STRICT RULE FOR THE IMPROVED VERSION:\n"
        "- Rewrite ONLY using facts, names, projects, skills, and ideas the user actually stated in ORIGINAL TRANSCRIPT.\n"
        "- NEVER invent new companies, schools, numbers, achievements, hobbies, or personal facts that are not in ORIGINAL TRANSCRIPT.\n"
        "- If the original transcript is missing details needed for the topic, mention that in relevance_feedback or structure_feedback instead of inventing facts.\n\n"
        "Return ONLY valid JSON with these exact keys:\n"
        '- "relevance_score": integer from 1 to 10\n'
        '- "relevance_feedback": 2-3 simple sentences on how well the answer addressed the topic\n'
        '- "structure_score": integer from 1 to 10\n'
        '- "structure_feedback": 2-3 simple sentences on opening, logical flow, and closing\n'
        '- "improved_version": cleaner, better-structured version of the user\'s own words without fillers or invented facts'
    )

    user_prompt = (
        f"Practice Mode: {mode_label} ({duration_minutes} minute target)\n"
        f"Topic Prompt: {topic.strip()}\n"
        f"Delivery Stats: {pace_wpm} WPM, {filler_count} fillers, clarity {clarity_score}/100\n"
        f'ORIGINAL TRANSCRIPT:\n"{transcript.strip()}"'
    )

    raw = _call_gemini(
        contents=user_prompt,
        system_instruction=system_instruction,
        temperature=0.3,
        response_mime_type="application/json",
    )
    parsed = _parse_json_response(raw)

    def _clamp_score(val: Any) -> int:
        try:
            num = int(round(float(val)))
        except (TypeError, ValueError):
            num = 5
        return max(1, min(10, num))

    improved = str(parsed.get("improved_version") or "").strip()
    if not improved:
        raise CoachAPIError("AI coach could not generate an improved version. Please try again.")

    return {
        "mode": mode,
        "topic": topic.strip(),
        "relevance_score": _clamp_score(parsed.get("relevance_score")),
        "relevance_feedback": str(parsed.get("relevance_feedback") or "").strip(),
        "structure_score": _clamp_score(parsed.get("structure_score")),
        "structure_feedback": str(parsed.get("structure_feedback") or "").strip(),
        "improved_version": improved,
    }


def suggest_word_and_sentence_upgrades(
    transcript: str,
    fillers: dict[str, Any] | None = None,
    clarity_score: float = 0.0,
    pace_wpm: float = 0.0,
) -> dict[str, Any]:
    """Suggest stronger word replacements and rewrite one weak sentence without inventing facts."""
    cleaned_transcript = (transcript or "").strip()
    if not cleaned_transcript:
        raise ValueError("Transcript cannot be empty.")

    system_instruction = (
        "You are ClearSpeak Coach helping a speaker upgrade their wording in simple English.\n"
        "STRICT ANTI-HALLUCINATION RULES:\n"
        "- Quote ONLY exact repeated/weak words or phrases and ONE weak/unclear sentence that ACTUALLY appear in ORIGINAL TRANSCRIPT.\n"
        "- Keep the speaker's exact meaning, facts, names, projects, numbers, and personal context.\n"
        "- NEVER invent any event, company, metric, skill, outcome, or detail the user did not say.\n"
        "- If a sentence has no major issues, pick the wordiest sentence and tighten it without adding facts.\n\n"
        "Return ONLY valid JSON with these exact keys:\n"
        '- "word_replacements": array of 1 to 5 objects, each with:\n'
        '    - "before": exact weak, vague, or repeated word/phrase from ORIGINAL TRANSCRIPT\n'
        '    - "after": stronger, clearer replacement word/phrase preserving exact meaning\n'
        '    - "reason": brief 1-sentence reason (e.g., repeated 3 times or vague phrasing)\n'
        '- "sentence_rewrite": object with:\n'
        '    - "before": one exact weak, filler-heavy, or unclear sentence from ORIGINAL TRANSCRIPT\n'
        '    - "after": clearer rewrite using ONLY what the user already said\n'
        '    - "reason": brief 1-sentence reason why the rewrite is clearer'
    )

    filler_total = (fillers or {}).get("total_count", 0)
    user_prompt = (
        f"Delivery Context: {pace_wpm} WPM, {filler_total} fillers, clarity {clarity_score}/100.\n"
        f'ORIGINAL TRANSCRIPT:\n"{cleaned_transcript}"'
    )

    raw = _call_gemini(
        contents=user_prompt,
        system_instruction=system_instruction,
        temperature=0.3,
        response_mime_type="application/json",
    )
    parsed = _parse_json_response(raw)

    raw_replacements = parsed.get("word_replacements") or []
    word_replacements: list[dict[str, str]] = []
    if isinstance(raw_replacements, list):
        for item in raw_replacements[:5]:
            if not isinstance(item, dict):
                continue
            before = str(item.get("before") or "").strip()
            after = str(item.get("after") or "").strip()
            reason = str(item.get("reason") or "").strip()
            if before and after:
                word_replacements.append(
                    {
                        "before": before,
                        "after": after,
                        "reason": reason or "More specific and confident wording.",
                    }
                )

    raw_rewrite = parsed.get("sentence_rewrite")
    sentence_rewrite: dict[str, str] | None = None
    if isinstance(raw_rewrite, dict):
        rw_before = str(raw_rewrite.get("before") or "").strip()
        rw_after = str(raw_rewrite.get("after") or "").strip()
        rw_reason = str(raw_rewrite.get("reason") or "").strip()
        if rw_before and rw_after:
            sentence_rewrite = {
                "before": rw_before,
                "after": rw_after,
                "reason": rw_reason or "Tighter phrasing without fillers.",
            }

    if not word_replacements and sentence_rewrite is None:
        raise CoachAPIError(
            "AI coach could not generate word or sentence suggestions. Please try again."
        )

    return {
        "word_replacements": word_replacements,
        "sentence_rewrite": sentence_rewrite,
    }


DEBATE_TOPICS = [
    "Should college homework be optional?",
    "Is remote learning better than in-person classes?",
    "Should smartphones be banned during lectures?",
    "Should public transport be free for students?",
    "Are video games helpful for developing teamwork and logic?",
    "Should final exams be replaced by hands-on projects?",
]


def _trim_to_max_words(text: str, max_words: int) -> str:
    """Keep Gemini response text strictly below max_words."""
    words = str(text or "").split()
    if len(words) <= max_words:
        return " ".join(words)
    trimmed = " ".join(words[:max_words]).rstrip(",;:")
    if not trimmed.endswith((".", "!", "?")):
        trimmed += "..."
    return trimmed


def generate_debate_argument(topic: str | None = None) -> dict[str, Any]:
    """Generate a simple debate topic and a <80-word opening argument from Gemini."""
    import random

    chosen_topic = (topic or "").strip() or random.choice(DEBATE_TOPICS)
    system_instruction = (
        "You are a friendly debate opponent for students.\n"
        "Give a clear, punchy opening argument on the given simple topic in simple English.\n"
        "STRICT WORD LIMIT: ai_argument MUST be under 65 words (never exceed 75 words).\n"
        "Return ONLY valid JSON with keys:\n"
        '- "topic": the debate topic string\n'
        '- "ai_stance": short stance label ("For" or "Against")\n'
        '- "user_stance": opposite stance label ("Against" or "For")\n'
        '- "ai_argument": your short opening argument (strictly under 65 words)'
    )

    raw = _call_gemini(
        contents=f'Topic: "{chosen_topic}"\nPick either For or Against and write a short opening argument.',
        system_instruction=system_instruction,
        temperature=0.7,
        response_mime_type="application/json",
    )
    parsed = _parse_json_response(raw)

    ai_argument = _trim_to_max_words(parsed.get("ai_argument") or "", 75)
    if not ai_argument:
        raise CoachAPIError("AI coach could not generate a debate argument. Please try again.")

    ai_stance = str(parsed.get("ai_stance") or "For").strip()
    user_stance = str(parsed.get("user_stance") or ("Against" if ai_stance.lower() == "for" else "For")).strip()

    return {
        "topic": str(parsed.get("topic") or chosen_topic).strip(),
        "ai_stance": ai_stance,
        "user_stance": user_stance,
        "ai_argument": ai_argument,
        "word_count": len(ai_argument.split()),
    }


def score_debate_rebuttal(
    topic: str,
    ai_argument: str,
    user_transcript: str,
) -> dict[str, Any]:
    """Score the user's 30s spoken debate rebuttal on structure, clarity & persuasiveness (<80 words total)."""
    cleaned_transcript = (user_transcript or "").strip()
    if not cleaned_transcript:
        raise ValueError("User rebuttal transcript cannot be empty.")

    system_instruction = (
        "You are a supportive debate judge scoring a student's 30-second spoken rebuttal.\n"
        "STRICT RULES:\n"
        "- Judge ONLY what the student actually said in USER REBUTTAL; never invent claims or facts.\n"
        "- Keep feedback + tip combined STRICTLY under 75 words total.\n"
        "Return ONLY valid JSON with keys:\n"
        '- "structure_score": integer 1 to 10\n'
        '- "clarity_score": integer 1 to 10\n'
        '- "persuasiveness_score": integer 1 to 10\n'
        '- "feedback": 1-2 short sentences (under 45 words) summarizing strengths/gaps\n'
        '- "tip": 1 short actionable tip (under 25 words) to win the next round'
    )

    prompt = (
        f'Topic: "{topic.strip()}"\n'
        f'AI Opening Argument: "{ai_argument.strip()}"\n'
        f'USER REBUTTAL (30s voice):\n"{cleaned_transcript}"'
    )

    raw = _call_gemini(
        contents=prompt,
        system_instruction=system_instruction,
        temperature=0.3,
        response_mime_type="application/json",
    )
    parsed = _parse_json_response(raw)

    def _clamp_10(val: Any) -> int:
        try:
            n = int(round(float(val)))
        except (TypeError, ValueError):
            n = 5
        return max(1, min(10, n))

    feedback = _trim_to_max_words(parsed.get("feedback") or "Good effort addressing the topic.", 48)
    tip = _trim_to_max_words(parsed.get("tip") or "State one concrete example right after your main claim.", 28)

    return {
        "structure_score": _clamp_10(parsed.get("structure_score")),
        "clarity_score": _clamp_10(parsed.get("clarity_score")),
        "persuasiveness_score": _clamp_10(parsed.get("persuasiveness_score")),
        "feedback": feedback,
        "tip": tip,
        "total_response_words": len((feedback + " " + tip).split()),
    }
