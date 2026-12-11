import { useEffect, useRef, useState } from "react";

const MAX_SECONDS = 180; // 3-minute backend limit

function formatTime(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getSupportedMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

export default function SpeechRecorder({
  apiBaseUrl,
  backendConnected,
  onAnalysisComplete,
  onResetReport,
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState("");

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  const stopMediaTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimer();
      stopMediaTracks();
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  const stopRecording = () => {
    clearTimer();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setError("");
    if (onResetReport) onResetReport();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(
        "Your browser does not support audio recording. Try using Chrome, Edge, or Firefox."
      );
      return;
    }

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl("");
    }
    setAudioBlob(null);
    setElapsedSeconds(0);
    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = getSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stopMediaTracks();
        const blobType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        if (blob.size === 0) {
          setError("No audio was captured. Please try recording again.");
          return;
        }
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioUrl(url);
      };

      recorder.start(250);
      setIsRecording(true);

      const startedAt = Date.now();
      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        setElapsedSeconds(secs);
        if (secs >= MAX_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      stopMediaTracks();
      setIsRecording(false);
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setError(
          "Microphone access was denied. Please allow microphone permission in your browser settings."
        );
      } else {
        setError(err.message || "Could not start microphone recording.");
      }
    }
  };

  const resetRecording = () => {
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }
    setAudioBlob(null);
    setAudioUrl("");
    setElapsedSeconds(0);
    setError("");
    if (onResetReport) onResetReport();
  };

  const analyzeAudio = async () => {
    if (!audioBlob) return;

    setIsAnalyzing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", audioBlob, "recording.webm");

      const response = await fetch(`${apiBaseUrl}/analyze`, {
        method: "POST",
        body: formData,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.detail || `Analysis failed (HTTP ${response.status}).`
        );
      }

      onAnalysisComplete(data);
    } catch (err) {
      setError(
        err.message ||
          "Could not analyze audio. Make sure the FastAPI backend is running."
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Record Your Speech
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Speak naturally for up to 3 minutes, then play back or analyze your
            recording.
          </p>
        </div>

        {/* Live Timer */}
        <div
          className={`inline-flex w-fit items-center gap-2 rounded-full border px-3.5 py-1.5 font-mono text-sm font-semibold ${
            isRecording
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-slate-200 bg-slate-50 text-slate-700"
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              isRecording ? "animate-pulse bg-rose-500" : "bg-slate-400"
            }`}
          />
          <span>
            {formatTime(elapsedSeconds)} / {formatTime(MAX_SECONDS)}
          </span>
        </div>
      </div>

      {/* Controls */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {!isRecording ? (
          <button
            type="button"
            onClick={startRecording}
            disabled={isAnalyzing}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-white" />
            {audioBlob ? "Record New Clip" : "Start Recording"}
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 sm:w-auto"
          >
            <span className="h-2.5 w-2.5 rounded-xs bg-white" />
            Stop Recording
          </button>
        )}

        {audioBlob && !isRecording && (
          <>
            <button
              type="button"
              onClick={analyzeAudio}
              disabled={isAnalyzing || !backendConnected}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {isAnalyzing ? "Analyzing..." : "Analyze Speech"}
            </button>

            <button
              type="button"
              onClick={resetRecording}
              disabled={isAnalyzing}
              className="inline-flex w-full cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              Clear
            </button>
          </>
        )}
      </div>

      {/* Audio Playback */}
      {audioUrl && !isRecording && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
            Playback Preview
          </p>
          <audio controls src={audioUrl} className="w-full" />
        </div>
      )}

      {/* Loading State */}
      {isAnalyzing && (
        <div className="mt-5 flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-800">
          <svg
            className="h-5 w-5 shrink-0 animate-spin text-indigo-600"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
            />
          </svg>
          <div>
            <p className="font-medium">Analyzing your speech...</p>
            <p className="text-xs text-indigo-600">
              Transcribing audio and calculating pace, fillers, pauses, and
              clarity score.
            </p>
          </div>
        </div>
      )}

      {/* Backend Offline Hint */}
      {!backendConnected && audioBlob && !isAnalyzing && (
        <p className="mt-4 text-xs text-amber-700">
          Backend is disconnected. Start the FastAPI server and click{" "}
          <strong>Retry</strong> in the header before analyzing.
        </p>
      )}

      {/* Error Message */}
      {error && (
        <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <p className="font-medium">Something went wrong</p>
          <p className="mt-0.5 text-xs text-rose-600">{error}</p>
        </div>
      )}
    </section>
  );
}
