import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from google.genai.errors import APIError

import coach
import main


def _sample_report() -> dict:
    return {
        "transcript": "Hello um everyone today I want to like explain my project.",
        "pace": {
            "word_count": 11,
            "duration_seconds": 5.2,
            "wpm": 126.9,
            "target_min": 130,
            "target_max": 160,
            "status": "too_slow",
        },
        "fillers": {
            "total_count": 2,
            "definite_count": 1,
            "possible_count": 1,
            "items": [
                {"word": "um", "timestamp": 0.6, "possible_filler": False},
                {"word": "like", "timestamp": 2.9, "possible_filler": True},
            ],
        },
        "pauses": {
            "threshold_seconds": 1.0,
            "count": 1,
            "total_pause_duration": 1.4,
            "items": [{"start": 1.2, "end": 2.6, "duration": 1.4}],
        },
        "volume_consistency": {
            "available": True,
            "consistency_score": 84.0,
            "status": "consistent",
        },
        "clarity": {
            "score": 78.5,
            "max_score": 100,
            "rating": "Good",
            "breakdown": {
                "pace_points": 28.4,
                "filler_points": 18.0,
                "pause_points": 15.3,
                "volume_points": 16.8,
            },
        },
    }


class TestSpeechCoach(unittest.TestCase):
    def test_missing_api_key_raises_config_error(self):
        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "", "GEMINI_MODEL": "gemini-3.8-flash"}, clear=False
        ):
            with self.assertRaises(coach.CoachConfigError):
                coach.ask_speech_coach("How can I improve?", _sample_report())

    def test_prompt_includes_report_numbers_and_coaching_rules(self):
        captured = {}

        class FakeModels:
            def generate_content(self, *, model, contents, config):
                captured["model"] = model
                captured["contents"] = contents
                captured["config"] = config
                return SimpleNamespace(
                    text="Your pace was 126.9 WPM. Try reading one paragraph aloud at 140 WPM."
                )

        class FakeClient:
            def __init__(self, api_key, **_kwargs):
                captured["api_key"] = api_key
                self.models = FakeModels()

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ,
            {"GEMINI_API_KEY": "test-key-123", "GEMINI_MODEL": "gemini-3.8-flash"},
            clear=False,
        ), patch.object(coach.genai, "Client", FakeClient):
            reply = coach.ask_speech_coach(
                question="Why is my pace low?",
                report=_sample_report(),
                history=[
                    {"role": "user", "content": "Hi coach"},
                    {"role": "assistant", "content": "Hello! Ask me about your report."},
                ],
            )

        self.assertIn("126.9 WPM", reply)
        self.assertEqual(captured["api_key"], "test-key-123")
        self.assertEqual(captured["model"], "gemini-3.8-flash")
        sys_inst = captured["config"].system_instruction
        self.assertIn("126.9 WPM", sys_inst)
        self.assertIn("78.5 / 100", sys_inst)
        self.assertIn('"um" at 0.6s', sys_inst)
        self.assertIn("cannot answer", sys_inst.lower())
        # 2 history messages + 1 new user question
        self.assertEqual(len(captured["contents"]), 3)
        self.assertEqual(captured["contents"][1].role, "model")

    def test_rate_limit_maps_to_429_in_chat_endpoint(self):
        rate_err = APIError(
            429,
            {"error": {"message": "Quota exceeded", "status": "RESOURCE_EXHAUSTED"}},
        )

        class FakeModels:
            def generate_content(self, **_kwargs):
                raise rate_err

        class FakeClient:
            def __init__(self, api_key, **_kwargs):
                self.models = FakeModels()

        payload = main.ChatRequest(
            question="How can I reduce fillers?",
            report=main.ChatReportContext(**_sample_report()),
            history=[],
        )

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "test-key-123"}, clear=False
        ), patch.object(coach.genai, "Client", FakeClient):
            with self.assertRaises(HTTPException) as ctx:
                main.chat_with_coach(payload, current_user={"id": 1})

        self.assertEqual(ctx.exception.status_code, 429)
        self.assertIn("rate limit", ctx.exception.detail.lower())

    def test_chat_endpoint_returns_only_reply(self):
        payload = main.ChatRequest(
            question="   How did I do?  ",
            report=main.ChatReportContext(**_sample_report()),
            history=[],
        )

        with patch.object(main, "ask_speech_coach", return_value="Nice work at 78.5/100!"):
            res = main.chat_with_coach(payload, current_user={"id": 1})

        self.assertEqual(res, {"reply": "Nice work at 78.5/100!"})

    def test_suggest_word_and_sentence_upgrades_enforces_no_invention(self):
        captured = {}

        class FakeModels:
            def generate_content(self, *, model, contents, config):
                captured["system_instruction"] = config.system_instruction
                captured["contents"] = contents
                return SimpleNamespace(
                    text="""{
                        "word_replacements": [
                            {
                                "before": "very good",
                                "after": "effective",
                                "reason": "More specific than 'very good'."
                            }
                        ],
                        "sentence_rewrite": {
                            "before": "Hello um everyone today I want to like explain my project.",
                            "after": "Hello everyone, today I will explain my project.",
                            "reason": "Removes fillers and states your topic directly."
                        }
                    }"""
                )

        class FakeClient:
            def __init__(self, api_key, **_kwargs):
                self.models = FakeModels()

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "test-key-123"}, clear=False
        ), patch.object(coach.genai, "Client", FakeClient):
            res = coach.suggest_word_and_sentence_upgrades(
                transcript="Hello um everyone today I want to like explain my project. It was very good.",
                fillers={"total_count": 2},
                clarity_score=78.5,
                pace_wpm=126.9,
            )

        sys_inst = captured["system_instruction"].lower()
        self.assertIn("never invent", sys_inst)
        self.assertEqual(len(res["word_replacements"]), 1)
        self.assertEqual(res["word_replacements"][0]["before"], "very good")
        self.assertEqual(res["word_replacements"][0]["after"], "effective")
        self.assertIsNotNone(res["sentence_rewrite"])
        self.assertEqual(
            res["sentence_rewrite"]["after"],
            "Hello everyone, today I will explain my project.",
        )

    def test_suggest_coach_upgrades_endpoint_validation_and_success(self):
        with self.assertRaises(HTTPException) as ctx:
            main.suggest_coach_upgrades(
                main.CoachSuggestionsRequest(transcript="   "),
                current_user={"id": 1},
            )
        self.assertEqual(ctx.exception.status_code, 400)

        fake_upgrades = {
            "word_replacements": [
                {"before": "stuff", "after": "tasks", "reason": "Clearer noun."}
            ],
            "sentence_rewrite": {
                "before": "I did some stuff yesterday.",
                "after": "I completed those tasks yesterday.",
                "reason": "Direct and specific.",
            },
        }
        with patch.object(
            main, "suggest_word_and_sentence_upgrades", return_value=fake_upgrades
        ):
            out = main.suggest_coach_upgrades(
                main.CoachSuggestionsRequest(
                    transcript="I did some stuff yesterday.",
                    clarity_score=80.0,
                    pace_wpm=140.0,
                ),
                current_user={"id": 1},
            )
        self.assertEqual(out, fake_upgrades)

    def test_debate_argument_and_scoring_stay_under_80_words(self):
        long_text = "word " * 120

        class FakeModelsArg:
            def generate_content(self, **_kwargs):
                return SimpleNamespace(
                    text=json_str_arg
                )

        import json
        json_str_arg = json.dumps(
            {
                "topic": "Should college homework be optional?",
                "ai_stance": "For",
                "user_stance": "Against",
                "ai_argument": long_text.strip(),
            }
        )

        class FakeClientArg:
            def __init__(self, api_key, **_kwargs):
                self.models = FakeModelsArg()

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "test-key-123"}, clear=False
        ), patch.object(coach.genai, "Client", FakeClientArg):
            arg_res = coach.generate_debate_argument("Should college homework be optional?")

        self.assertLess(len(arg_res["ai_argument"].split()), 80)

        json_str_score = json.dumps(
            {
                "structure_score": 14,
                "clarity_score": 8,
                "persuasiveness_score": 0,
                "feedback": ("good point " * 35).strip(),
                "tip": ("speak clearly " * 25).strip(),
            }
        )

        class FakeModelsScore:
            def generate_content(self, **_kwargs):
                return SimpleNamespace(text=json_str_score)

        class FakeClientScore:
            def __init__(self, api_key, **_kwargs):
                self.models = FakeModelsScore()

        with patch.object(coach, "load_dotenv"), patch.dict(
            os.environ, {"GEMINI_API_KEY": "test-key-123"}, clear=False
        ), patch.object(coach.genai, "Client", FakeClientScore):
            score_res = coach.score_debate_rebuttal(
                topic="Should college homework be optional?",
                ai_argument=arg_res["ai_argument"],
                user_transcript="Homework helps students practice concepts outside class.",
            )

        self.assertEqual(score_res["structure_score"], 10)
        self.assertEqual(score_res["clarity_score"], 8)
        self.assertEqual(score_res["persuasiveness_score"], 1)
        combined_words = (score_res["feedback"] + " " + score_res["tip"]).split()
        self.assertLess(len(combined_words), 80)

        with self.assertRaises(HTTPException) as ctx:
            main.evaluate_debate_rebuttal(
                main.DebateEvaluateRequest(
                    topic="Test?",
                    ai_argument="Short argument.",
                    transcript="   ",
                ),
                current_user={"id": 1},
            )
        self.assertEqual(ctx.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
