import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import soundfile as sf

from analyzer import (
    analyze_pitch_expressiveness,
    analyze_speech,
    analyze_speech_json,
    analyze_volume_consistency,
    calculate_wpm,
    compare_attempts,
    compare_script,
    detect_fillers,
    detect_pauses,
)
import database
import main
from fastapi import HTTPException


def _make_words(word_list: list[str], step: float = 0.4, gap: float = 0.05) -> list[dict]:
    """Helper to build evenly timed word tokens."""
    tokens = []
    current = 0.0
    for text in word_list:
        start = round(current, 3)
        end = round(current + step - gap, 3)
        tokens.append({"word": text, "start": start, "end": end})
        current += step
    return tokens


def _make_sine_wave(
    duration_sec: float = 2.0,
    sr: int = 16000,
    amplitude: float = 0.5,
    freq: float = 440.0,
) -> np.ndarray:
    t = np.linspace(0, duration_sec, int(sr * duration_sec), endpoint=False)
    return (amplitude * np.sin(2 * np.pi * freq * t)).astype(np.float32)


class TestAnalyzerWPM(unittest.TestCase):
    def test_optimal_wpm_between_130_and_160(self):
        # 145 words over 60 seconds -> 145.0 WPM ("optimal")
        words = _make_words(["hello"] * 145, step=60.0 / 145, gap=0.02)
        result = analyze_speech({"segments": [{"start": 0.0, "end": 60.0, "words": words}], "duration": 60.0})
        self.assertEqual(result["pace"]["word_count"], 145)
        self.assertEqual(result["pace"]["wpm"], 145.0)
        self.assertEqual(result["pace"]["status"], "optimal")
        self.assertEqual(result["pace"]["target_min"], 130)
        self.assertEqual(result["pace"]["target_max"], 160)

    def test_too_slow_and_too_fast_wpm(self):
        slow_words = _make_words(["test"] * 45, step=0.5, gap=0.05)
        slow_pace = calculate_wpm(slow_words, duration_seconds=30.0)
        self.assertEqual(slow_pace["wpm"], 90.0)
        self.assertEqual(slow_pace["status"], "too_slow")

        fast_words = _make_words(["test"] * 100, step=0.25, gap=0.02)
        fast_pace = calculate_wpm(fast_words, duration_seconds=30.0)
        self.assertEqual(fast_pace["wpm"], 200.0)
        self.assertEqual(fast_pace["status"], "too_fast")

    def test_empty_transcript(self):
        result = analyze_speech({"segments": [], "duration": 0.0})
        self.assertEqual(result["pace"]["word_count"], 0)
        self.assertEqual(result["pace"]["wpm"], 0.0)
        self.assertEqual(result["pace"]["status"], "no_speech")
        self.assertEqual(result["clarity"]["score"], 0.0)


class TestFillerDetection(unittest.TestCase):
    def test_detects_definite_and_possible_fillers_with_timestamps(self):
        raw_words = [
            {"word": " Um,", "start": 0.2, "end": 0.5},
            {"word": "today", "start": 0.6, "end": 0.9},
            {"word": "I", "start": 1.0, "end": 1.1},
            {"word": "uh...", "start": 1.2, "end": 1.5},
            {"word": "like", "start": 1.6, "end": 1.8},
            {"word": "really", "start": 1.9, "end": 2.2},
            {"word": "you", "start": 2.3, "end": 2.5},
            {"word": "know,", "start": 2.55, "end": 2.8},
            {"word": "basically", "start": 3.0, "end": 3.4},
            {"word": "Actually!", "start": 3.5, "end": 3.9},
            {"word": "succeeded.", "start": 4.0, "end": 4.5},
        ]
        # Clean words via analyze_speech pipeline
        result = analyze_speech({"segments": [{"start": 0.0, "end": 5.0, "words": raw_words}], "duration": 5.0})
        fillers = result["fillers"]

        self.assertEqual(fillers["total_count"], 6)
        self.assertEqual(fillers["definite_count"], 4)  # um, uh, you know, basically
        self.assertEqual(fillers["possible_count"], 2)  # like, actually

        expected = [
            ("um", 0.2, False),
            ("uh", 1.2, False),
            ("like", 1.6, True),
            ("you know", 2.3, False),
            ("basically", 3.0, False),
            ("actually", 3.5, True),
        ]
        for item, (word, ts, is_possible) in zip(fillers["items"], expected):
            self.assertEqual(item["word"], word)
            self.assertEqual(item["timestamp"], ts)
            self.assertEqual(item["possible_filler"], is_possible)

    def test_ignores_non_filler_words(self):
        words = [
            {"word": "you", "clean_word": "you", "start": 0.0, "end": 0.2},
            {"word": "can", "clean_word": "can", "start": 0.3, "end": 0.5},
            {"word": "know", "clean_word": "know", "start": 0.6, "end": 0.8},
        ]
        fillers = detect_fillers(words)
        self.assertEqual(fillers["total_count"], 0)


class TestPauseDetection(unittest.TestCase):
    def test_detects_pauses_strictly_longer_than_one_second(self):
        words = [
            {"word": "First", "clean_word": "first", "start": 0.0, "end": 0.5},
            # 1.0s gap -> NOT strictly > 1.0s
            {"word": "second", "clean_word": "second", "start": 1.5, "end": 2.0},
            # 1.45s gap -> SHOULD be detected
            {"word": "third", "clean_word": "third", "start": 3.45, "end": 3.9},
            # 2.1s gap -> SHOULD be detected
            {"word": "fourth", "clean_word": "fourth", "start": 6.0, "end": 6.5},
        ]
        pauses = detect_pauses(words)
        self.assertEqual(pauses["count"], 2)
        self.assertEqual(pauses["items"][0], {"start": 2.0, "end": 3.45, "duration": 1.45})
        self.assertEqual(pauses["items"][1], {"start": 3.9, "end": 6.0, "duration": 2.1})
        self.assertEqual(pauses["total_pause_duration"], 3.55)


class TestVolumeConsistency(unittest.TestCase):
    def test_steady_audio_scores_high_and_fluctuating_scores_lower(self):
        sr = 16000
        steady = _make_sine_wave(duration_sec=2.0, sr=sr, amplitude=0.5)
        loud = _make_sine_wave(duration_sec=1.0, sr=sr, amplitude=0.9)
        quiet = _make_sine_wave(duration_sec=1.0, sr=sr, amplitude=0.08)
        fluctuating = np.concatenate([loud, quiet])

        steady_metrics, duration_steady = analyze_volume_consistency(audio_data=(steady, sr))
        fluct_metrics, duration_fluct = analyze_volume_consistency(audio_data=(fluctuating, sr))

        self.assertTrue(steady_metrics["available"])
        self.assertAlmostEqual(duration_steady, 2.0, places=2)
        self.assertAlmostEqual(duration_fluct, 2.0, places=2)
        self.assertGreaterEqual(steady_metrics["consistency_score"], 90.0)
        self.assertEqual(steady_metrics["status"], "consistent")
        self.assertLess(fluct_metrics["consistency_score"], steady_metrics["consistency_score"])

    def test_silent_audio_does_not_crash(self):
        sr = 16000
        silence = np.zeros(sr, dtype=np.float32)
        metrics, duration = analyze_volume_consistency(audio_data=(silence, sr))
        self.assertTrue(metrics["available"])
        self.assertEqual(metrics["consistency_score"], 0.0)
        self.assertEqual(metrics["status"], "silent")
        self.assertAlmostEqual(duration, 1.0, places=2)

    def test_loads_real_wav_file(self):
        sr = 16000
        audio = _make_sine_wave(duration_sec=1.5, sr=sr, amplitude=0.4)
        with tempfile.TemporaryDirectory() as tmpdir:
            wav_path = Path(tmpdir) / "sample.wav"
            sf.write(wav_path, audio, sr)
            metrics, duration = analyze_volume_consistency(audio_path=wav_path)
            self.assertTrue(metrics["available"])
            self.assertAlmostEqual(duration, 1.5, places=2)
            self.assertGreaterEqual(metrics["consistency_score"], 90.0)


class TestClarityScoreAndJsonOutput(unittest.TestCase):
    def test_ideal_speech_gets_high_clarity_score(self):
        sr = 16000
        # 150 words in 60s (150 WPM), 0 fillers, 0 long pauses, steady volume
        words = _make_words(["clear"] * 150, step=60.0 / 150, gap=0.02)
        steady_audio = _make_sine_wave(duration_sec=2.0, sr=sr, amplitude=0.5)

        result = analyze_speech(
            transcript={"segments": [{"start": 0.0, "end": 60.0, "words": words}], "duration": 60.0},
            audio_data=(steady_audio, sr),
        )
        self.assertGreaterEqual(result["clarity"]["score"], 95.0)
        self.assertLessEqual(result["clarity"]["score"], 100.0)
        self.assertEqual(result["clarity"]["rating"], "Excellent")

    def test_noisy_filler_heavy_speech_scores_lower(self):
        sr = 16000
        loud = _make_sine_wave(duration_sec=1.0, sr=sr, amplitude=0.9)
        quiet = _make_sine_wave(duration_sec=1.0, sr=sr, amplitude=0.05)
        fluctuating = np.concatenate([loud, quiet])

        # Slow pace + fillers + long pauses
        words = [
            {"word": "um", "start": 0.0, "end": 0.4},
            {"word": "hello", "start": 2.0, "end": 2.4},
            {"word": "uh", "start": 4.0, "end": 4.4},
            {"word": "world", "start": 6.0, "end": 6.4},
        ]
        result = analyze_speech(
            transcript={"segments": [{"start": 0.0, "end": 10.0, "words": words}], "duration": 10.0},
            audio_data=(fluctuating, sr),
        )
        self.assertGreaterEqual(result["clarity"]["score"], 0.0)
        self.assertLess(result["clarity"]["score"], 50.0)
        self.assertEqual(result["clarity"]["rating"], "Needs Practice")

    def test_json_serialization_and_faster_whisper_objects(self):
        # Simulate faster-whisper Segment & Word attribute objects
        fake_segments = [
            SimpleNamespace(
                start=0.0,
                end=2.0,
                text="Hello like world",
                words=[
                    SimpleNamespace(word=" Hello", start=0.0, end=0.5),
                    SimpleNamespace(word=" like", start=0.6, end=0.9),
                    SimpleNamespace(word=" world", start=1.0, end=1.5),
                ],
            )
        ]
        json_str = analyze_speech_json({"segments": fake_segments, "duration": 2.0})
        parsed = json.loads(json_str)

        self.assertIn("pace", parsed)
        self.assertIn("fillers", parsed)
        self.assertIn("pauses", parsed)
        self.assertIn("volume_consistency", parsed)
        self.assertIn("pitch_expressiveness", parsed)
        self.assertIn("clarity", parsed)
        self.assertEqual(parsed["fillers"]["possible_count"], 1)
        self.assertTrue(parsed["fillers"]["items"][0]["possible_filler"])


class TestPitchExpressiveness(unittest.TestCase):
    def test_constant_pitch_detected_as_monotone(self):
        sr = 16000
        flat_tone = _make_sine_wave(duration_sec=2.0, sr=sr, amplitude=0.45, freq=180.0)
        pitch = analyze_pitch_expressiveness(audio_data=(flat_tone, sr))

        self.assertTrue(pitch["available"])
        self.assertTrue(pitch["is_monotone"])
        self.assertEqual(pitch["status"], "monotone")
        self.assertLess(pitch["expressiveness_score"], 35.0)
        self.assertAlmostEqual(pitch["mean_pitch_hz"], 180.0, delta=10.0)

    def test_varied_pitch_scores_high_expressiveness(self):
        sr = 16000
        varied = np.concatenate(
            [
                _make_sine_wave(duration_sec=0.5, sr=sr, amplitude=0.45, freq=120.0),
                _make_sine_wave(duration_sec=0.5, sr=sr, amplitude=0.45, freq=185.0),
                _make_sine_wave(duration_sec=0.5, sr=sr, amplitude=0.45, freq=250.0),
                _make_sine_wave(duration_sec=0.5, sr=sr, amplitude=0.45, freq=150.0),
                _make_sine_wave(duration_sec=0.5, sr=sr, amplitude=0.45, freq=270.0),
            ]
        )
        pitch = analyze_pitch_expressiveness(audio_data=(varied, sr))

        self.assertTrue(pitch["available"])
        self.assertFalse(pitch["is_monotone"])
        self.assertEqual(pitch["status"], "expressive")
        self.assertGreaterEqual(pitch["expressiveness_score"], 65.0)
        self.assertLessEqual(pitch["expressiveness_score"], 100.0)
        self.assertGreater(pitch["pitch_range_hz"], 80.0)

    def test_silent_and_no_audio_pitch_handled_cleanly(self):
        sr = 16000
        silent = np.zeros(sr, dtype=np.float32)
        silent_pitch = analyze_pitch_expressiveness(audio_data=(silent, sr))
        self.assertTrue(silent_pitch["available"])
        self.assertEqual(silent_pitch["status"], "silent")
        self.assertEqual(silent_pitch["expressiveness_score"], 0.0)

        no_audio = analyze_pitch_expressiveness()
        self.assertFalse(no_audio["available"])
        self.assertEqual(no_audio["status"], "no_audio")


class TestCompareAttempts(unittest.TestCase):
    def test_compare_attempts_computes_improvement_percentages(self):
        attempt_a = {
            "id": 1,
            "created_at": "2026-12-10T10:00:00+00:00",
            "clarity_score": 60.0,
            "wpm": 100.0,
            "filler_count": 8,
            "analysis": {
                "pace": {"wpm": 100.0},
                "fillers": {"total_count": 8},
                "pauses": {"count": 4},
                "clarity": {"score": 60.0},
                "pitch_expressiveness": {"available": True, "expressiveness_score": 40.0},
            },
        }
        attempt_b = {
            "id": 2,
            "created_at": "2026-12-11T10:00:00+00:00",
            "clarity_score": 80.0,
            "wpm": 145.0,
            "filler_count": 2,
            "analysis": {
                "pace": {"wpm": 145.0},
                "fillers": {"total_count": 2},
                "pauses": {"count": 1},
                "clarity": {"score": 80.0},
                "pitch_expressiveness": {"available": True, "expressiveness_score": 80.0},
            },
        }

        diff = compare_attempts(attempt_a, attempt_b)
        metrics = diff["metrics"]

        self.assertEqual(metrics["clarity_score"]["improvement_percent"], 33.3)
        self.assertTrue(metrics["clarity_score"]["improved"])
        self.assertEqual(metrics["filler_count"]["improvement_percent"], 75.0)
        self.assertTrue(metrics["filler_count"]["improved"])
        self.assertEqual(metrics["pause_count"]["improvement_percent"], 75.0)
        self.assertEqual(metrics["wpm"]["improvement_percent"], 100.0)
        self.assertTrue(metrics["wpm"]["improved"])
        self.assertEqual(metrics["expressiveness_score"]["improvement_percent"], 100.0)
        self.assertTrue(metrics["expressiveness_score"]["improved"])

    def test_history_compare_endpoint_enforces_user_ownership(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "cmp.db"
            a1 = database.save_attempt(
                "First",
                analyze_speech({"segments": [], "duration": 0.0}),
                user_id=1,
                db_path=db_path,
            )
            a2 = database.save_attempt(
                "Second",
                analyze_speech({"segments": [], "duration": 0.0}),
                user_id=2,
                db_path=db_path,
            )
            user1 = {"id": 1, "name": "U1", "email": "u1@example.com"}

            with unittest.mock.patch.object(database, "get_db_path", return_value=db_path):
                with self.assertRaises(HTTPException) as ctx:
                    main.compare_history_attempts(
                        baseline_id=a1["id"],
                        current_id=a2["id"],
                        current_user=user1,
                    )
                self.assertEqual(ctx.exception.status_code, 404)


class TestScriptComparison(unittest.TestCase):
    def test_exact_match_scores_100_percent(self):
        res = compare_script(
            "Hello team, welcome to ClearSpeak AI.",
            "Hello team welcome to ClearSpeak AI",
        )
        self.assertEqual(res["accuracy_percent"], 100.0)
        self.assertEqual(res["missed_count"], 0)
        self.assertEqual(res["added_count"], 0)
        self.assertEqual(res["changed_count"], 0)

    def test_detects_missed_added_and_changed_words(self):
        script = "Hello team today we launch ClearSpeak"
        spoken = "Hello friends today um we quickly launch"
        res = compare_script(script, spoken)

        self.assertEqual(res["missed_words"], ["ClearSpeak"])
        self.assertEqual(res["added_words"], ["um", "quickly"])
        self.assertEqual(
            res["changed_words"], [{"expected": "team", "actual": "friends"}]
        )
        self.assertEqual(res["matched_count"], 4)
        self.assertLess(res["accuracy_percent"], 100.0)

    def test_script_diff_endpoint_returns_comparison_json(self):
        payload = main.ScriptDiffRequest(
            script="We build reliable voice tools",
            transcript="We build um reliable tools",
        )
        user = {"id": 1, "name": "Test", "email": "test@example.com"}
        out = main.analyze_script_diff(payload, current_user=user)
        self.assertEqual(out["missed_words"], ["voice"])
        self.assertEqual(out["added_words"], ["um"])
        self.assertEqual(out["changed_words"], [])


if __name__ == "__main__":
    unittest.main()
