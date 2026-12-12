import { useCallback, useEffect, useState } from "react";
import AnalysisReport from "./components/AnalysisReport";
import CoachChatPanel from "./components/CoachChatPanel";
import HistoryPage from "./components/HistoryPage";
import PracticeFeedbackCard from "./components/PracticeFeedbackCard";
import PracticeModePanel from "./components/PracticeModePanel";
import SpeechRecorder from "./components/SpeechRecorder";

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
};

export default function App() {
  const [activeTab, setActiveTab] = useState("record"); // "record" | "history"
  const [status, setStatus] = useState("checking"); // "checking" | "connected" | "disconnected"
  const [errorMessage, setErrorMessage] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);

  // Practice mode state
  const [practiceMode, setPracticeMode] = useState("free");
  const [practiceDuration, setPracticeDuration] = useState(1);
  const [practiceTopic, setPracticeTopic] = useState(null);
  const [practiceFeedback, setPracticeFeedback] = useState(null);
  const [practiceEvalLoading, setPracticeEvalLoading] = useState(false);
  const [practiceEvalError, setPracticeEvalError] = useState("");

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

  useEffect(() => {
    checkBackendHealth();
  }, [checkBackendHealth]);

  const evaluatePracticeAnswer = useCallback(
    async (reportData, topicOverride = practiceTopic) => {
      if (
        practiceMode === "free" ||
        !topicOverride?.topic ||
        !reportData?.transcript?.text
      ) {
        return;
      }

      setPracticeEvalLoading(true);
      setPracticeEvalError("");
      setPracticeFeedback(null);

      try {
        const response = await fetch(`${API_BASE_URL}/practice/evaluate`, {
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
    [practiceMode, practiceDuration, practiceTopic]
  );

  const handleAnalysisComplete = (data) => {
    setAnalysisResult(data);
    if (practiceMode !== "free" && practiceTopic?.topic) {
      evaluatePracticeAnswer(data, practiceTopic);
    }
  };

  const handleResetReport = () => {
    setAnalysisResult(null);
    setPracticeFeedback(null);
    setPracticeEvalError("");
  };

  const handleModeChange = (nextMode) => {
    setPracticeMode(nextMode);
    setPracticeTopic(null);
    setPracticeFeedback(null);
    setPracticeEvalError("");
  };

  const handleDurationChange = (mins) => {
    setPracticeDuration(mins);
    setPracticeTopic(null);
    setPracticeFeedback(null);
    setPracticeEvalError("");
  };

  const recorderMaxSeconds =
    practiceMode === "free" ? 180 : practiceDuration * 60;

  const statusStyles = {
    checking: {
      badge: "bg-amber-100 text-amber-800 border-amber-200",
      dot: "bg-amber-500 animate-pulse",
      label: "Checking...",
    },
    connected: {
      badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
      dot: "bg-emerald-500",
      label: "Backend Connected",
    },
    disconnected: {
      badge: "bg-rose-100 text-rose-800 border-rose-200",
      dot: "bg-rose-500",
      label: "Backend Disconnected",
    },
  };

  const current = statusStyles[status];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white">
              CS
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight sm:text-lg">
                ClearSpeak AI
              </h1>
              <p className="text-xs text-slate-500">
                Speech Feedback &amp; Clarity Coach
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Navigation Tabs */}
            <nav className="flex rounded-lg bg-slate-100 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setActiveTab("record")}
                className={`cursor-pointer rounded-md px-3 py-1.5 transition ${
                  activeTab === "record"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Record
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={`cursor-pointer rounded-md px-3 py-1.5 transition ${
                  activeTab === "history"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                History
              </button>
            </nav>

            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${current.badge}`}
            >
              <span className={`h-2 w-2 rounded-full ${current.dot}`} />
              {current.label}
            </span>

            {status === "disconnected" && (
              <button
                type="button"
                onClick={checkBackendHealth}
                className="cursor-pointer rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
        {status === "disconnected" && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 sm:text-sm">
            <p className="font-medium">
              Backend is offline ({errorMessage}).
            </p>
            <p className="mt-1 text-rose-600">
              Start it inside{" "}
              <code className="rounded bg-rose-100 px-1">backend</code> with{" "}
              <code className="rounded bg-rose-100 px-1.5 py-0.5">
                .\.venv\Scripts\python.exe main.py
              </code>{" "}
              and click Retry.
            </p>
          </div>
        )}

        {activeTab === "record" ? (
          <>
            <PracticeModePanel
              apiBaseUrl={API_BASE_URL}
              backendConnected={status === "connected"}
              mode={practiceMode}
              durationMinutes={practiceDuration}
              topicData={practiceTopic}
              onModeChange={handleModeChange}
              onDurationChange={handleDurationChange}
              onTopicGenerated={(topic) => {
                setPracticeTopic(topic);
                setPracticeFeedback(null);
                setPracticeEvalError("");
              }}
            />

            <SpeechRecorder
              apiBaseUrl={API_BASE_URL}
              backendConnected={status === "connected"}
              maxSeconds={recorderMaxSeconds}
              onAnalysisComplete={handleAnalysisComplete}
              onResetReport={handleResetReport}
            />

            {analysisResult?.is_sample && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                <span>
                  Showing a <strong>Sample Demo Report</strong> (not saved to
                  History) so you can preview the charts and test the AI Coach.
                </span>
                <button
                  type="button"
                  onClick={handleResetReport}
                  className="cursor-pointer font-semibold underline hover:text-amber-950"
                >
                  Dismiss sample
                </button>
              </div>
            )}

            {analysisResult && practiceMode !== "free" && practiceTopic?.topic && (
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

            {analysisResult && (
              <AnalysisReport
                result={analysisResult}
                practiceFeedback={practiceFeedback}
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
              onLoadSampleReport={() => {
                setAnalysisResult(SAMPLE_REPORT);
                if (practiceMode !== "free" && practiceTopic?.topic) {
                  evaluatePracticeAnswer(SAMPLE_REPORT, practiceTopic);
                }
                return SAMPLE_REPORT;
              }}
            />
          </>
        ) : (
          <HistoryPage
            apiBaseUrl={API_BASE_URL}
            backendConnected={status === "connected"}
          />
        )}
      </main>
    </div>
  );
}
