import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import soundfile as sf
from fastapi import HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import Headers

import main
import database
import transcriber


REAL_SUBPROCESS_RUN = subprocess.run


def _make_fake_ffmpeg(duration_sec: float, amplitude: float, captured_cmds: list | None = None):
    def fake_run(cmd, **kwargs):
        if isinstance(cmd, list) and cmd and cmd[0] == "ffmpeg":
            if captured_cmds is not None:
                captured_cmds.append(cmd)
            out_wav = Path(cmd[-1])
            _write_wav(out_wav, duration_sec=duration_sec, amplitude=amplitude)
            return SimpleNamespace(returncode=0, stderr="")
        return REAL_SUBPROCESS_RUN(cmd, **kwargs)

    return fake_run


def _make_upload_file(
    data: bytes,
    filename: str = "recording.webm",
    content_type: str = "audio/webm",
) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(data),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def _write_wav(path: Path, duration_sec: float = 2.0, amplitude: float = 0.5, sr: int = 16000) -> None:
    t = np.linspace(0, duration_sec, int(sr * duration_sec), endpoint=False)
    y = (amplitude * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
    sf.write(str(path), y, sr)


class TestTranscriber(unittest.TestCase):
    def test_transcribe_audio_formats_segments_and_words(self):
        fake_segments = [
            SimpleNamespace(
                start=0.0,
                end=1.8,
                text=" Hello um world",
                words=[
                    SimpleNamespace(word=" Hello", start=0.0, end=0.5),
                    SimpleNamespace(word=" um", start=0.6, end=0.9),
                    SimpleNamespace(word=" world", start=1.0, end=1.5),
                ],
            )
        ]
        fake_info = SimpleNamespace(language="en", duration=2.0)

        with patch.object(transcriber, "get_whisper_model") as mock_get_model:
            mock_model = mock_get_model.return_value
            mock_model.transcribe.return_value = (iter(fake_segments), fake_info)

            result = transcriber.transcribe_audio("dummy.wav", model_size="tiny")

        mock_model.transcribe.assert_called_once_with("dummy.wav", word_timestamps=True)
        self.assertEqual(result["text"], "Hello um world")
        self.assertEqual(result["language"], "en")
        self.assertEqual(result["duration"], 2.0)
        self.assertEqual(len(result["segments"]), 1)
        self.assertEqual(len(result["segments"][0]["words"]), 3)

    def test_transcribe_audio_with_real_wav_file_decodes_to_float32_array(self):
        fake_segments = [SimpleNamespace(start=0.0, end=1.0, text="Test", words=[])]
        fake_info = SimpleNamespace(language="en", duration=1.0)

        with tempfile.TemporaryDirectory() as tmp_dir:
            wav_path = Path(tmp_dir) / "sample.wav"
            _write_wav(wav_path, duration_sec=1.0, amplitude=0.25)

            with patch.object(transcriber, "get_whisper_model") as mock_get_model:
                mock_model = mock_get_model.return_value
                mock_model.transcribe.return_value = (iter(fake_segments), fake_info)

                result = transcriber.transcribe_audio(wav_path, model_size="tiny")

        args, kwargs = mock_model.transcribe.call_args
        self.assertIsInstance(args[0], np.ndarray)
        self.assertEqual(args[0].dtype, np.float32)
        self.assertEqual(args[0].ndim, 1)
        self.assertEqual(kwargs, {"word_timestamps": True})
        self.assertEqual(result["text"], "Test")

    def test_transcribe_audio_forwards_explicit_language_to_whisper(self):
        fake_segments = [SimpleNamespace(start=0.0, end=1.0, text="Vanakkam", words=[])]
        fake_info = SimpleNamespace(language="ta", duration=1.0)

        with patch.object(transcriber, "get_whisper_model") as mock_get_model:
            mock_model = mock_get_model.return_value
            mock_model.transcribe.return_value = (iter(fake_segments), fake_info)

            result = transcriber.transcribe_audio("dummy.wav", language="ta")

        mock_model.transcribe.assert_called_once_with(
            "dummy.wav", word_timestamps=True, language="ta"
        )
        self.assertEqual(result["language"], "ta")


TEST_USER = {
    "id": 1,
    "name": "Test User",
    "email": "test@example.com",
    "created_at": "2026-12-12T00:00:00+00:00",
}


class TestAnalyzeEndpoint(unittest.TestCase):
    def test_cors_allows_frontend_origin(self):
        cors_middlewares = [m for m in main.app.user_middleware if m.cls is CORSMiddleware]
        self.assertEqual(len(cors_middlewares), 1)
        allow_origins = cors_middlewares[0].kwargs["allow_origins"]
        self.assertIn("http://localhost:5173", allow_origins)
        self.assertIn("http://127.0.0.1:5173", allow_origins)

    def test_rejects_empty_file_with_clear_error(self):
        upload = _make_upload_file(b"")
        with self.assertRaises(HTTPException) as ctx:
            main.analyze_audio(upload, current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("empty", ctx.exception.detail.lower())

    def test_rejects_unsupported_content_type(self):
        upload = _make_upload_file(b"not audio", filename="notes.txt", content_type="text/plain")
        with self.assertRaises(HTTPException) as ctx:
            main.analyze_audio(upload, current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("unsupported", ctx.exception.detail.lower())

    def test_missing_ffmpeg_returns_clear_error(self):
        upload = _make_upload_file(b"fake webm bytes")
        with patch.object(main, "_get_ffmpeg_binary", return_value=None):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 500)
        self.assertIn("ffmpeg", ctx.exception.detail.lower())

    def test_invalid_webm_ffmpeg_failure_returns_400(self):
        upload = _make_upload_file(b"corrupted bytes")

        def fail_ffmpeg(cmd, **kwargs):
            if isinstance(cmd, list) and cmd and cmd[0] == "ffmpeg":
                return SimpleNamespace(returncode=1, stderr="Invalid data")
            return REAL_SUBPROCESS_RUN(cmd, **kwargs)

        with patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
            main.subprocess,
            "run",
            side_effect=fail_ffmpeg,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("decode", ctx.exception.detail.lower())

    def test_ffmpeg_timeout_returns_504(self):
        upload = _make_upload_file(b"slow webm bytes")

        def timeout_ffmpeg(cmd, **kwargs):
            if isinstance(cmd, list) and cmd and cmd[0] == "ffmpeg":
                raise subprocess.TimeoutExpired(cmd=cmd, timeout=30)
            return REAL_SUBPROCESS_RUN(cmd, **kwargs)

        with patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
            main.subprocess,
            "run",
            side_effect=timeout_ffmpeg,
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 504)
        self.assertIn("timed out", ctx.exception.detail.lower())

    def test_oversized_upload_returns_413(self):
        oversized = b"x" * (main.MAX_UPLOAD_BYTES + 10)
        upload = _make_upload_file(oversized)
        with self.assertRaises(HTTPException) as ctx:
            main.analyze_audio(upload, current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 413)
        self.assertIn("too large", ctx.exception.detail.lower())

    def test_rejects_recording_longer_than_3_minutes(self):
        upload = _make_upload_file(b"fake webm bytes")

        with patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
            main.subprocess, "run", side_effect=_make_fake_ffmpeg(185.0, 0.5)
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("3-minute", ctx.exception.detail.lower())

    def test_rejects_silent_audio_with_clear_error_and_deletes_temp_files(self):
        upload = _make_upload_file(b"fake webm bytes")
        created_dirs: list[Path] = []
        real_temp_dir = tempfile.TemporaryDirectory

        def tracked_temp_dir(*args, **kwargs):
            td = real_temp_dir(*args, **kwargs)
            created_dirs.append(Path(td.name))
            return td

        with patch.object(main.tempfile, "TemporaryDirectory", side_effect=tracked_temp_dir), patch.object(
            main.shutil, "which", return_value="ffmpeg"
        ), patch.object(main.subprocess, "run", side_effect=_make_fake_ffmpeg(2.0, 0.0)):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("silent", ctx.exception.detail.lower())
        self.assertEqual(len(created_dirs), 1)
        self.assertFalse(created_dirs[0].exists())

    def test_rejects_audio_with_no_detected_words(self):
        upload = _make_upload_file(b"fake webm bytes")
        empty_transcript = {"text": "   ", "language": "en", "duration": 2.0, "segments": []}

        with patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
            main.subprocess, "run", side_effect=_make_fake_ffmpeg(2.0, 0.3)
        ), patch.object(main, "transcribe_audio", return_value=empty_transcript):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("no spoken words", ctx.exception.detail.lower())

    def test_unexpected_transcription_error_raises_http_500(self):
        upload = _make_upload_file(b"fake webm bytes")

        with patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
            main.subprocess, "run", side_effect=_make_fake_ffmpeg(2.0, 0.3)
        ), patch.object(
            main, "transcribe_audio", side_effect=RuntimeError("model load error")
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)

        self.assertEqual(ctx.exception.status_code, 500)
        self.assertIn("speech analysis failed", ctx.exception.detail.lower())

    def test_rejects_unsupported_language(self):
        upload = _make_upload_file(b"valid bytes")
        with self.assertRaises(HTTPException) as ctx:
            main.analyze_audio(upload, language="fr", current_user=TEST_USER)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("unsupported language", ctx.exception.detail.lower())

    def test_analyze_success_converts_transcribes_analyzes_and_cleans_up(self):
        upload = _make_upload_file(b"valid webm bytes", filename="speech.webm", content_type="audio/webm")
        captured_cmds: list[list[str]] = []
        created_dirs: list[Path] = []
        real_temp_dir = tempfile.TemporaryDirectory

        def tracked_temp_dir(*args, **kwargs):
            td = real_temp_dir(*args, **kwargs)
            created_dirs.append(Path(td.name))
            return td

        fake_transcript = {
            "text": "Hello um everyone this is clear",
            "language": "en",
            "duration": 3.0,
            "segments": [
                {
                    "start": 0.0,
                    "end": 3.0,
                    "text": "Hello um everyone this is clear",
                    "words": [
                        {"word": "Hello", "start": 0.0, "end": 0.4},
                        {"word": "um", "start": 0.5, "end": 0.8},
                        {"word": "everyone", "start": 0.9, "end": 1.4},
                        {"word": "this", "start": 1.5, "end": 1.8},
                        {"word": "is", "start": 1.9, "end": 2.1},
                        {"word": "clear", "start": 2.2, "end": 2.8},
                    ],
                }
            ],
        }

        with tempfile.TemporaryDirectory() as db_tmp:
            test_db_path = Path(db_tmp) / "test_analyze.db"
            with patch.object(database, "get_db_path", return_value=test_db_path), patch.object(
                main.tempfile, "TemporaryDirectory", side_effect=tracked_temp_dir
            ), patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
                main.subprocess, "run", side_effect=_make_fake_ffmpeg(3.0, 0.4, captured_cmds)
            ), patch.object(
                main, "transcribe_audio", return_value=fake_transcript
            ):
                response = main.analyze_audio(upload, current_user=TEST_USER)

            # Verify ffmpeg converted to 16 kHz mono WAV
            self.assertEqual(len(captured_cmds), 1)
            cmd = captured_cmds[0]
            self.assertIn("-ar", cmd)
            self.assertEqual(cmd[cmd.index("-ar") + 1], "16000")
            self.assertEqual(cmd[cmd.index("-ac") + 1], "1")
            self.assertTrue(cmd[-1].endswith(".wav"))

            # Verify JSON serializable response structure & saved attempt metadata
            serialized = json.dumps(response)
            parsed = json.loads(serialized)
            self.assertIsInstance(parsed["attempt_id"], int)
            self.assertIn("created_at", parsed)
            self.assertEqual(parsed["transcript"]["text"], "Hello um everyone this is clear")
            self.assertEqual(parsed["analysis"]["pace"]["word_count"], 6)
            self.assertEqual(parsed["analysis"]["fillers"]["definite_count"], 1)
            self.assertTrue(parsed["analysis"]["volume_consistency"]["available"])
            self.assertIn("score", parsed["analysis"]["clarity"])
            self.assertIn("newly_unlocked_badges", parsed)
            unlocked_ids = {b["id"] for b in parsed["newly_unlocked_badges"]}
            self.assertIn("first_step", unlocked_ids)

            # Verify attempt was saved in SQLite under TEST_USER and no audio files exist
            saved_rows = database.get_attempts(user_id=TEST_USER["id"], db_path=test_db_path)
            self.assertEqual(len(saved_rows), 1)
            self.assertEqual(saved_rows[0]["user_id"], TEST_USER["id"])
            self.assertEqual(saved_rows[0]["transcript"], "Hello um everyone this is clear")
            audio_files = [
                p for p in Path(db_tmp).iterdir() if p.suffix in {".wav", ".webm"}
            ]
            self.assertEqual(audio_files, [])

            # Verify temp files and directory were deleted afterwards
            self.assertEqual(len(created_dirs), 1)
            self.assertFalse(created_dirs[0].exists())

    def test_video_mp4_upload_extracts_audio_with_vn_flag(self):
        upload = _make_upload_file(
            b"fake mp4 video bytes", filename="presentation.mp4", content_type="video/mp4"
        )
        captured_cmds: list[list[str]] = []
        fake_transcript = {
            "text": "Good morning everyone",
            "language": "en",
            "duration": 2.0,
            "segments": [
                {
                    "start": 0.0,
                    "end": 2.0,
                    "text": "Good morning everyone",
                    "words": [
                        {"word": "Good", "start": 0.0, "end": 0.5},
                        {"word": "morning", "start": 0.6, "end": 1.1},
                        {"word": "everyone", "start": 1.2, "end": 1.9},
                    ],
                }
            ],
        }

        with tempfile.TemporaryDirectory() as db_tmp:
            test_db_path = Path(db_tmp) / "test_video.db"
            with patch.object(database, "get_db_path", return_value=test_db_path), patch.object(
                main.shutil, "which", return_value="ffmpeg"
            ), patch.object(
                main.subprocess, "run", side_effect=_make_fake_ffmpeg(2.0, 0.3, captured_cmds)
            ), patch.object(
                main, "transcribe_audio", return_value=fake_transcript
            ):
                response = main.analyze_audio(upload, current_user=TEST_USER)

        self.assertEqual(len(captured_cmds), 1)
        cmd = captured_cmds[0]
        self.assertIn("-vn", cmd)
        self.assertTrue(any(part.endswith("input.mp4") for part in cmd))
        self.assertEqual(response["analysis"]["pace"]["word_count"], 3)

    def test_video_without_audio_track_returns_clear_400(self):
        upload = _make_upload_file(
            b"silent video bytes", filename="muted.mp4", content_type="video/mp4"
        )

        def no_audio_ffmpeg(cmd, **kwargs):
            if isinstance(cmd, list) and "ffmpeg" in str(cmd[0]).lower():
                return SimpleNamespace(
                    returncode=1,
                    stderr="Output file #0 does not contain any stream",
                )
            return REAL_SUBPROCESS_RUN(cmd, **kwargs)

        with patch.object(main.shutil, "which", return_value="ffmpeg"), patch.object(
            main.subprocess, "run", side_effect=no_audio_ffmpeg
        ):
            with self.assertRaises(HTTPException) as ctx:
                main.analyze_audio(upload, current_user=TEST_USER)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("no audio track", ctx.exception.detail.lower())


if __name__ == "__main__":
    unittest.main()
