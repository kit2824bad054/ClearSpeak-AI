import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Languages,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

const MAX_SECONDS = 180; // 3-minute backend limit
const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB backend upload limit (supports audio & video)
const ANALYZE_TIMEOUT_MS = 120_000; // 2 minutes for cold start + Whisper CPU
const WHISPER_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "ta", label: "Tamil (தமிழ்)" },
  { code: "hi", label: "Hindi (हिन्दी)" },
];
const WAVEFORM_BAR_COUNT = 28;
const IDLE_BARS = [
  14, 22, 18, 30, 20, 38, 26, 46, 32, 52, 28, 44, 36, 56, 50, 34, 42, 26, 48,
  30, 38, 22, 32, 18, 24, 16, 20, 14,
];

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
  onAnalyzingChange,
  audioElementRef,
  onSessionAudioChange,
  onPlaybackTimeChange,
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioInputs, setAudioInputs] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState("en");
  const [devicesChecked, setDevicesChecked] = useState(false);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioFilename, setAudioFilename] = useState("recording.webm");
  const [audioUrl, setAudioUrl] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeSeconds, setAnalyzeSeconds] = useState(0);
  const [error, setError] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [micNotFound, setMicNotFound] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [waveformBars, setWaveformBars] = useState(() =>
    Array(WAVEFORM_BAR_COUNT).fill(12)
  );
  const [volumeWarning, setVolumeWarning] = useState(""); // "" | "low_volume" | "long_silence"
  const { authFetch } = useAuth();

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

  useEffect(() => {
    onAnalyzingChange?.(isAnalyzing);
  }, [isAnalyzing, onAnalyzingChange]);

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
    setWaveformBars(Array(WAVEFORM_BAR_COUNT).fill(12));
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
    setWaveformBars(Array(WAVEFORM_BAR_COUNT).fill(14));
    setVolumeWarning("");
  };

  const runMeterLoop = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;

    const timeData = new Uint8Array(analyser.fftSize);
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    lastSpeechAtRef.current = Date.now();
    lowVolumeSinceRef.current = 0;

    const tick = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteTimeDomainData(timeData);
      analyserRef.current.getByteFrequencyData(freqData);

      let sumSquares = 0;
      for (let i = 0; i < timeData.length; i += 1) {
        const normalized = (timeData[i] - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / timeData.length);
      const level = Math.min(100, Math.round(rms * 400));
      setVolumeLevel(level);

      // Build symmetric live waveform bars focused on human vocal frequencies
      const nextBars = [];
      const half = Math.floor(WAVEFORM_BAR_COUNT / 2);
      const usableBins = Math.min(freqData.length, 48);
      for (let i = 0; i < half; i += 1) {
        const binIndex = Math.min(
          usableBins - 1,
          Math.floor((i / half) * (usableBins * 0.65)) + 1
        );
        const energy = freqData[binIndex] / 255;
        const pct = Math.max(12, Math.min(100, Math.round(energy * 110 + level * 0.25)));
        nextBars.push(pct);
      }
      const symmetricBars = [...[...nextBars].reverse(), ...nextBars];
      setWaveformBars(symmetricBars);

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
      analyser.smoothingTimeConstant = 0.78;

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

  const refreshAudioDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === "audioinput");
      setAudioInputs(mics);
      setDevicesChecked(true);
      setSelectedDeviceId((prev) =>
        prev && !mics.some((d) => d.deviceId === prev) ? "" : prev
      );
      if (mics.length > 0) {
        setMicNotFound(false);
      }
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

  useEffect(() => {
    onSessionAudioChange?.(audioUrl);
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl, onSessionAudioChange]);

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
    setMicNotFound(false);
    setIsPaused(false);
    if (onResetReport) onResetReport();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(
        "Your browser does not support audio recording. Try Chrome, Edge, or Firefox, or use Upload Audio / Video."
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
        if (
          selectedDeviceId &&
          (constraintErr.name === "OverconstrainedError" ||
            constraintErr.name === "NotFoundError" ||
            constraintErr.name === "AbortError")
        ) {
          setSelectedDeviceId("");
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
        setMicNotFound(true);
        refreshAudioDevices();
        setError(
          "No active microphone was found by Windows/browser."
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
    setMicNotFound(false);
    if (onResetReport) onResetReport();
  };

  const handleFileUpload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError("");
    setPermissionDenied(false);
    setMicNotFound(false);
    if (onResetReport) onResetReport();

    if (file.size === 0) {
      setError("The selected file is empty. Please choose a valid audio or video file.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(
        "File is larger than 100 MB. Please choose an audio or video clip under 3 minutes."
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
      formData.append("language", selectedLanguage);

      const response = await authFetch("/analyze", {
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
        const msg =
          err?.message === "Failed to fetch"
            ? `Could not reach the backend at ${apiBaseUrl} while analyzing audio. Make sure the FastAPI server is running and check its terminal for errors.`
            : err.message ||
              "Could not analyze audio. Make sure the FastAPI backend is running.";
        setError(msg);
      }
    } finally {
      clearTimeout(timeoutId);
      clearAnalyzeTimer();
      analyzeAbortRef.current = null;
      setIsAnalyzing(false);
    }
  };

  const progressPct = Math.min(100, Math.round((elapsedSeconds / maxSeconds) * 100));

  const stateBadge = isAnalyzing
    ? { variant: "indigo", label: "ANALYZING AUDIO" }
    : isRecording && isPaused
    ? { variant: "warning", label: "RECORDING PAUSED" }
    : isRecording
    ? { variant: "danger", label: "LIVE RECORDING" }
    : audioBlob
    ? { variant: "teal", label: "CLIP READY FOR ANALYSIS" }
    : { variant: "brand", label: "STUDIO READY" };

  return (
    <Card className="relative overflow-hidden border-indigo-200/75 p-5 sm:p-8 dark:border-indigo-900/50">
      {/* Subtle Top Indigo-to-Teal Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-indigo-600 via-blue-500 to-teal-400"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-48 w-96 -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-500/12 to-teal-400/12 blur-3xl dark:from-indigo-500/20 dark:to-teal-400/15"
      />

      {/* Top Bar: Header & Microphone Selector */}
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={stateBadge.variant}>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isRecording && !isPaused
                    ? "animate-ping bg-rose-500"
                    : isRecording && isPaused
                    ? "bg-amber-500"
                    : isAnalyzing
                    ? "animate-pulse bg-indigo-500"
                    : "bg-teal-500"
                }`}
              />
              {stateBadge.label}
            </Badge>
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
              Max{" "}
              {maxSeconds === 60
                ? "1 min"
                : maxSeconds === 120
                ? "2 min"
                : "3 min"}
            </span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Voice Recording Studio
          </h2>
        </div>

        {/* Language & Microphone Selectors */}
        {!isRecording && (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <Languages className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-teal-400" />
              <select
                id="language-select"
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value)}
                disabled={isAnalyzing}
                aria-label="Select speech language for Whisper"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-xs font-semibold text-slate-700 transition focus:border-indigo-500 focus:outline-none sm:w-40 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200"
              >
                {WHISPER_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            {devicesChecked && audioInputs.length > 0 && (
              <div className="flex items-center gap-2">
                <Mic className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <select
                  id="mic-select"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={isAnalyzing}
                  aria-label="Select microphone"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-xs font-medium text-slate-700 transition focus:border-indigo-500 focus:outline-none sm:w-48 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200"
                >
                  <option value="">Default Microphone</option>
                  {audioInputs.map((device, idx) => (
                    <option key={device.deviceId || idx} value={device.deviceId}>
                      {device.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {devicesChecked && audioInputs.length === 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                <span>No mic detected (open localhost:5173 or upload audio/video)</span>
                <button
                  type="button"
                  onClick={refreshAudioDevices}
                  className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
                >
                  <RefreshCw className="h-3 w-3" />
                  Recheck
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* CENTERPIECE STAGE: Visible Timer + Live Waveform + Pulsing Record Button */}
      <div className="relative mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/75 px-4 py-7 sm:px-8 sm:py-9 dark:border-slate-800/80 dark:bg-slate-950/55">
        {/* Visible Tabular Timer */}
        <div className="flex flex-col items-center text-center">
          <div className="font-mono text-4xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-5xl dark:text-white">
            <span>{formatTime(elapsedSeconds)}</span>
            <span className="mx-1.5 text-2xl font-medium text-slate-300 sm:text-3xl dark:text-slate-600">
              /
            </span>
            <span className="text-2xl font-semibold text-slate-400 sm:text-3xl dark:text-slate-500">
              {formatTime(maxSeconds)}
            </span>
          </div>

          {/* Slim Timer Progress Bar */}
          <div className="mt-3 h-1.5 w-48 overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800">
            <motion.div
              className={`h-full rounded-full ${
                isRecording && !isPaused
                  ? "bg-gradient-to-r from-rose-500 to-amber-500"
                  : "bg-gradient-to-r from-indigo-600 to-teal-400"
              }`}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.25 }}
            />
          </div>
        </div>

        {/* Live Waveform */}
        <div
          aria-label="Live audio waveform"
          className="mx-auto mt-7 flex h-20 max-w-xl items-center justify-center gap-1 sm:gap-1.5"
        >
          {(isRecording && !isPaused ? waveformBars : IDLE_BARS).map(
            (height, idx) => {
              const barColor = isRecording && !isPaused
                ? volumeWarning
                  ? "from-amber-500 to-orange-400"
                  : "from-indigo-600 via-blue-500 to-teal-400"
                : isAnalyzing
                ? "from-indigo-500 to-teal-400"
                : "from-slate-300 to-slate-300 dark:from-slate-700 dark:to-slate-700";

              return (
                <motion.div
                  key={idx}
                  className={`w-1.5 rounded-full bg-gradient-to-t sm:w-2 ${barColor}`}
                  animate={
                    isRecording && !isPaused
                      ? { height: `${Math.max(12, height)}%` }
                      : isAnalyzing
                      ? {
                          height: [
                            `${Math.max(18, height * 0.45)}%`,
                            `${Math.min(95, height * 1.3)}%`,
                            `${Math.max(18, height * 0.45)}%`,
                          ],
                        }
                      : { height: `${Math.max(16, height * 0.48)}%` }
                  }
                  transition={
                    isRecording && !isPaused
                      ? { duration: 0.08, ease: "easeOut" }
                      : isAnalyzing
                      ? {
                          duration: 0.9,
                          repeat: Infinity,
                          delay: idx * 0.03,
                          ease: "easeInOut",
                        }
                      : { duration: 0.3 }
                  }
                />
              );
            }
          )}
        </div>

        {/* Large Pulsing Center Record Button + Flanking Controls */}
        <div className="mt-7 flex flex-col items-center gap-5">
          <div className="flex items-center justify-center gap-4 sm:gap-6">
            {/* Pause / Resume Left Button while recording */}
            {isRecording && (
              <motion.div
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
              >
                {!isPaused ? (
                  <Button
                    variant="outline"
                    onClick={pauseRecording}
                    className="h-12 rounded-full border-amber-300 bg-amber-50 px-5 text-amber-800 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-950/80"
                  >
                    <Pause className="h-4 w-4" />
                    <span>Pause</span>
                  </Button>
                ) : (
                  <Button
                    variant="indigo"
                    onClick={resumeRecording}
                    className="h-12 rounded-full px-5"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Resume</span>
                  </Button>
                )}
              </motion.div>
            )}

            {/* Giant Center Pulsing Button */}
            <div className="relative flex items-center justify-center">
              {/* Outer concentric pulse rings */}
              {!isAnalyzing && (
                <>
                  <motion.span
                    aria-hidden="true"
                    className={`pointer-events-none absolute rounded-full ${
                      isRecording && !isPaused
                        ? "h-24 w-24 bg-rose-500/30"
                        : !isRecording
                        ? "h-24 w-24 bg-gradient-to-r from-indigo-500/25 to-teal-400/25"
                        : "hidden"
                    }`}
                    animate={
                      isRecording && !isPaused
                        ? { scale: [1, 1.55], opacity: [0.65, 0] }
                        : { scale: [1, 1.32], opacity: [0.45, 0] }
                    }
                    transition={{
                      duration: isRecording && !isPaused ? 1.3 : 2.4,
                      repeat: Infinity,
                      ease: "easeOut",
                    }}
                  />
                  {isRecording && !isPaused && (
                    <motion.span
                      aria-hidden="true"
                      className="pointer-events-none absolute h-24 w-24 rounded-full bg-rose-500/20"
                      animate={{ scale: [1, 1.85], opacity: [0.45, 0] }}
                      transition={{
                        duration: 1.3,
                        repeat: Infinity,
                        delay: 0.45,
                        ease: "easeOut",
                      }}
                    />
                  )}
                </>
              )}

              <motion.button
                type="button"
                whileHover={!isAnalyzing ? { scale: 1.04 } : {}}
                whileTap={!isAnalyzing ? { scale: 0.96 } : {}}
                onClick={isRecording ? stopRecording : startRecording}
                disabled={isAnalyzing}
                aria-label={
                  isRecording
                    ? "Stop Recording"
                    : audioBlob
                    ? "Record New Clip"
                    : "Start Recording"
                }
                className={`relative z-10 flex h-24 w-24 items-center justify-center rounded-full text-white shadow-xl transition-all disabled:cursor-not-allowed disabled:opacity-55 ${
                  isRecording
                    ? "bg-gradient-to-br from-rose-500 to-rose-600 shadow-rose-600/35 ring-4 ring-rose-500/20"
                    : "bg-gradient-to-br from-indigo-600 via-indigo-500 to-teal-500 shadow-indigo-600/30 ring-4 ring-indigo-500/15 dark:ring-teal-400/15"
                }`}
              >
                {isRecording ? (
                  <Square className="h-8 w-8 fill-white" />
                ) : (
                  <Mic className="h-9 w-9" />
                )}
              </motion.button>
            </div>
          </div>

          {/* Center Button Caption */}
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {isRecording
              ? isPaused
                ? "Recording paused — tap Resume or the red button to finish"
                : "Tap the red button when you finish speaking"
              : audioBlob
              ? "Tap the mic to record a fresh take, or analyze your clip below"
              : "Tap the mic and speak naturally"}
          </p>

          {/* Secondary Action Row (Upload / Analyze / Clear) */}
          {!isRecording && (
            <div className="flex w-full flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap">
              {audioBlob && (
                <Button
                  size="lg"
                  onClick={analyzeAudio}
                  disabled={isAnalyzing || !backendConnected}
                  className="w-full sm:w-auto"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Analyzing...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>Analyze Speech</span>
                    </>
                  )}
                </Button>
              )}

              <label
                className={`inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-2xs transition hover:border-indigo-300 hover:bg-slate-50 sm:w-auto dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-500/50 dark:hover:bg-slate-800 ${
                  isAnalyzing ? "pointer-events-none opacity-55" : ""
                }`}
              >
                <Upload className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                <span>Upload Audio / Video</span>
                <input
                  type="file"
                  accept="audio/*,video/*,.webm,.wav,.mp3,.m4a,.mp4,.mov,.mkv,.avi,.ogg"
                  onChange={handleFileUpload}
                  disabled={isAnalyzing}
                  className="sr-only"
                />
              </label>

              {audioBlob && (
                <Button
                  variant="ghost"
                  size="lg"
                  onClick={resetRecording}
                  disabled={isAnalyzing}
                  className="w-full sm:w-auto"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Clear</span>
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Live Volume Meter & Gentle Warnings while recording */}
        <AnimatePresence>
          {isRecording && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mx-auto mt-6 max-w-xl rounded-xl border border-slate-200/80 bg-white/90 p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90"
            >
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                  <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  {isPaused ? "Mic Input (Paused)" : "Live Mic Input"}
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {volumeLevel}%
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-75 ${
                    volumeWarning
                      ? "bg-amber-500"
                      : "bg-gradient-to-r from-indigo-500 to-teal-400"
                  }`}
                  style={{ width: `${volumeLevel}%` }}
                />
              </div>

              {!isPaused && volumeWarning === "long_silence" && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  Quiet moment detected — keep speaking naturally when you&apos;re
                  ready.
                </p>
              )}

              {!isPaused && volumeWarning === "low_volume" && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  Your mic sounds a bit quiet — try speaking slightly louder or
                  moving closer to the mic.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Audio / Video Playback Preview */}
      <AnimatePresence>
        {audioUrl && !isRecording && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Playback Preview (Session Only — Not Stored)
              </p>
              <Badge variant="default" className="font-mono text-[11px]">
                {audioFilename}
              </Badge>
            </div>
            {Boolean(
              audioBlob?.type?.startsWith("video/") ||
                /\.(mp4|mov|mkv|avi)$/i.test(audioFilename || "")
            ) ? (
              <video
                ref={audioElementRef}
                controls
                src={audioUrl}
                onTimeUpdate={(e) =>
                  onPlaybackTimeChange?.(e.currentTarget.currentTime)
                }
                className="max-h-64 w-full rounded-xl bg-black/5 dark:bg-black/40"
              />
            ) : (
              <audio
                ref={audioElementRef}
                controls
                src={audioUrl}
                onTimeUpdate={(e) =>
                  onPlaybackTimeChange?.(e.currentTarget.currentTime)
                }
                className="w-full"
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Analysis Banner with Elapsed Timer & Cancel */}
      <AnimatePresence>
        {isAnalyzing && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-5 flex flex-col justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50 to-teal-50/70 p-4 text-sm text-indigo-950 sm:flex-row sm:items-center dark:border-indigo-900/60 dark:from-indigo-950/50 dark:to-teal-950/30 dark:text-indigo-100"
          >
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-indigo-600 dark:text-teal-400" />
              <div>
                <p className="font-semibold">
                  Analyzing your speech... ({analyzeSeconds}s)
                </p>
                <p className="text-xs text-indigo-700 dark:text-teal-300">
                  {getAnalyzeProgressMessage(analyzeSeconds)}
                </p>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={cancelAnalysis}
              className="w-fit"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Backend Offline Hint */}
      {!backendConnected && audioBlob && !isAnalyzing && (
        <p className="mt-4 text-xs font-medium text-amber-700 dark:text-amber-300">
          Backend is disconnected. Start the FastAPI server and click{" "}
          <strong>Retry</strong> before analyzing.
        </p>
      )}

      {/* Error Message (with dedicated guidance for denied mic permission) */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-5 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <p className="font-semibold">Something went wrong</p>
                <p className="mt-0.5 text-xs leading-relaxed opacity-90">
                  {error}
                </p>
                {micNotFound && (
                  <div className="mt-2.5 space-y-2.5 text-xs">
                    <ul className="list-disc space-y-1 pl-4">
                      <li>
                        Plug in or connect a headset/mic, then check{" "}
                        <strong>
                          Windows Settings &rarr; System &rarr; Sound &rarr; Input
                        </strong>{" "}
                        shows an enabled microphone.
                      </li>
                      <li>
                        Confirm{" "}
                        <strong>
                          Settings &rarr; Privacy &amp; security &rarr; Microphone
                        </strong>{" "}
                        and <strong>Let desktop apps access your microphone</strong>{" "}
                        are turned <strong>On</strong>.
                      </li>
                      <li>
                        Open <strong>http://localhost:5173</strong> in{" "}
                        <strong>Google Chrome</strong> or{" "}
                        <strong>Microsoft Edge</strong> (not an embedded editor
                        preview).
                      </li>
                    </ul>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          await refreshAudioDevices();
                          startRecording();
                        }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Retry Microphone</span>
                      </Button>

                      <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200 dark:hover:bg-rose-950/60">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload Audio / Video Instead</span>
                        <input
                          type="file"
                          accept="audio/*,video/*,.webm,.wav,.mp3,.m4a,.mp4,.mov,.mkv,.avi,.ogg"
                          onChange={handleFileUpload}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {permissionDenied && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
                    <li>
                      Click the <strong>lock / tune icon</strong> next to the URL in
                      your browser address bar, set <strong>Microphone</strong> to{" "}
                      <strong>Allow</strong>, and refresh the page.
                    </li>
                    <li>
                      On Windows, check{" "}
                      <strong>
                        Settings &rarr; Privacy &amp; security &rarr; Microphone
                      </strong>{" "}
                      is turned on.
                    </li>
                    <li>
                      Or use <strong>Upload Audio / Video</strong> above to test
                      without a microphone.
                    </li>
                  </ul>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
