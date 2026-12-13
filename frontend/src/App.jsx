import { AnimatePresence, motion } from "framer-motion";
import {
  AudioLines,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Dumbbell,
  Flame,
  Gamepad2,
  LogOut,
  Menu,
  Mic,
  Moon,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import AnalysisReport from "./components/AnalysisReport";
import AuthPage from "./components/AuthPage";
import CoachChatPanel from "./components/CoachChatPanel";
import DrillsPage from "./components/DrillsPage";
import GamesPage from "./components/GamesPage";
import HistoryPage from "./components/HistoryPage";
import MistakeNotebookPage from "./components/MistakeNotebookPage";
import PracticeFeedbackCard from "./components/PracticeFeedbackCard";
import PracticeModePanel from "./components/PracticeModePanel";
import ProtectedRoute from "./components/ProtectedRoute";
import LevelUpModal from "./components/LevelUpModal";
import ScriptComparisonCard from "./components/ScriptComparisonCard";
import SpeechRecorder from "./components/SpeechRecorder";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Card } from "./components/ui/card";
import { EmptyState } from "./components/ui/empty-state";
import { Skeleton } from "./components/ui/skeleton";
import { AuthProvider, useAuth } from "./context/AuthContext";
import {
  isSoundMuted,
  playBadgeUnlockChime,
  playLevelUpFanfare,
  playXpChime,
  setSoundMuted,
} from "./utils/soundEffects";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const SAMPLE_REPORT = {
  attempt_id: "sample-demo",
  is_sample: true,
  transcript: {
    text: "Hello everyone, um today I want to like share my project idea. Basically, ClearSpeak AI helps students practice speaking clearly and, actually, build confidence.",
    language: "en",
    duration: 11.2,
    segments: [
      {
        start: 0.0,
        end: 11.2,
        text: "Hello everyone, um today I want to like share my project idea. Basically, ClearSpeak AI helps students practice speaking clearly and, actually, build confidence.",
        words: [
          { word: "Hello", start: 0.0, end: 0.4 },
          { word: "everyone,", start: 0.45, end: 0.9 },
          { word: "um", start: 1.0, end: 1.3 },
          { word: "today", start: 1.4, end: 1.8 },
          { word: "I", start: 1.85, end: 2.0 },
          { word: "want", start: 2.05, end: 2.3 },
          { word: "to", start: 2.35, end: 2.5 },
          { word: "like", start: 2.55, end: 2.8 },
          { word: "share", start: 2.9, end: 3.3 },
          { word: "my", start: 3.35, end: 3.55 },
          { word: "project", start: 3.6, end: 4.1 },
          { word: "idea.", start: 4.15, end: 4.6 },
          { word: "Basically,", start: 5.9, end: 6.5 },
          { word: "ClearSpeak", start: 6.6, end: 7.2 },
          { word: "AI", start: 7.25, end: 7.5 },
          { word: "helps", start: 7.55, end: 7.9 },
          { word: "students", start: 7.95, end: 8.4 },
          { word: "practice", start: 8.45, end: 8.9 },
          { word: "speaking", start: 8.95, end: 9.4 },
          { word: "clearly", start: 9.45, end: 9.9 },
          { word: "and,", start: 9.95, end: 10.15 },
          { word: "actually,", start: 10.2, end: 10.6 },
          { word: "build", start: 10.65, end: 10.9 },
          { word: "confidence.", start: 10.95, end: 11.2 },
        ],
      },
    ],
  },
  analysis: {
    pace: {
      word_count: 24,
      duration_seconds: 11.2,
      wpm: 128.6,
      target_min: 130,
      target_max: 160,
      status: "too_slow",
    },
    fillers: {
      total_count: 4,
      definite_count: 2,
      possible_count: 2,
      items: [
        { word: "um", timestamp: 1.0, start: 1.0, end: 1.3, possible_filler: false },
        { word: "like", timestamp: 2.55, start: 2.55, end: 2.8, possible_filler: true },
        { word: "basically", timestamp: 5.9, start: 5.9, end: 6.5, possible_filler: false },
        { word: "actually", timestamp: 10.2, start: 10.2, end: 10.6, possible_filler: true },
      ],
    },
    pauses: {
      threshold_seconds: 1.0,
      count: 1,
      total_pause_duration: 1.3,
      items: [{ start: 4.6, end: 5.9, duration: 1.3 }],
    },
    volume_consistency: {
      available: true,
      consistency_score: 86.0,
      coefficient_of_variation: 0.14,
      mean_db: -7.2,
      std_db: 1.9,
      status: "consistent",
    },
    pitch_expressiveness: {
      available: true,
      expressiveness_score: 74.5,
      mean_pitch_hz: 162.4,
      pitch_std_hz: 24.2,
      pitch_range_hz: 84.0,
      pitch_cv: 0.149,
      is_monotone: false,
      status: "expressive",
    },
    clarity: {
      score: 77.6,
      max_score: 100,
      rating: "Good",
      breakdown: {
        pace_points: 29.3,
        filler_points: 17.5,
        pause_points: 13.6,
        volume_points: 17.2,
      },
    },
  },
  grammar: {
    transcript:
      "Hello everyone, um today I want to like share my project idea. Basically, ClearSpeak AI helps students practice speaking clearly and, actually, build confidence.",
    score: 100,
    max_score: 100,
    word_count: 24,
    mistake_count: 0,
    mistakes: [],
    flagged_sentences: [],
    cached: true,
  },
};

function getInitialTheme() {
  if (typeof window === "undefined") return "light";
  const saved = window.localStorage.getItem("clearspeak-theme");
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function ReportLoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="flex items-center gap-4 p-5 lg:col-span-5">
          <Skeleton className="h-28 w-28 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        </Card>
        <Card className="space-y-3 p-5 lg:col-span-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-28" />
          <Skeleton className="h-3 w-32" />
        </Card>
        <Card className="space-y-3 p-5 lg:col-span-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-3 w-36" />
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Skeleton className="h-72 w-full rounded-2xl lg:col-span-7" />
        <Skeleton className="h-72 w-full rounded-2xl lg:col-span-5" />
      </div>
      <Skeleton className="h-40 w-full rounded-2xl" />
    </div>
  );
}

function DashboardShell({ isDark, onToggleTheme }) {
  const { user, logout, authFetch } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const activeTab =
    location.pathname === "/history"
      ? "history"
      : location.pathname === "/notebook"
      ? "notebook"
      : location.pathname === "/drills"
      ? "drills"
      : location.pathname === "/games"
      ? "games"
      : "record";
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [status, setStatus] = useState("checking");
  const [errorMessage, setErrorMessage] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Gamification & sound preference state
  const [gamification, setGamification] = useState(null);
  const [levelUpEvent, setLevelUpEvent] = useState(null);
  const [isMuted, setIsMuted] = useState(isSoundMuted);

  const toggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      setSoundMuted(next);
      return next;
    });
  };

  // Browser session audio playback state (kept in memory only, never persisted)
  const audioElementRef = useRef(null);
  const [sessionAudioUrl, setSessionAudioUrl] = useState("");
  const [activeAudioTime, setActiveAudioTime] = useState(0);

  // Practice & Script mode state
  const [practiceMode, setPracticeMode] = useState("free");
  const [practiceDuration, setPracticeDuration] = useState(1);
  const [practiceTopic, setPracticeTopic] = useState(null);
  const [practiceFeedback, setPracticeFeedback] = useState(null);
  const [practiceEvalLoading, setPracticeEvalLoading] = useState(false);
  const [practiceEvalError, setPracticeEvalError] = useState("");
  const [scriptText, setScriptText] = useState("");
  const [scriptDiffResult, setScriptDiffResult] = useState(null);

  const checkBackendHealth = useCallback(async () => {
    setStatus("checking");
    setErrorMessage("");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${API_BASE_URL}/health`, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Server responded with status ${response.status}`);
      }

      const data = await response.json();
      if (data.status === "ok") {
        setStatus("connected");
      } else {
        throw new Error("Unexpected health response");
      }
    } catch (error) {
      setStatus("disconnected");
      setErrorMessage(
        error.name === "AbortError"
          ? "Request timed out. Is the FastAPI server running?"
          : error.message || "Could not reach the backend."
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }, []);

  const fetchGamification = useCallback(async () => {
    try {
      const response = await authFetch("/gamification");
      const data = await response.json().catch(() => null);
      if (response.ok && data) {
        setGamification(data);
      }
    } catch {
      // Non-blocking background HUD refresh
    }
  }, [authFetch]);

  useEffect(() => {
    checkBackendHealth();
    fetchGamification();
  }, [checkBackendHealth, fetchGamification]);

  const evaluatePracticeAnswer = useCallback(
    async (reportData, topicOverride = practiceTopic) => {
      if (
        practiceMode === "free" ||
        practiceMode === "script" ||
        !topicOverride?.topic ||
        !reportData?.transcript?.text
      ) {
        return;
      }

      setPracticeEvalLoading(true);
      setPracticeEvalError("");
      setPracticeFeedback(null);

      try {
        const response = await authFetch("/practice/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: practiceMode,
            topic: topicOverride.topic,
            duration_minutes: practiceDuration,
            transcript: reportData.transcript.text,
            pace_wpm: reportData.analysis?.pace?.wpm ?? 0,
            filler_count: reportData.analysis?.fillers?.total_count ?? 0,
            clarity_score: reportData.analysis?.clarity?.score ?? 0,
          }),
        });

        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            data?.detail ||
              `Practice evaluation failed (HTTP ${response.status}).`
          );
        }

        setPracticeFeedback(data);
      } catch (err) {
        setPracticeEvalError(
          err.message || "Failed to evaluate practice answer."
        );
      } finally {
        setPracticeEvalLoading(false);
      }
    },
    [authFetch, practiceMode, practiceDuration, practiceTopic]
  );

  const runScriptComparison = useCallback(
    async (script, transcriptText) => {
      if (!script.trim() || !transcriptText?.trim()) return;
      try {
        const response = await authFetch("/analyze/script-diff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            script: script.trim(),
            transcript: transcriptText.trim(),
          }),
        });
        const data = await response.json().catch(() => null);
        if (response.ok && data) {
          setScriptDiffResult(data);
        }
      } catch {
        // User can retry directly inside ScriptComparisonCard
      }
    },
    [authFetch]
  );

  const notifyXpReward = useCallback(
    (data) => {
      if (data?.leveled_up) {
        playLevelUpFanfare();
        setLevelUpEvent({
          previousLevel: data.previous_level,
          newLevel: data.new_level,
          xpEarned: data.xp_earned,
          xpInfo: data.xp_info,
        });
      } else if (data?.newly_unlocked_badges?.length > 0) {
        playBadgeUnlockChime();
      } else if (data?.xp_earned > 0) {
        playXpChime();
      }
      fetchGamification();
    },
    [fetchGamification]
  );

  const handleAnalysisComplete = (data) => {
    setAnalysisResult(data);
    setScriptDiffResult(null);
    notifyXpReward(data);
    if (practiceMode === "script" && scriptText.trim()) {
      runScriptComparison(scriptText, data.transcript?.text || "");
    } else if (
      practiceMode !== "free" &&
      practiceMode !== "script" &&
      practiceTopic?.topic
    ) {
      evaluatePracticeAnswer(data, practiceTopic);
    }
  };

  const handleResetReport = () => {
    setAnalysisResult(null);
    setPracticeFeedback(null);
    setPracticeEvalError("");
    setScriptDiffResult(null);
    setActiveAudioTime(0);
  };

  const handleModeChange = (nextMode) => {
    setPracticeMode(nextMode);
    setPracticeTopic(null);
    setPracticeFeedback(null);
    setPracticeEvalError("");
    setScriptDiffResult(null);
  };

  const handleDurationChange = (mins) => {
    setPracticeDuration(mins);
    setPracticeTopic(null);
    setPracticeFeedback(null);
    setPracticeEvalError("");
  };

  const handleLoadSampleReport = () => {
    setAnalysisResult(SAMPLE_REPORT);
    setScriptDiffResult(null);
    if (
      practiceMode !== "free" &&
      practiceMode !== "script" &&
      practiceTopic?.topic
    ) {
      evaluatePracticeAnswer(SAMPLE_REPORT, practiceTopic);
    }
    return SAMPLE_REPORT;
  };

  const handleWordClick = useCallback((timestampSeconds) => {
    const audioEl = audioElementRef.current;
    if (!audioEl) return;
    audioEl.currentTime = Math.max(0, Number(timestampSeconds) || 0);
    audioEl.play().catch(() => {});
  }, []);

  const recorderMaxSeconds =
    practiceMode === "free" || practiceMode === "script"
      ? 180
      : practiceDuration * 60;

  const statusStyles = {
    checking: {
      badge:
        "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
      dot: "bg-amber-500 animate-pulse",
      label: "Checking...",
    },
    connected: {
      badge:
        "bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60",
      dot: "bg-teal-500",
      label: "Backend Connected",
    },
    disconnected: {
      badge:
        "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60",
      dot: "bg-rose-500",
      label: "Disconnected",
    },
  };

  const currentStatus = statusStyles[status];

  const navItems = [
    {
      id: "record",
      path: "/",
      label: "Practice Studio",
      subtitle: "Record & AI Coach",
      icon: Mic,
    },
    {
      id: "notebook",
      path: "/notebook",
      label: "Mistake Notebook",
      subtitle: "Grammar Trends & XP",
      icon: BookOpen,
    },
    {
      id: "drills",
      path: "/drills",
      label: "Daily Drills",
      subtitle: "Twisters & Warm-ups",
      icon: Dumbbell,
    },
    {
      id: "games",
      path: "/games",
      label: "Speech Games",
      subtitle: "Timed Live Challenges",
      icon: Gamepad2,
    },
    {
      id: "history",
      path: "/history",
      label: "History & Goals",
      subtitle: "Streaks & Progress",
      icon: BarChart3,
    },
  ];

  const selectTab = (path) => {
    navigate(path);
    setSidebarOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        {/* Brand */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-3">
            <div className="bg-brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-md shadow-indigo-600/25">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                ClearSpeak AI
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Voice Clarity Studio
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="space-y-1.5">
          <p className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Workspace
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.path)}
                className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-200 ${
                  active
                    ? "bg-gradient-to-r from-indigo-600 to-teal-500 text-white shadow-md shadow-indigo-600/20"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80"
                }`}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    active
                      ? "text-white"
                      : "text-slate-400 group-hover:text-indigo-600 dark:text-slate-500 dark:group-hover:text-teal-400"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-tight">
                    {item.label}
                  </p>
                  <p
                    className={`text-[11px] ${
                      active
                        ? "text-indigo-100"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {item.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Level, XP Progress & Streak Flame */}
        {gamification?.xp_info && (
          <div className="rounded-2xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50/80 via-white to-teal-50/80 p-3.5 dark:border-indigo-900/50 dark:from-indigo-950/35 dark:via-slate-900/60 dark:to-teal-950/30">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                Lv {gamification.xp_info.level} · {gamification.xp_info.title}
              </span>
              {gamification.streak_flame && (
                <span
                  title={gamification.streak_flame.label}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    gamification.streak_flame.active
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                      : "bg-slate-200/80 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  <Flame
                    className={`h-3 w-3 ${
                      gamification.streak_flame.active
                        ? "animate-pulse fill-amber-500 text-amber-500"
                        : ""
                    }`}
                  />
                  {gamification.streak_flame.current_streak}d
                </span>
              )}
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-400 transition-all duration-500"
                style={{ width: `${gamification.xp_info.progress_percent}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              <span>{gamification.xp_info.total_xp} XP</span>
              <span>{gamification.xp_info.xp_needed_for_next} XP to next</span>
            </div>
          </div>
        )}

        {/* Active Session Pill */}
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-800/45">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Active Session
          </p>
          <p className="mt-1 text-xs font-bold capitalize text-slate-800 dark:text-slate-200">
            {practiceMode.replace("_", "-")} Mode
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Max timer:{" "}
            {practiceMode === "free" ? "3:00" : `${practiceDuration}:00`}
          </p>
        </div>
      </div>

      {/* Bottom Controls: Account, Theme Toggle & Backend Status */}
      <div className="space-y-3 border-t border-slate-200/80 pt-4 dark:border-slate-800">
        {user && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={() => logout("")}
              title="Log out"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
            >
              <LogOut className="h-3 w-3" />
              <span>Log out</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80"
          >
            {isDark ? (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-indigo-600" />
            )}
            <span>{isDark ? "Light" : "Dark"}</span>
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? "Unmute sound effects" : "Mute sound effects"}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80"
          >
            {isMuted ? (
              <VolumeX className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            )}
            <span>{isMuted ? "Muted" : "Sound"}</span>
          </button>
        </div>

        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${currentStatus.badge}`}
        >
          <span className="inline-flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${currentStatus.dot}`} />
            <span>{currentStatus.label}</span>
          </span>

          {status === "disconnected" && (
            <button
              type="button"
              onClick={checkBackendHealth}
              className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-slate-800 hover:bg-white dark:bg-slate-900/70 dark:text-slate-200"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="studio-mesh-bg min-h-screen bg-slate-50 text-slate-900 transition-colors duration-300 dark:bg-[#070b14] dark:text-slate-100">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200/85 lg:bg-white/90 lg:backdrop-blur-md dark:lg:border-slate-800/90 dark:lg:bg-slate-900/85">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            >
              {renderSidebarContent()}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/85 bg-white/90 px-4 py-3 backdrop-blur-md lg:hidden dark:border-slate-800/90 dark:bg-slate-900/85">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2">
              <div className="bg-brand-gradient flex h-7 w-7 items-center justify-center rounded-lg text-white">
                <AudioLines className="h-4 w-4" />
              </div>
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                ClearSpeak AI
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${currentStatus.badge}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${currentStatus.dot}`} />
              <span className="hidden sm:inline">{currentStatus.label}</span>
            </span>

            <button
              type="button"
              onClick={toggleMute}
              className="rounded-xl border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              aria-label={isMuted ? "Unmute sound effects" : "Mute sound effects"}
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-rose-500" />
              ) : (
                <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="rounded-xl border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              aria-label="Toggle dark mode"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
            </button>
          </div>
        </header>

        {/* Dashboard Top Bar (Desktop) */}
        <div className="hidden border-b border-slate-200/80 bg-white/75 px-8 py-4 backdrop-blur-md lg:flex lg:items-center lg:justify-between dark:border-slate-800/80 dark:bg-slate-900/55">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              {activeTab === "record"
                ? "Practice Studio"
                : activeTab === "notebook"
                ? "Mistake Notebook"
                : activeTab === "drills"
                ? "Daily Drills"
                : activeTab === "games"
                ? "Speech Games"
                : "History & Goals"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeTab === "record"
                ? "Record speech, see real-time waveform metrics, and coach with Gemini."
                : activeTab === "notebook"
                ? "Track recurring grammar categories over time and practice fixes aloud for XP."
                : activeTab === "drills"
                ? "Warm up your voice with tongue twisters, breath pacing, and weakest-area drills."
                : activeTab === "games"
                ? "Play timed voice fluency challenges powered by the Live Speech Engine."
                : "Track daily streaks, weekly progress, speaking goals, and unlocked badges."}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Signed in as <strong>{user.name}</strong>
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={toggleMute}
              aria-label={isMuted ? "Unmute sound effects" : "Mute sound effects"}
              className="gap-1.5 rounded-full px-3"
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-rose-500" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              )}
              <span>{isMuted ? "Muted" : "Sound"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onToggleTheme}
              className="gap-1.5 rounded-full px-3"
            >
              {isDark ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
              )}
              <span>{isDark ? "Light" : "Dark"}</span>
            </Button>
          </div>
        </div>

        {/* Main Content */}
        <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:py-8 lg:pb-12">
          {status === "disconnected" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-xs text-rose-700 sm:text-sm dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <div>
                <p className="font-semibold">
                  Backend is offline ({errorMessage}).
                </p>
                <p className="mt-1 opacity-90">
                  Start it inside{" "}
                  <code className="rounded bg-rose-100 px-1 dark:bg-rose-900/60">
                    backend
                  </code>{" "}
                  with{" "}
                  <code className="rounded bg-rose-100 px-1.5 py-0.5 dark:bg-rose-900/60">
                    .\.venv\Scripts\python.exe main.py
                  </code>{" "}
                  and click Retry.
                </p>
              </div>
              <Button variant="destructive" size="sm" onClick={checkBackendHealth}>
                Retry Connection
              </Button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeTab === "record" ? (
              <motion.div
                key="studio-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
                className="space-y-6"
              >
                <PracticeModePanel
                  apiBaseUrl={API_BASE_URL}
                  backendConnected={status === "connected"}
                  mode={practiceMode}
                  durationMinutes={practiceDuration}
                  topicData={practiceTopic}
                  scriptText={scriptText}
                  onModeChange={handleModeChange}
                  onDurationChange={handleDurationChange}
                  onScriptTextChange={setScriptText}
                  onTopicGenerated={(topic) => {
                    setPracticeTopic(topic);
                    setPracticeFeedback(null);
                    setPracticeEvalError("");
                  }}
                />

                {/* Centerpiece Recording Studio */}
                <SpeechRecorder
                  apiBaseUrl={API_BASE_URL}
                  backendConnected={status === "connected"}
                  maxSeconds={recorderMaxSeconds}
                  onAnalysisComplete={handleAnalysisComplete}
                  onResetReport={handleResetReport}
                  onAnalyzingChange={setIsAnalyzing}
                  audioElementRef={audioElementRef}
                  onSessionAudioChange={setSessionAudioUrl}
                  onPlaybackTimeChange={setActiveAudioTime}
                />

                {analysisResult?.is_sample && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                    <span>
                      Showing a <strong>Sample Demo Report</strong> (not saved to
                      History) so you can preview the animated clarity gauge,
                      charts, and AI Coach.
                    </span>
                    <button
                      type="button"
                      onClick={handleResetReport}
                      className="font-semibold underline hover:opacity-80"
                    >
                      Dismiss sample
                    </button>
                  </div>
                )}

                {isAnalyzing && !analysisResult && <ReportLoadingSkeleton />}

                {!isAnalyzing && !analysisResult && (
                  <EmptyState
                    icon={Sparkles}
                    title="Your speech clarity report appears here"
                    description="Record or upload a short clip above to unlock your animated clarity gauge, pace metrics, highlighted filler words, and PDF export — or preview a demo right now."
                    action={
                      <Button variant="outline" onClick={handleLoadSampleReport}>
                        <Sparkles className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                        <span>Preview Sample Report</span>
                      </Button>
                    }
                  />
                )}

                {analysisResult &&
                  practiceMode !== "free" &&
                  practiceTopic?.topic && (
                    <PracticeFeedbackCard
                      topic={practiceTopic.topic}
                      originalTranscript={analysisResult.transcript?.text || ""}
                      feedback={practiceFeedback}
                      isLoading={practiceEvalLoading}
                      error={practiceEvalError}
                      onRetry={() =>
                        evaluatePracticeAnswer(analysisResult, practiceTopic)
                      }
                    />
                  )}

                {analysisResult?.xp_earned > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-white to-teal-50/90 p-4 shadow-sm dark:border-indigo-900/60 dark:from-indigo-950/45 dark:via-slate-900 dark:to-teal-950/35"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="bg-brand-gradient flex h-9 w-9 items-center justify-center rounded-xl text-white">
                          <Zap className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                            +{analysisResult.xp_earned} XP Earned!
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {analysisResult.xp_info
                              ? `Level ${analysisResult.xp_info.level} (${analysisResult.xp_info.total_xp} total XP)`
                              : "Progress saved"}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(analysisResult.xp_reasons || []).map((r, i) => (
                          <Badge key={i} variant="brand">
                            {r.label} (+{r.xp})
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}

                {analysisResult?.newly_unlocked_badges?.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: -8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 280, damping: 20 }}
                    className="rounded-2xl border border-teal-300/80 bg-gradient-to-r from-indigo-50/90 via-white to-teal-50/90 p-4 shadow-md dark:border-teal-800/60 dark:from-indigo-950/50 dark:via-slate-900 dark:to-teal-950/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <motion.div
                          initial={{ rotate: -15, scale: 0.7 }}
                          animate={{ rotate: [0, -8, 8, 0], scale: [1, 1.15, 1] }}
                          transition={{ duration: 0.6 }}
                          className="bg-brand-gradient flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                        >
                          <Award className="h-5 w-5" />
                        </motion.div>
                        <div>
                          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                            New Badge{analysisResult.newly_unlocked_badges.length > 1 ? "s" : ""} Unlocked!
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {analysisResult.newly_unlocked_badges.map((b) => (
                              <span
                                key={b.id}
                                className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200"
                              >
                                <Sparkles className="h-3 w-3" />
                                {b.title}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate("/history")}
                      >
                        View Badges
                      </Button>
                    </div>
                  </motion.div>
                )}

                {analysisResult && (
                  <AnalysisReport
                    result={analysisResult}
                    practiceFeedback={practiceFeedback}
                    backendConnected={status === "connected"}
                    isDark={isDark}
                    hasSessionAudio={Boolean(
                      sessionAudioUrl && !analysisResult?.is_sample
                    )}
                    activeAudioTime={activeAudioTime}
                    onWordClick={handleWordClick}
                  />
                )}

                {analysisResult && (
                  <ScriptComparisonCard
                    transcriptText={analysisResult.transcript?.text || ""}
                    initialScript={practiceMode === "script" ? scriptText : ""}
                    initialDiff={scriptDiffResult}
                    backendConnected={status === "connected"}
                  />
                )}

                <CoachChatPanel
                  key={
                    analysisResult && !analysisResult.is_sample
                      ? analysisResult.attempt_id ||
                        analysisResult.created_at ||
                        "report"
                      : "default-coach"
                  }
                  apiBaseUrl={API_BASE_URL}
                  backendConnected={status === "connected"}
                  result={analysisResult}
                  onLoadSampleReport={handleLoadSampleReport}
                />

                {/* Daily Challenges Strip */}
                {gamification?.daily_challenges?.length > 0 && (
                  <Card className="p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Zap className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          Today&apos;s Daily Challenges
                        </h3>
                      </div>
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {
                          gamification.daily_challenges.filter((c) => c.completed)
                            .length
                        }{" "}
                        / {gamification.daily_challenges.length} completed
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      {gamification.daily_challenges.map((ch) => (
                        <div
                          key={ch.id}
                          className={`rounded-xl border p-3.5 transition ${
                            ch.completed
                              ? "border-teal-300/80 bg-teal-50/60 dark:border-teal-800/60 dark:bg-teal-950/25"
                              : "border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/45"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {ch.title}
                            </span>
                            <Badge variant={ch.completed ? "teal" : "indigo"}>
                              {ch.completed ? (
                                <>
                                  <CheckCircle2 className="h-3 w-3" />
                                  Done
                                </>
                              ) : (
                                `+${ch.xp_reward} XP`
                              )}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {ch.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </motion.div>
            ) : activeTab === "notebook" ? (
              <motion.div
                key="notebook-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
              >
                <MistakeNotebookPage
                  backendConnected={status === "connected"}
                  isDark={isDark}
                  onXpReward={notifyXpReward}
                />
              </motion.div>
            ) : activeTab === "drills" ? (
              <motion.div
                key="drills-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
              >
                <DrillsPage backendConnected={status === "connected"} />
              </motion.div>
            ) : activeTab === "games" ? (
              <motion.div
                key="games-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
              >
                <GamesPage backendConnected={status === "connected"} />
              </motion.div>
            ) : (
              <motion.div
                key="history-tab"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
              >
                <HistoryPage
                  apiBaseUrl={API_BASE_URL}
                  backendConnected={status === "connected"}
                  isDark={isDark}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Level-Up Celebration Modal */}
        <LevelUpModal
          levelUpEvent={levelUpEvent}
          onClose={() => setLevelUpEvent(null)}
        />

        {/* Mobile Bottom Tab Navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-slate-200/85 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.path)}
                className={`flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-xs font-semibold transition ${
                  active
                    ? "text-indigo-600 dark:text-teal-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>
                  {item.id === "record"
                    ? "Studio"
                    : item.id === "notebook"
                    ? "Notebook"
                    : item.id === "drills"
                    ? "Drills"
                    : item.id === "games"
                    ? "Games"
                    : "History"}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const isDark = theme === "dark";

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    window.localStorage.setItem("clearspeak-theme", theme);
  }, [theme, isDark]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={<AuthPage isDark={isDark} onToggleTheme={toggleTheme} />}
          />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardShell isDark={isDark} onToggleTheme={toggleTheme} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/notebook"
            element={
              <ProtectedRoute>
                <DashboardShell isDark={isDark} onToggleTheme={toggleTheme} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/drills"
            element={
              <ProtectedRoute>
                <DashboardShell isDark={isDark} onToggleTheme={toggleTheme} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/games"
            element={
              <ProtectedRoute>
                <DashboardShell isDark={isDark} onToggleTheme={toggleTheme} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/history"
            element={
              <ProtectedRoute>
                <DashboardShell isDark={isDark} onToggleTheme={toggleTheme} />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
