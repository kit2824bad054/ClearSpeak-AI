import { useEffect, useRef, useState } from "react";

const MAX_SECONDS = 180; // 3-minute backend limit
const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB backend upload limit
const ANALYZE_TIMEOUT_MS = 120_000; // 2 minutes for cold start + Whisper CPU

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

function getAnalyzeProgressMessage(seconds) {
  if (seconds < 8) {
    return "Uploading and converting audio to 16 kHz WAV...";
  }
  if (seconds < 25) {
    return "Transcribing speech with Whisper (first run may take 15-30s)...";
  }
  return `Still processing (${seconds}s) — server may be waking up or analyzing a longer recording.`;
}

export default function SpeechRecorder({
  apiBaseUrl,
  backendConnected,
  maxSeconds = MAX_SECONDS,
  onAnalysisComplete,
  onResetReport,
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioInputs, setAudioInputs] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [devicesChecked, setDevicesChecked] = useState(false);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioFilename, setAudioFilename] = useState("recording.webm");
  const [audioUrl, setAudioUrl] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeSeconds, setAnalyzeSeconds] = useState(0);
  const [error, setError] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [volumeWarning, setVolumeWarning] = useState(""); // "" | "low_volume" | "long_silence"

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const accumulatedMsRef = useRef(0);
  const segmentStartedAtRef = useRef(0);
  const analyzeTimerRef = useRef(null);
  const analyzeAbortRef = useRef(null);
  const analyzeTimedOutRef = useRef(false);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const meterRafRef = useRef(null);
  const lastSpeechAtRef = useRef(0);
  const lowVolumeSinceRef = useRef(0);

  const stopAudioMeter = () => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect errors on already-closed nodes
      }
      sourceNodeRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    setVolumeLevel(0);
    setVolumeWarning("");
  };

  const pauseAudioMeter = () => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state === "running") {
      audioCtxRef.current.suspend().catch(() => {});
    }
    setVolumeLevel(0);
    setVolumeWarning("");
  };

  const runMeterLoop = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;

    const dataArray = new Uint8Array(analyser.fftSize);
    lastSpeechAtRef.current = Date.now();
    lowVolumeSinceRef.current = 0;

    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteTimeDomainData(dataArray);

      let sumSquares = 0;
      for (let i = 0; i < dataArray.length; i += 1) {
        const normalized = (dataArray[i] - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / dataArray.length);
      const level = Math.min(100, Math.round(rms * 400));
      setVolumeLevel(level);

      const now = Date.now();
      if (rms >= 0.015) {
        lastSpeechAtRef.current = now;
        if (rms < 0.035) {
          if (!lowVolumeSinceRef.current) {
            lowVolumeSinceRef.current = now;
          } else if (now - lowVolumeSinceRef.current > 1800) {
            setVolumeWarning("low_volume");
          }
        } else {
          lowVolumeSinceRef.current = 0;
          setVolumeWarning("");
        }
      } else {
        lowVolumeSinceRef.current = 0;
        if (now - lastSpeechAtRef.current > 2500) {
          setVolumeWarning("long_silence");
        }
      }

      meterRafRef.current = requestAnimationFrame(tick);
    };

    meterRafRef.current = requestAnimationFrame(tick);
  };

  const startAudioMeter = (stream) => {
    stopAudioMeter();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.8;

      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      sourceNodeRef.current = source;
      runMeterLoop();
    } catch {
      // Skip live meter cleanly if browser blocks Web Audio initialization
    }
  };

  const stopMediaTracks = () => {
    stopAudioMeter();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const clearRecordTimer = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const clearAnalyzeTimer = () => {
    if (analyzeTimerRef.current) {
      clearInterval(analyzeTimerRef.current);
      analyzeTimerRef.current = null;
    }
  };

  // Stop active hardware/network resources only on unmount
  useEffect(() => {
    return () => {
      clearRecordTimer();
      clearAnalyzeTimer();
      stopMediaTracks();
      if (analyzeAbortRef.current) {
        analyzeAbortRef.current.abort();
      }
    };
  }, []);

  // Detect available audio input devices and update when plugged/unplugged
  const refreshAudioDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === "audioinput");
      setAudioInputs(mics);
      setDevicesChecked(true);
    } catch {
      setDevicesChecked(true);
    }
  };

  useEffect(() => {
    refreshAudioDevices();
    const mediaDevices = navigator.mediaDevices;
    mediaDevices?.addEventListener?.("devicechange", refreshAudioDevices);
    return () => {
      mediaDevices?.removeEventListener?.("devicechange", refreshAudioDevices);
    };
  }, []);

  // Revoke previous object URLs cleanly without affecting active streams
  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  const stopRecording = () => {
    clearRecordTimer();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setIsRecording(false);
    setIsPaused(false);
  };

  const startRecordTimer = () => {
    clearRecordTimer();
    segmentStartedAtRef.current = Date.now();
    recordTimerRef.current = setInterval(() => {
      const totalMs =
        accumulatedMsRef.current + (Date.now() - segmentStartedAtRef.current);
      const secs = Math.floor(totalMs / 1000);
      setElapsedSeconds(secs);
      if (secs >= maxSeconds) {
        stopRecording();
      }
    }, 250);
  };

  const pauseRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    if (typeof recorder.pause !== "function") {
      setError("Pausing is not supported in this browser.");
      return;
    }

    accumulatedMsRef.current += Date.now() - segmentStartedAtRef.current;
    clearRecordTimer();
    pauseAudioMeter();
    setElapsedSeconds(Math.floor(accumulatedMsRef.current / 1000));
    recorder.pause();
    setIsPaused(true);
  };

  const resumeRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    if (typeof recorder.resume !== "function") {
      setError("Resuming is not supported in this browser.");
      return;
    }

    recorder.resume();
    setIsPaused(false);
    startRecordTimer();
    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    runMeterLoop();
  };

  const startRecording = async () => {
    setError("");
    setPermissionDenied(false);
    setIsPaused(false);
    if (onResetReport) onResetReport();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(
        "Your browser does not support audio recording. Try Chrome, Edge, or Firefox, or use Upload Audio File."
      );
      return;
    }

    setAudioUrl("");
    setAudioBlob(null);
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    chunksRef.current = [];

    try {
      const audioConstraint = selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId } }
        : true;
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
        });
      } catch (constraintErr) {
        if (selectedDeviceId && constraintErr.name === "OverconstrainedError") {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }
      streamRef.current = stream;
      refreshAudioDevices();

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
        setIsPaused(false);
        const blobType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        if (blob.size === 0) {
          setError("No audio was captured. Please try recording again.");
          return;
        }
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioFilename("recording.webm");
        setAudioUrl(url);
      };

      recorder.start(250);
      setIsRecording(true);
      startRecordTimer();
      startAudioMeter(stream);
    } catch (err) {
      stopMediaTracks();
      setIsRecording(false);
      setIsPaused(false);
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setPermissionDenied(true);
        setError("Microphone permission was denied.");
      } else if (err.name === "SecurityError") {
        setError(
          "Microphone access requires a secure HTTPS connection (or localhost)."
        );
      } else if (
        err.name === "NotFoundError" ||
        err.name === "DevicesNotFoundError"
      ) {
        setError(
          "No microphone was found on this device. Check that your mic is plugged in and enabled in Windows Sound & Privacy settings, or click 'Upload Audio File' to test with an existing clip."
        );
      } else if (err.name === "NotReadableError") {
        setError(
          "Your microphone is currently in use by another app. Close other recording or video-call apps and try again."
        );
      } else {
        setError(err.message || "Could not start microphone recording.");
      }
    }
  };

  const resetRecording = () => {
    setAudioBlob(null);
    setAudioFilename("recording.webm");
    setAudioUrl("");
    setElapsedSeconds(0);
    setError("");
    setPermissionDenied(false);
    if (onResetReport) onResetReport();
  };

  const handleFileUpload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError("");
    setPermissionDenied(false);
    if (onResetReport) onResetReport();

    if (file.size === 0) {
      setError("The selected file is empty. Please choose a valid audio file.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(
        "File is larger than 25 MB. Please choose a recording under 3 minutes."
      );
      return;
    }

    const url = URL.createObjectURL(file);
    setAudioBlob(file);
    setAudioFilename(file.name || "upload.webm");
    setAudioUrl(url);
  };

  const cancelAnalysis = () => {
    if (analyzeAbortRef.current) {
      analyzeTimedOutRef.current = false;
      analyzeAbortRef.current.abort();
    }
  };

  const analyzeAudio = async () => {
    if (!audioBlob || isAnalyzing) return;

    setIsAnalyzing(true);
    setAnalyzeSeconds(0);
    setError("");
    setPermissionDenied(false);
    analyzeTimedOutRef.current = false;

    const controller = new AbortController();
    analyzeAbortRef.current = controller;

    const timeoutId = setTimeout(() => {
      analyzeTimedOutRef.current = true;
      controller.abort();
    }, ANALYZE_TIMEOUT_MS);

    const startedAt = Date.now();
    analyzeTimerRef.current = setInterval(() => {
      setAnalyzeSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);

    try {
      const formData = new FormData();
      formData.append("file", audioBlob, audioFilename);

      const response = await fetch(`${apiBaseUrl}/analyze`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.detail || `Analysis failed (HTTP ${response.status}).`
        );
      }

      onAnalysisComplete(data);
    } catch (err) {
      if (err.name === "AbortError") {
        setError(
          analyzeTimedOutRef.current
            ? "Analysis timed out after 2 minutes. The server may still be waking up or the clip was too long — please try a shorter clip or retry."
            : "Analysis was cancelled."
        );
      } else {
        setError(
          err.message ||
            "Could not analyze audio. Make sure the FastAPI backend is running."
        );
      }
    } finally {
      clearTimeout(timeoutId);
      clearAnalyzeTimer();
      analyzeAbortRef.current = null;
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
            Speak naturally for up to{" "}
            {maxSeconds === 60
              ? "1 minute"
              : maxSeconds === 120
              ? "2 minutes"
              : "3 minutes"}
            , then play back or analyze your recording.
          </p>
        </div>

        {/* Live Timer */}
        <div
          className={`inline-flex w-fit items-center gap-2 rounded-full border px-3.5 py-1.5 font-mono text-sm font-semibold ${
            isRecording && isPaused
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : isRecording
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-slate-200 bg-slate-50 text-slate-700"
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              isRecording && isPaused
                ? "bg-amber-500"
                : isRecording
                ? "animate-pulse bg-rose-500"
                : "bg-slate-400"
            }`}
          />
          <span>
            {isRecording && isPaused ? "PAUSED · " : ""}
            {formatTime(elapsedSeconds)} / {formatTime(maxSeconds)}
          </span>
        </div>
      </div>

      {/* Microphone selector / device detection status */}
      {!isRecording && devicesChecked && (
        <div className="mt-4">
          {audioInputs.length > 0 ? (
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
              <label
                htmlFor="mic-select"
                className="text-xs font-medium text-slate-500"
              >
                Microphone:
              </label>
              <select
                id="mic-select"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                disabled={isAnalyzing}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 sm:w-auto"
              >
                <option value="">Default Microphone</option>
                {audioInputs.map((device, idx) => (
                  <option key={device.deviceId || idx} value={device.deviceId}>
                    {device.label || `Microphone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700">
              <span>
                No microphone detected. Open{" "}
                <strong>http://localhost:5173</strong> in Chrome/Edge (not an
                embedded editor browser), plug in/enable a mic in Windows, or
                use <strong>Upload Audio File</strong>.
              </span>
              <button
                type="button"
                onClick={refreshAudioDevices}
                className="cursor-pointer rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-medium text-amber-800 hover:bg-amber-100"
              >
                Recheck Mic
              </button>
            </div>
          )}
        </div>
      )}

      {/* Controls */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {!isRecording ? (
          <>
            <button
              type="button"
              onClick={startRecording}
              disabled={isAnalyzing}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white" />
              {audioBlob ? "Record New Clip" : "Start Recording"}
            </button>

            <label
              className={`inline-flex w-full cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 sm:w-auto ${
                isAnalyzing ? "pointer-events-none opacity-60" : ""
              }`}
            >
              <span>Upload Audio File</span>
              <input
                type="file"
                accept="audio/*,.webm,.wav,.mp3,.m4a,.ogg"
                onChange={handleFileUpload}
                disabled={isAnalyzing}
                className="sr-only"
              />
            </label>
          </>
        ) : (
          <>
            {!isPaused ? (
              <button
                type="button"
                onClick={pauseRecording}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 text-sm font-semibold text-amber-800 shadow-xs transition hover:bg-amber-100 sm:w-auto"
              >
                <span>Pause</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={resumeRecording}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 sm:w-auto"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-white" />
                <span>Resume</span>
              </button>
            )}

            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 sm:w-auto"
            >
              <span className="h-2.5 w-2.5 rounded-xs bg-white" />
              Stop Recording
            </button>
          </>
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

      {/* Live Web Audio Volume Meter & Gentle Warnings */}
      {isRecording && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700">
              {isPaused ? "Mic Level (Paused)" : "Live Mic Volume"}
            </span>
            <span className="font-mono text-slate-500">{volumeLevel}%</span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-all duration-75 ${
                volumeWarning
                  ? "bg-amber-500"
                  : volumeLevel > 60
                  ? "bg-emerald-500"
                  : "bg-indigo-500"
              }`}
              style={{ width: `${volumeLevel}%` }}
            />
          </div>

          {!isPaused && volumeWarning === "long_silence" && (
            <p className="mt-2.5 text-xs text-amber-700">
              Quiet moment detected — keep speaking naturally when you&apos;re
              ready.
            </p>
          )}

          {!isPaused && volumeWarning === "low_volume" && (
            <p className="mt-2.5 text-xs text-amber-700">
              Your mic sounds a bit quiet — try speaking slightly louder or
              moving closer to the mic.
            </p>
          )}
        </div>
      )}

      {/* Audio Playback */}
      {audioUrl && !isRecording && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
            Playback Preview ({audioFilename})
          </p>
          <audio controls src={audioUrl} className="w-full" />
        </div>
      )}

      {/* Loading State with Elapsed Timer & Cancel */}
      {isAnalyzing && (
        <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-800 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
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
              <p className="font-medium">
                Analyzing your speech... ({analyzeSeconds}s)
              </p>
              <p className="text-xs text-indigo-600">
                {getAnalyzeProgressMessage(analyzeSeconds)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={cancelAnalysis}
            className="w-fit cursor-pointer rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Backend Offline Hint */}
      {!backendConnected && audioBlob && !isAnalyzing && (
        <p className="mt-4 text-xs text-amber-700">
          Backend is disconnected. Start the FastAPI server and click{" "}
          <strong>Retry</strong> in the header before analyzing.
        </p>
      )}

      {/* Error Message (with dedicated guidance for denied mic permission) */}
      {error && (
        <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <p className="font-medium">Something went wrong</p>
          <p className="mt-0.5 text-xs text-rose-600">{error}</p>
          {permissionDenied && (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-rose-700">
              <li>
                Click the <strong>lock / tune icon</strong> next to the URL in
                your browser address bar, set <strong>Microphone</strong> to{" "}
                <strong>Allow</strong>, and refresh the page.
              </li>
              <li>
                On Windows, check{" "}
                <strong>Settings &rarr; Privacy &amp; security &rarr; Microphone</strong>{" "}
                is turned on.
              </li>
              <li>
                Or use <strong>Upload Audio File</strong> above to test without
                a microphone.
              </li>
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
