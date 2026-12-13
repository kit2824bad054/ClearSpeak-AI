"""Spoken-text grammar checker using language_tool_python (en-US) and Gemini.

Pipeline:
1. Check transcript with language_tool_python (en-US), ignoring punctuation,
   capitalisation, and spacing rules suited only for written prose.
2. Map each kept issue into a normalized mistake object with:
   original, position, suggested_correction, category, and a one-line reason.
3. Score grammar out of 100 using an explicit, transparent penalty formula.
4. Send ONLY the flagged sentences (never unflagged sentences) to Gemini to get
   a simple explanation and one corrected sentence that preserves the speaker's
   exact meaning without inventing anything they did not say.
5. Cache complete results in memory + SQLite keyed by normalized transcript hash.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import shutil
import threading
from pathlib import Path
from typing import Any

import language_tool_python

from coach import _call_gemini, _parse_json_response
from database import get_cached_grammar, get_db_path, save_cached_grammar

ALLOWED_CATEGORIES: tuple[str, ...] = (
    "agreement",
    "tense",
    "article",
    "preposition",
    "plural",
    "word choice",
    "repetition",
)

# LanguageTool categories & rules ignored for spoken transcripts
IGNORED_LT_CATEGORIES: frozenset[str] = frozenset(
    {
        "PUNCTUATION",
        "CASING",
        "TYPOGRAPHY",
    }
)

IGNORED_LT_RULE_IDS: frozenset[str] = frozenset(
    {
        "UPPERCASE_SENTENCE_START",
        "WHITESPACE_RULE",
        "UNPAIRED_BRACKETS",
        "EN_QUOTES",
        "COMMA_PARENTHESIS_WHITESPACE",
        "DOUBLE_PUNCTUATION",
        "SENTENCE_WHITESPACE",
        "MULTIPLICATION_SIGN",
        "DASH_RULE",
        "ELLIPSIS",
        "MISSING_COMMA_AFTER_INTRODUCTORY_PHRASE",
        "COMMA_COMPOUND_SENTENCE",
        "OXFORD_COMMA",
        "APOSTROPHE_IN_DATES",
    }
)

IGNORED_RULE_SUBSTRINGS: tuple[str, ...] = (
    "PUNCT",
    "UPPERCASE",
    "CAPITAL",
    "CASING",
    "WHITESPACE",
    "COMMA",
    "PERIOD",
    "QUOTE",
    "BRACKET",
    "HYPHEN",
    "ELLIPSIS",
)

IGNORED_ISSUE_TYPES: frozenset[str] = frozenset({"whitespace", "typographical"})

_TOOL_LOCK = threading.Lock()
_TOOL_INSTANCE: Any = None
_CACHE_LOCK = threading.Lock()
_GRAMMAR_MEMORY_CACHE: dict[tuple[str, str], dict[str, Any]] = {}


class GrammarServiceError(Exception):
    """Raised when the grammar checking engine cannot process the transcript."""


def clear_grammar_cache() -> None:
    """Clear the in-process grammar cache (primarily for unit tests)."""
    with _CACHE_LOCK:
        _GRAMMAR_MEMORY_CACHE.clear()


def _cache_key(transcript: str) -> str:
    digest = hashlib.sha256(f"grammar_v1::{transcript}".encode("utf-8")).hexdigest()
    return digest


def _db_scope_key(db_path: str | Path | None = None) -> str:
    resolved = Path(db_path) if db_path is not None else get_db_path()
    return str(resolved)


def _configure_language_tool(tool: Any) -> Any:
    """Disable punctuation, capitalisation, and spacing rules for spoken text."""
    try:
        tool.disabled_categories = set(IGNORED_LT_CATEGORIES)
        tool.disabled_rules = set(IGNORED_LT_RULE_IDS)
    except Exception:
        pass
    return tool


def _create_language_tool() -> Any:
    """Create or reuse an en-US LanguageTool client with spoken-text rules ignored.

    Uses a configured remote server if provided, local Java LanguageTool when Java is
    available on the machine, or LanguageToolPublicAPI as a zero-Java fallback.
    """
    global _TOOL_INSTANCE
    with _TOOL_LOCK:
        if _TOOL_INSTANCE is not None:
            return _TOOL_INSTANCE

        remote_server = (os.getenv("LANGUAGETOOL_REMOTE_SERVER") or "").strip()
        if remote_server:
            tool = language_tool_python.LanguageTool(
                "en-US", remote_server=remote_server
            )
        elif shutil.which("java") or (os.getenv("JAVA_HOME") or "").strip():
            try:
                tool = language_tool_python.LanguageTool("en-US")
            except Exception:
                tool = language_tool_python.LanguageToolPublicAPI("en-US")
        else:
            tool = language_tool_python.LanguageToolPublicAPI("en-US")

        _TOOL_INSTANCE = _configure_language_tool(tool)
        return _TOOL_INSTANCE


def _normalize_for_spoken_compare(text: str) -> str:
    """Strip punctuation & case while preserving spaces to detect prose-only diffs."""
    without_punct = re.sub(r"[^\w\s]", "", text or "")
    return re.sub(r"\s+", " ", without_punct).strip().lower()


def _is_ignored_spoken_match(match: Any, original: str, suggestion: str) -> bool:
    """Return True if a LanguageTool match is purely punctuation, casing, or spacing."""
    rule_id = str(getattr(match, "rule_id", "") or "").upper()
    lt_category = str(getattr(match, "category", "") or "").upper()
    issue_type = str(getattr(match, "rule_issue_type", "") or "").lower()

    if lt_category in IGNORED_LT_CATEGORIES or rule_id in IGNORED_LT_RULE_IDS:
        return True
    if issue_type in IGNORED_ISSUE_TYPES:
        return True
    if any(token in rule_id for token in IGNORED_RULE_SUBSTRINGS):
        return True

    stripped_original = original.strip()
    if not stripped_original:
        return True

    # Ignore rules whose correction only changes punctuation, capitalization, or spacing
    if suggestion:
        if stripped_original.lower() == suggestion.strip().lower():
            return True
        if _normalize_for_spoken_compare(stripped_original) == _normalize_for_spoken_compare(
            suggestion
        ):
            # Allow multi-word splits like "alot" -> "a lot", ignore pure spacing/case/punct edits
            if stripped_original.replace(" ", "").lower() != suggestion.replace(" ", "").lower():
                return True
            if stripped_original.lower() == suggestion.strip().lower():
                return True
            if any(ch in stripped_original + suggestion for ch in ",.;:!?\"'()-"):
                return True

    return False


def _classify_category(
    rule_id: str,
    lt_category: str,
    message: str,
    original: str,
    suggestion: str,
) -> str:
    """Map LanguageTool match signals into one of the 7 required ClearSpeak categories."""
    rid = (rule_id or "").upper()
    cat = (lt_category or "").upper()
    msg = (message or "").lower()
    orig_lower = (original or "").strip().lower()
    sugg_lower = (suggestion or "").strip().lower()

    # 1. Repetition
    if (
        "REPEAT" in rid
        or "DUPLICAT" in rid
        or cat == "REDUNDANCY"
        or "repeated word" in msg
        or "word repeat" in msg
        or re.fullmatch(r"([a-z']+)\s+\1", orig_lower) is not None
    ):
        return "repetition"

    # 2. Subject-verb / pronoun agreement (check before plural noun rules)
    if (
        "AGREEMENT" in rid
        or "SUBJECT_VERB" in rid
        or "HE_VERB" in rid
        or "I_AM" in rid
        or "WAS_WERE" in rid
        or "IS_ARE" in rid
        or "DOES_NP" in rid
        or "AGREE" in rid
        or "agree with" in msg
        or "subject-verb" in msg
        or "singular verb" in msg
        or "plural verb" in msg
        or (
            orig_lower in {"is", "are", "was", "were", "has", "have", "do", "does"}
            and sugg_lower in {"is", "are", "was", "were", "has", "have", "do", "does"}
        )
    ):
        return "agreement"

    # 3. Verb tense / verb form
    if (
        "TENSE" in rid
        or "PAST_" in rid
        or "PRESENT_" in rid
        or "PARTICIPLE" in rid
        or "DID_BASE" in rid
        or "VBD" in rid
        or "VBN" in rid
        or "tense" in msg
        or "past participle" in msg
        or "base form" in msg
        or "infinitive" in msg
    ):
        return "tense"

    # 4. Articles (a / an / the)
    if (
        "ARTICLE" in rid
        or "EN_A_VS_AN" in rid
        or rid.startswith(("A_NNS", "THE_", "DT_"))
        or "article" in msg
        or "determiner" in msg
        or (orig_lower in {"a", "an", "the"} or sugg_lower in {"a", "an", "the"})
    ):
        return "article"

    # 5. Prepositions (in / on / at / to / for / etc.)
    prepositions = {
        "in",
        "on",
        "at",
        "to",
        "for",
        "with",
        "by",
        "from",
        "of",
        "about",
        "into",
        "onto",
    }
    if (
        "PREPOSITION" in rid
        or "_PREP" in rid
        or "IN_ON_AT" in rid
        or "preposition" in msg
        or (orig_lower in prepositions and sugg_lower in prepositions)
    ):
        return "preposition"

    # 6. Plural / singular noun countability
    if (
        "PLURAL" in rid
        or "SINGULAR" in rid
        or "COUNTABLE" in rid
        or "NNS" in rid
        or "MANY_" in rid
        or "MUCH_COUNTABLE" in rid
        or "plural" in msg
        or "singular" in msg
        or "countable" in msg
    ):
        return "plural"

    # 7. Word choice (confused words, collocations, wrong word, fallback)
    return "word choice"


def _to_one_line_reason(message: str) -> str:
    collapsed = re.sub(r"\s+", " ", (message or "").strip())
    return collapsed or "Possible grammar or word usage mistake."


def _split_sentence_spans(transcript: str) -> list[tuple[int, int, str]]:
    """Split transcript into (start, end, sentence_text) spans preserving exact slices."""
    spans: list[tuple[int, int, str]] = []
    # Split on sentence-ending punctuation followed by whitespace or end of string
    cursor = 0
    for match in re.finditer(r"[.!?]+(?:\s+|$)", transcript):
        raw_end = match.end()
        segment = transcript[cursor:raw_end].strip()
        if segment:
            start = transcript.find(segment, cursor, raw_end)
            spans.append((start, start + len(segment), segment))
        cursor = raw_end

    if cursor < len(transcript):
        tail = transcript[cursor:].strip()
        if tail:
            start = transcript.find(tail, cursor)
            spans.append((start, start + len(tail), tail))

    if not spans and transcript.strip():
        stripped = transcript.strip()
        start = transcript.find(stripped)
        spans.append((start, start + len(stripped), stripped))

    return spans


def _find_enclosing_sentence(
    offset: int,
    sentence_spans: list[tuple[int, int, str]],
    fallback_transcript: str,
) -> tuple[int, str]:
    for idx, (start, end, text) in enumerate(sentence_spans):
        if start <= offset < end:
            return idx, text
    if sentence_spans:
        return len(sentence_spans) - 1, sentence_spans[-1][2]
    return 0, fallback_transcript


def calculate_grammar_score(word_count: int, mistakes: list[dict[str, Any]]) -> float:
    """Compute a 0-100 grammar score from spoken word count and detected mistakes.

    Formula (explicit & deterministic):
    - If word_count == 0: score = 0.0.
    - If no mistakes: score = 100.0.
    - Each mistake deducts:
        1) A fixed category weight: repetition = 5.0 pts; other grammar issues = 7.0 pts.
        2) A density penalty based on error rate per 100 words: (error_count / word_count) * 60.0.
      Total penalty = sum(category_weights) + density_penalty.
      Score = round(max(0.0, min(100.0, 100.0 - total_penalty)), 1).
    """
    if word_count <= 0:
        return 0.0
    if not mistakes:
        return 100.0

    category_penalty = sum(
        5.0 if m.get("category") == "repetition" else 7.0 for m in mistakes
    )
    density_penalty = (len(mistakes) / float(word_count)) * 60.0
    total_penalty = category_penalty + density_penalty
    return round(max(0.0, min(100.0, 100.0 - total_penalty)), 1)


def _build_gemini_grammar_prompt(
    flagged_items: list[dict[str, Any]],
) -> tuple[str, str]:
    """Build Gemini instructions that process ONLY flagged sentences without invention."""
    system_instruction = (
        "You are an English speaking coach helping students fix spoken grammar.\n"
        "Strict rules:\n"
        "1. Review ONLY the flagged sentences provided below — do not mention anything else.\n"
        "2. Explain each mistake in 1 simple, clear sentence.\n"
        "3. Provide ONE corrected version of each sentence that keeps the speaker's exact meaning.\n"
        "4. NEVER add facts, events, names, or details that the speaker did not say.\n"
        "5. Return ONLY valid JSON with key \"corrections\": an array matching the exact input order, "
        "where each item has keys:\n"
        '   - "index": integer index matching the input item\n'
        '   - "simple_explanation": short plain-English explanation\n'
        '   - "corrected_sentence": one corrected sentence keeping the speaker\'s exact meaning'
    )

    payload = [
        {
            "index": idx,
            "flagged_sentence": entry["sentence"],
            "detected_mistakes": [
                {
                    "original": m["original"],
                    "suggested_correction": m["suggested_correction"],
                    "category": m["category"],
                    "reason": m["reason"],
                }
                for m in entry["mistakes"]
            ],
        }
        for idx, entry in enumerate(flagged_items)
    ]

    user_prompt = (
        "Fix ONLY these flagged spoken sentences while keeping the speaker's exact meaning:\n"
        f"{json.dumps(payload, ensure_ascii=False)}"
    )
    return system_instruction, user_prompt


def _anchor_ai_sentence_feedback(
    flagged_items: list[dict[str, Any]],
    parsed_json: dict[str, Any],
) -> list[dict[str, str]]:
    """Anchor Gemini output strictly to the speaker's original flagged sentences."""
    raw_items = parsed_json.get("corrections")
    if not isinstance(raw_items, list):
        raw_items = []

    by_index: dict[int, dict[str, Any]] = {}
    for pos, raw in enumerate(raw_items):
        if isinstance(raw, dict):
            idx = raw.get("index", pos)
            try:
                idx_int = int(idx)
            except (TypeError, ValueError):
                idx_int = pos
            by_index[idx_int] = raw

    anchored: list[dict[str, str]] = []
    for idx, entry in enumerate(flagged_items):
        raw = by_index.get(idx) or (raw_items[idx] if idx < len(raw_items) and isinstance(raw_items[idx], dict) else {})
        original_sentence = entry["sentence"]
        explanation = re.sub(
            r"\s+",
            " ",
            str(raw.get("simple_explanation") or "").strip(),
        )
        corrected = re.sub(
            r"\s+",
            " ",
            str(raw.get("corrected_sentence") or "").strip(),
        )

        if not explanation:
            first = entry["mistakes"][0]
            explanation = first["reason"]
        if not corrected:
            corrected = _apply_simple_replacements(original_sentence, entry["mistakes"])

        anchored.append(
            {
                "flagged_sentence": original_sentence,
                "simple_explanation": explanation,
                "corrected_sentence": corrected,
            }
        )
    return anchored


def _apply_simple_replacements(sentence: str, mistakes: list[dict[str, Any]]) -> str:
    """Safe fallback if Gemini omits corrected_sentence: apply suggested replacements only."""
    updated = sentence
    for m in mistakes:
        orig = m.get("original") or ""
        sugg = m.get("suggested_correction") or ""
        if orig and sugg and orig in updated:
            updated = updated.replace(orig, sugg, 1)
    return updated


def check_transcript_grammar(
    transcript: str,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Check spoken transcript grammar with language_tool_python + Gemini and cache results."""
    clean_transcript = (transcript or "").strip()
    if not clean_transcript:
        return {
            "transcript": "",
            "score": 0.0,
            "max_score": 100,
            "word_count": 0,
            "mistake_count": 0,
            "mistakes": [],
            "flagged_sentences": [],
            "cached": False,
        }

    key = _cache_key(clean_transcript)
    db_scope = _db_scope_key(db_path)

    # 1. Fast in-memory cache lookup
    with _CACHE_LOCK:
        mem_hit = _GRAMMAR_MEMORY_CACHE.get((db_scope, key))
    if mem_hit is not None:
        cached_copy = copy.deepcopy(mem_hit)
        cached_copy["cached"] = True
        return cached_copy

    # 2. Persistent SQLite cache lookup
    db_hit = get_cached_grammar(key, db_path=db_path)
    if db_hit is not None:
        with _CACHE_LOCK:
            _GRAMMAR_MEMORY_CACHE[(db_scope, key)] = copy.deepcopy(db_hit)
        cached_copy = copy.deepcopy(db_hit)
        cached_copy["cached"] = True
        return cached_copy

    # 3. Check transcript with language_tool_python (en-US)
    try:
        tool = _create_language_tool()
        raw_matches = tool.check(clean_transcript)
    except Exception as exc:
        raise GrammarServiceError(
            "Grammar checker is temporarily unavailable. Please try again in a moment."
        ) from exc

    sentence_spans = _split_sentence_spans(clean_transcript)
    mistakes: list[dict[str, Any]] = []
    flagged_by_sentence_idx: dict[int, dict[str, Any]] = {}

    for match in raw_matches:
        offset = int(getattr(match, "offset", 0) or 0)
        error_length = int(getattr(match, "error_length", 0) or 0)
        if 0 <= offset <= len(clean_transcript) and error_length > 0:
            original_text = clean_transcript[offset : offset + error_length]
        else:
            matched_attr = getattr(match, "matched_text", "")
            original_text = (
                str(matched_attr()) if callable(matched_attr) else str(matched_attr or "")
            )

        replacements = list(getattr(match, "replacements", None) or [])
        suggestion = str(replacements[0]) if replacements else ""

        if _is_ignored_spoken_match(match, original_text, suggestion):
            continue

        rule_id = str(getattr(match, "rule_id", "") or "")
        lt_category = str(getattr(match, "category", "") or "")
        message = str(getattr(match, "message", "") or "")

        category = _classify_category(
            rule_id=rule_id,
            lt_category=lt_category,
            message=message,
            original=original_text,
            suggestion=suggestion,
        )
        sent_idx, sent_text = _find_enclosing_sentence(
            offset, sentence_spans, clean_transcript
        )

        mistake_entry = {
            "original": original_text,
            "position": {
                "offset": offset,
                "length": error_length,
                "end": offset + error_length,
            },
            "suggested_correction": suggestion,
            "category": category,
            "reason": _to_one_line_reason(message),
            "sentence": sent_text,
            "rule_id": rule_id,
        }
        mistakes.append(mistake_entry)

        bucket = flagged_by_sentence_idx.setdefault(
            sent_idx, {"sentence": sent_text, "mistakes": []}
        )
        bucket["mistakes"].append(mistake_entry)

    # 4. Send ONLY flagged sentences to Gemini for simple explanation + 1 corrected sentence
    flagged_items = [
        flagged_by_sentence_idx[idx] for idx in sorted(flagged_by_sentence_idx)
    ]
    if flagged_items:
        system_instruction, user_prompt = _build_gemini_grammar_prompt(flagged_items)
        raw_reply = _call_gemini(
            contents=user_prompt,
            system_instruction=system_instruction,
            temperature=0.2,
            response_mime_type="application/json",
        )
        parsed_json = _parse_json_response(raw_reply)
        flagged_sentences_feedback = _anchor_ai_sentence_feedback(
            flagged_items, parsed_json
        )
    else:
        flagged_sentences_feedback = []

    words = re.findall(r"\b[\w']+\b", clean_transcript)
    word_count = len(words)
    score = calculate_grammar_score(word_count, mistakes)

    result: dict[str, Any] = {
        "transcript": clean_transcript,
        "score": score,
        "max_score": 100,
        "word_count": word_count,
        "mistake_count": len(mistakes),
        "mistakes": mistakes,
        "flagged_sentences": flagged_sentences_feedback,
        "cached": False,
    }

    # 5. Cache complete result in SQLite and memory
    save_cached_grammar(key, result, db_path=db_path)
    with _CACHE_LOCK:
        _GRAMMAR_MEMORY_CACHE[(db_scope, key)] = copy.deepcopy(result)

    return copy.deepcopy(result)
