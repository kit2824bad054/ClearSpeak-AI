import { motion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  FileDiff,
  Loader2,
  MinusCircle,
  PlusCircle,
  RefreshCw,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export default function ScriptComparisonCard({
  transcriptText,
  initialScript = "",
  initialDiff = null,
  backendConnected = false,
}) {
  const [scriptInput, setScriptInput] = useState(initialScript);
  const [diffResult, setDiffResult] = useState(initialDiff);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isOpen, setIsOpen] = useState(Boolean(initialScript || initialDiff));
  const { authFetch } = useAuth();

  useEffect(() => {
    setScriptInput(initialScript);
    setDiffResult(initialDiff);
    if (initialScript || initialDiff) {
      setIsOpen(true);
    }
  }, [initialScript, initialDiff]);

  const runComparison = async (targetScript = scriptInput) => {
    const cleanedScript = targetScript.trim();
    const cleanedTranscript = (transcriptText || "").trim();
    if (!cleanedScript || !cleanedTranscript) {
      setError("Paste a script first to compare against your transcript.");
      return;
    }
    if (!backendConnected) {
      setError("Backend is disconnected. Reconnect before checking script diff.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const response = await authFetch("/analyze/script-diff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script: cleanedScript,
          transcript: cleanedTranscript,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not compare script.");
      }
      setDiffResult(data);
    } catch (err) {
      setError(err.message || "Failed to compare script.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <FileDiff className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-teal-400" />
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Script Mode Comparison
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compare your pasted script against what you actually said to spot
              missed, added, and changed words.
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsOpen((prev) => !prev)}
          className="w-fit"
        >
          {isOpen ? "Hide Script Checker" : "Compare With Script"}
        </Button>
      </div>

      {isOpen && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 space-y-4"
        >
          <div className="space-y-2">
            <label
              htmlFor="report-script-input"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              Reference Script
            </label>
            <textarea
              id="report-script-input"
              rows={3}
              value={scriptInput}
              onChange={(e) => setScriptInput(e.target.value)}
              placeholder="Paste your prepared script here to check missed, added, and changed words..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                size="sm"
                onClick={() => runComparison(scriptInput)}
                disabled={loading || !scriptInput.trim()}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Comparing...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{diffResult ? "Re-compare Script" : "Check Script Accuracy"}</span>
                  </>
                )}
              </Button>

              {diffResult && (
                <Badge
                  variant={
                    diffResult.accuracy_percent >= 85
                      ? "teal"
                      : diffResult.accuracy_percent >= 60
                      ? "indigo"
                      : "warning"
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Script Match: {diffResult.accuracy_percent}%
                </Badge>
              )}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {diffResult && (
            <div className="space-y-4">
              {/* Counts Summary */}
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 dark:border-rose-900/50 dark:bg-rose-950/30">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                    Missed
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-rose-900 tabular-nums dark:text-rose-200">
                    {diffResult.missed_count}
                  </p>
                </div>
                <div className="rounded-xl border border-teal-200/80 bg-teal-50/70 p-3 dark:border-teal-900/50 dark:bg-teal-950/30">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    Added
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-teal-900 tabular-nums dark:text-teal-200">
                    {diffResult.added_count}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    Changed
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-amber-900 tabular-nums dark:text-amber-200">
                    {diffResult.changed_count}
                  </p>
                </div>
              </div>

              {/* Legend & Word-by-Word Inline Diff */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="mb-3 flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <MinusCircle className="h-3.5 w-3.5 text-rose-600" /> Missed
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <PlusCircle className="h-3.5 w-3.5 text-teal-600" /> Added
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <RefreshCw className="h-3.5 w-3.5 text-amber-600" /> Changed
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-2 text-sm leading-relaxed">
                  {(diffResult.aligned_diff || []).map((item, idx) => {
                    if (item.type === "equal") {
                      return (
                        <span
                          key={idx}
                          className="text-slate-800 dark:text-slate-200"
                        >
                          {item.spoken_word}
                        </span>
                      );
                    }
                    if (item.type === "missed") {
                      return (
                        <span
                          key={idx}
                          title="Missed from script"
                          className="rounded-md border border-rose-300/80 bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-800 line-through dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200"
                        >
                          {item.script_word}
                        </span>
                      );
                    }
                    if (item.type === "added") {
                      return (
                        <span
                          key={idx}
                          title="Added (not in script)"
                          className="rounded-md border border-teal-300/80 bg-teal-100 px-1.5 py-0.5 text-xs font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-200"
                        >
                          +{item.spoken_word}
                        </span>
                      );
                    }
                    return (
                      <span
                        key={idx}
                        title={`Script had "${item.script_word}", you said "${item.spoken_word}"`}
                        className="rounded-md border border-amber-300/80 bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-200"
                      >
                        <span className="line-through opacity-70">
                          {item.script_word}
                        </span>{" "}
                        &rarr; {item.spoken_word}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </Card>
  );
}
