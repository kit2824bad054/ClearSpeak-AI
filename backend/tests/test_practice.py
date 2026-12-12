import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException

import coach
import main


class TestPracticeModes(unittest.TestCase):
    def test_generate_practice_topic_parses_json_and_hints(self):
        captured = {}

        class FakeModels:
            def generate_content(self, *, model, contents, config):
                captured["prompt"] = contents
                captured["config"] = config
                return SimpleNamespace(
                    text=json.dumps(
                        {
                            "topic": "Tell me about a time you fixed a tough bug in a team project.",
                            "outline_hints": [
                                "Explain the situation briefly",
                                "Describe the action you took",
                                "Share the final result",
                            ],
                        }
                    )
                )

        class FakeClient:
            def __init__(self, api_key, **_kwargs):
                self.models = FakeModels()

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": "gemini-3.5-flash-lite"}
        ), patch.object(coach.genai, "Client", FakeClient):
            res = main.create_practice_topic(
                main.PracticeTopicRequest(mode="interview", duration_minutes=2)
            )

        self.assertEqual(res["mode"], "interview")
        self.assertEqual(res["duration_minutes"], 2)
        self.assertIn("tough bug", res["topic"])
        self.assertEqual(len(res["outline_hints"]), 3)
        self.assertIn("2 minute(s)", captured["prompt"])

    def test_evaluate_practice_answer_enforces_no_invented_facts_rule_and_clamps_scores(self):
        captured = {}

        class FakeModels:
            def generate_content(self, *, model, contents, config):
                captured["system_instruction"] = config.system_instruction
                captured["prompt"] = contents
                # Intentionally wrap JSON in markdown fences and give out-of-range score
                return SimpleNamespace(
                    text=(
                        "```json\n"
                        + json.dumps(
                            {
                                "relevance_score": 12,
                                "relevance_feedback": "You stayed on topic about your ClearSpeak AI project.",
                                "structure_score": 7,
                                "structure_feedback": "Good start; add a clearer closing summary.",
                                "improved_version": "Today I want to share my ClearSpeak AI project, which helps students practice speaking clearly.",
                            }
                        )
                        + "\n```"
                    )
                )

        class FakeClient:
            def __init__(self, api_key, **_kwargs):
                self.models = FakeModels()

        payload = main.PracticeEvaluateRequest(
            mode="presentation",
            topic="Present a project you built recently.",
            duration_minutes=1,
            transcript="Hello um today I want to like share my ClearSpeak AI project.",
            pace_wpm=135.0,
            filler_count=2,
            clarity_score=84.0,
        )

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": "gemini-3.5-flash-lite"}
        ), patch.object(coach.genai, "Client", FakeClient):
            res = main.evaluate_practice(payload)

        self.assertEqual(res["relevance_score"], 10)  # clamped from 12 -> 10
        self.assertEqual(res["structure_score"], 7)
        self.assertIn("ClearSpeak AI", res["improved_version"])
        self.assertIn("never invent", captured["system_instruction"].lower())

    def test_evaluate_empty_transcript_returns_400(self):
        payload = main.PracticeEvaluateRequest(
            mode="self_introduction",
            topic="Introduce yourself to a recruiter.",
            duration_minutes=1,
            transcript="   ",
        )
        with self.assertRaises(HTTPException) as ctx:
            main.evaluate_practice(payload)
        self.assertEqual(ctx.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
