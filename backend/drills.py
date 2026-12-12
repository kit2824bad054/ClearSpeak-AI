"""Personalized speaking drills, tongue twisters, and breathing warm-ups."""

from __future__ import annotations

from typing import Any

TONGUE_TWISTERS: list[dict[str, Any]] = [
    {
        "id": "twister_1",
        "title": "Crisp Consonants & Pacing",
        "text": "Red lorry, yellow lorry, really reliable lorry.",
        "focus": "L / R clarity & steady rhythm",
        "difficulty": "Beginner",
        "repetitions": 3,
        "tip": "Touch the tip of your tongue cleanly to the ridge behind your upper teeth on each 'L'.",
    },
    {
        "id": "twister_2",
        "title": "Sharp Plosive Control",
        "text": "Peter Piper picked a peck of pickled peppers with precision.",
        "focus": "P / B lip crispness",
        "difficulty": "Intermediate",
        "repetitions": 3,
        "tip": "Avoid rushing — aim for an even beat rather than maximum speed.",
    },
    {
        "id": "twister_3",
        "title": "Sibilant & Jaw Relaxation",
        "text": "She sells seashells by the seashore; the shells she sells are surely seashells.",
        "focus": "S / SH articulation",
        "difficulty": "Intermediate",
        "repetitions": 2,
        "tip": "Slow down between 'seashore' and 'the shells' so words never slur together.",
    },
    {
        "id": "twister_4",
        "title": "Distinct Ending Sounds",
        "text": "Crisp crusts crackle cleanly across cold cobblestones.",
        "focus": "Hard K / T word endings",
        "difficulty": "Advanced",
        "repetitions": 3,
        "tip": "Pronounce the final 't' and 's' sounds lightly without dropping your voice.",
    },
    {
        "id": "twister_5",
        "title": "Syllable Separation",
        "text": "Unique New York, you know you need unique New York.",
        "focus": "Vowel precision & tempo",
        "difficulty": "Beginner",
        "repetitions": 4,
        "tip": "Insert a micro-pause before repeating so every syllable stays crisp.",
    },
]

BREATHING_WARMUPS: list[dict[str, Any]] = [
    {
        "id": "box_breath",
        "title": "4-4-4-4 Box Breathing",
        "goal": "Calms pre-speaking nerves and steadies your starting pace.",
        "duration_seconds": 64,
        "cycles": 4,
        "phases": [
            {"label": "Inhale through nose", "seconds": 4},
            {"label": "Hold gently", "seconds": 4},
            {"label": "Exhale smoothly", "seconds": 4},
            {"label": "Rest empty", "seconds": 4},
        ],
    },
    {
        "id": "hiss_control",
        "title": "Diaphragmatic Hiss Control",
        "goal": "Builds breath support so your volume stays consistent to the end of each sentence.",
        "duration_seconds": 60,
        "cycles": 4,
        "phases": [
            {"label": "Deep belly inhale", "seconds": 4},
            {"label": "Hold briefly", "seconds": 2},
            {"label": "Steady 'ssss' exhale", "seconds": 9},
        ],
    },
    {
        "id": "calm_478",
        "title": "4-7-8 Vocal Reset",
        "goal": "Relaxes jaw and throat tension to improve vocal pitch variety.",
        "duration_seconds": 57,
        "cycles": 3,
        "phases": [
            {"label": "Quiet inhale", "seconds": 4},
            {"label": "Hold breath", "seconds": 7},
            {"label": "Slow sigh exhale", "seconds": 8},
        ],
    },
]

_DRILL_TEMPLATES: dict[str, dict[str, Any]] = {
    "pace": {
        "area_label": "Speaking Pace (130-160 WPM)",
        "title": "Metronome Phrasing Drill",
        "duration_minutes": 2,
        "steps": [
            "Pick a 3-sentence paragraph and breathe out gently before starting.",
            "Speak at a steady conversational rhythm, pausing 0.4s at every comma or period.",
            "Aim for 145 WPM so listeners absorb every key point effortlessly.",
        ],
        "practice_prompt": "Explain what your favorite project does in 45 seconds without rushing endings.",
    },
    "fillers": {
        "area_label": "Filler Word Reduction",
        "title": "Silent Pause Swap Drill",
        "duration_minutes": 2,
        "steps": [
            "Outline 3 mental bullet points before pressing record.",
            "Whenever you feel an 'um', 'uh', or 'like' coming, close your lips silently for half a second.",
            "Restart on the next clear verb or noun instead of bridging with a filler.",
        ],
        "practice_prompt": "Walk through how you solved a tricky bug recently — swap every filler for a clean pause.",
    },
    "pauses": {
        "area_label": "Smooth Transitions & Pauses",
        "title": "3-Bullet Bridge Drill",
        "duration_minutes": 2,
        "steps": [
            "Jot down 3 short keywords (Context -> Action -> Result) before speaking.",
            "Speak one crisp sentence per keyword so there are no >1s hesitations.",
            "Keep your eyes on the next keyword while finishing the current sentence.",
        ],
        "practice_prompt": "Describe your ideal weekend plan using First, Next, and Finally.",
    },
    "volume": {
        "area_label": "Volume Consistency",
        "title": "Anchor-to-End Projection Drill",
        "duration_minutes": 1,
        "steps": [
            "Keep your distance from the microphone steady (~15-20 cm).",
            "Take a belly breath before each sentence and support the final 3 words equally.",
            "Watch the live volume meter stay inside the steady mid-band without trailing off.",
        ],
        "practice_prompt": "Read an announcement aloud as if addressing a small classroom cleanly.",
    },
    "expressiveness": {
        "area_label": "Vocal Expressiveness (Pitch)",
        "title": "Headline Contrast Drill",
        "duration_minutes": 2,
        "steps": [
            "Underline 2 key words per sentence to emphasize with slightly higher pitch.",
            "Contrast excitement ('amazing', 'breakthrough') with calm grounded takeaways.",
            "Avoid ending every sentence on the exact same flat note.",
        ],
        "practice_prompt": "Pitch why a friend should watch your favorite movie or try a hobby you love.",
    },
}


def recommend_weakest_area_drill(attempts: list[dict[str, Any]]) -> dict[str, Any]:
    """Choose a daily 'your weakest area' exercise from the user's last 5 attempts."""
    recent = list(attempts[:5])
    if not recent:
        return {
            "weakest_area": "starter",
            "area_label": "Baseline Calibration",
            "reason": "Complete at least 1 recording so ClearSpeak can pinpoint your weakest area from your last 5 attempts.",
            "analyzed_count": 0,
            "averages": {},
            **_DRILL_TEMPLATES["pace"],
            "title": "Starter Warm-Up: 30-Second Baseline",
        }

    pace_ratios: list[float] = []
    filler_ratios: list[float] = []
    pause_ratios: list[float] = []
    volume_ratios: list[float] = []
    pitch_ratios: list[float] = []

    wpms: list[float] = []
    fillers_list: list[int] = []
    clarity_list: list[float] = []

    for att in recent:
        analysis = att.get("analysis") or {}
        breakdown = (analysis.get("clarity") or {}).get("breakdown") or {}

        wpms.append(float(att.get("wpm") or 0.0))
        fillers_list.append(int(att.get("filler_count") or 0))
        clarity_list.append(float(att.get("clarity_score") or 0.0))

        if breakdown.get("pace_points") is not None:
            pace_ratios.append(float(breakdown["pace_points"]) / 30.0)
        if breakdown.get("filler_points") is not None:
            filler_ratios.append(float(breakdown["filler_points"]) / 30.0)
        if breakdown.get("pause_points") is not None:
            pause_ratios.append(float(breakdown["pause_points"]) / 20.0)
        if breakdown.get("volume_points") is not None:
            volume_ratios.append(float(breakdown["volume_points"]) / 20.0)

        pitch = analysis.get("pitch_expressiveness") or {}
        if pitch.get("available") and pitch.get("expressiveness_score") is not None:
            pitch_ratios.append(float(pitch["expressiveness_score"]) / 100.0)

    area_scores: dict[str, float] = {}
    if pace_ratios:
        area_scores["pace"] = sum(pace_ratios) / len(pace_ratios)
    if filler_ratios:
        area_scores["fillers"] = sum(filler_ratios) / len(filler_ratios)
    if pause_ratios:
        area_scores["pauses"] = sum(pause_ratios) / len(pause_ratios)
    if volume_ratios:
        area_scores["volume"] = sum(volume_ratios) / len(volume_ratios)
    if pitch_ratios:
        area_scores["expressiveness"] = sum(pitch_ratios) / len(pitch_ratios)

    weakest_area = (
        min(area_scores, key=lambda k: area_scores[k])
        if area_scores
        else "pace"
    )
    weakest_pct = round((area_scores.get(weakest_area, 0.0)) * 100.0, 1)

    avg_wpm = round(sum(wpms) / len(wpms), 1)
    avg_fillers = round(sum(fillers_list) / len(fillers_list), 1)
    avg_clarity = round(sum(clarity_list) / len(clarity_list), 1)

    template = _DRILL_TEMPLATES[weakest_area]
    reason_map = {
        "pace": f"Over your last {len(recent)} session(s), pace averaged {avg_wpm} WPM ({weakest_pct}% of target score).",
        "fillers": f"Over your last {len(recent)} session(s), fillers averaged {avg_fillers} per clip ({weakest_pct}% of filler score).",
        "pauses": f"Over your last {len(recent)} session(s), pause control was your lowest pillar ({weakest_pct}%).",
        "volume": f"Over your last {len(recent)} session(s), volume consistency scored lowest ({weakest_pct}%).",
        "expressiveness": f"Over your last {len(recent)} session(s), vocal pitch variety scored lowest ({weakest_pct}/100).",
    }

    return {
        "weakest_area": weakest_area,
        "weakest_score_percent": weakest_pct,
        "analyzed_count": len(recent),
        "reason": reason_map[weakest_area],
        "averages": {
            "clarity": avg_clarity,
            "wpm": avg_wpm,
            "fillers": avg_fillers,
        },
        **template,
    }


def build_drills_payload(attempts: list[dict[str, Any]]) -> dict[str, Any]:
    """Return full Drills page payload including weakest-area recommendation."""
    weakest_drill = recommend_weakest_area_drill(attempts)
    return {
        "weakest_area_drill": weakest_drill,
        "tongue_twisters": TONGUE_TWISTERS,
        "breathing_warmups": BREATHING_WARMUPS,
    }
