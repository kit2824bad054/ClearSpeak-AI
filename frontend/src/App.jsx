import { useCallback, useEffect, useState } from "react";
import AnalysisReport from "./components/AnalysisReport";
import HistoryPage from "./components/HistoryPage";
import SpeechRecorder from "./components/SpeechRecorder";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

export default function App() {
  const [activeTab, setActiveTab] = useState("record"); // "record" | "history"
  const [status, setStatus] = useState("checking"); // "checking" | "connected" | "disconnected"
  const [errorMessage, setErrorMessage] = useState("");
  const [analysisResult, setAnalysisResult] = useState(null);

  const checkBackendHealth = useCallback(async () => {
    setStatus("checking");
    setErrorMessage("");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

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
            <SpeechRecorder
              apiBaseUrl={API_BASE_URL}
              backendConnected={status === "connected"}
              onAnalysisComplete={(data) => setAnalysisResult(data)}
              onResetReport={() => setAnalysisResult(null)}
            />
            {analysisResult && <AnalysisReport result={analysisResult} />}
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
