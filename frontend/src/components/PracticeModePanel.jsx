import { AnimatePresence, motion } from "framer-motion";
import {
  Briefcase,
  Clock,
  FileText,
  Loader2,
  Mic,
  Presentation,
  RefreshCw,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

const MODES = [
  { id: "free", label: "Free Practice", icon: Mic },
  { id: "script", label: "Script Mode", icon: FileText },
  { id: "interview", label: "Interview", icon: Briefcase },
  { id: "presentation", label: "Presentation", icon: Presentation },
  { id: "self_introduction", label: "Self-introduction", icon: UserRound },
];

export default function PracticeModePanel({
  apiBaseUrl,
  backendConnected,
  mode,
  durationMinutes,
  topicData,
  scriptText = "",
  onModeChange,
  onDurationChange,
  onTopicGenerated,
  onScriptTextChange,
}) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const { authFetch } = useAuth();

  const isGuidedMode = mode !== "free" && mode !== "script";
  const isScriptMode = mode === "script";

  const handleGenerateTopic = async (
    targetMode = mode,
    targetDuration = durationMinutes
  ) => {
    if (targetMode === "free" || targetMode === "script" || isGenerating) return;
    if (!backendConnected) {
      setError(
        "Backend is disconnected. Start the backend server and click Retry at the top."
      );
      return;
    }

    setIsGenerating(true);
    setError("");

    try {
      const response = await authFetch("/practice/topic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: targetMode,
          duration_minutes: targetDuration,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          data?.detail || `Could not generate topic (HTTP ${response.status}).`
        );
      }

      onTopicGenerated(data);
    } catch (err) {
      setError(err.message || "Failed to generate topic.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            Practice Mode
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            Pick free speaking or a guided Gemini topic with structure feedback.
          </p>
        </div>

        {isGuidedMode && (
          <div className="inline-flex w-fit items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800/90">
            {[1, 2].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => onDurationChange(mins)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
                  durationMinutes === mins
                    ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-teal-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Clock className="h-3 w-3" />
                {mins} Min
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mode Buttons */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {MODES.map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setError("");
                onModeChange(item.id);
              }}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-all duration-200 sm:justify-start sm:text-sm ${
                active
                  ? "border-transparent bg-gradient-to-r from-indigo-600 to-teal-500 text-white shadow-md shadow-indigo-600/20"
                  : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-teal-500/40 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Script Mode Editor */}
      <AnimatePresence>
        {isScriptMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-4 rounded-2xl border border-teal-200/70 bg-gradient-to-br from-indigo-50/60 via-white to-teal-50/70 p-4 dark:border-teal-900/50 dark:from-indigo-950/35 dark:via-slate-900/70 dark:to-teal-950/30">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <Badge variant="teal">
                  <FileText className="h-3 w-3" />
                  Script Teleprompter &amp; Word Diff
                </Badge>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {scriptText.trim()
                    ? `${scriptText.trim().split(/\s+/).length} words`
                    : "Paste your script before recording"}
                </span>
              </div>
              <textarea
                rows={4}
                value={scriptText}
                onChange={(e) => onScriptTextChange?.(e.target.value)}
                placeholder="Paste your presentation, pitch, or reading passage here. After recording, ClearSpeak highlights missed, added, and changed words..."
                className="w-full rounded-xl border border-slate-200 bg-white/95 p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Topic Generator & Display */}
      <AnimatePresence>
        {isGuidedMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-4 rounded-2xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50/80 via-white to-teal-50/70 p-4 dark:border-indigo-900/60 dark:from-indigo-950/40 dark:via-slate-900/70 dark:to-teal-950/30">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Badge variant="brand">
                  <Sparkles className="h-3 w-3" />
                  {MODES.find((m) => m.id === mode)?.label} &middot;{" "}
                  {durationMinutes} min
                </Badge>

                <Button
                  size="sm"
                  variant={topicData ? "outline" : "default"}
                  onClick={() => handleGenerateTopic(mode, durationMinutes)}
                  disabled={isGenerating}
                  className="w-fit"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Generating...</span>
                    </>
                  ) : topicData ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>New Topic</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Generate Topic</span>
                    </>
                  )}
                </Button>
              </div>

              {isGenerating ? (
                <div className="mt-3 space-y-2">
                  <Skeleton className="h-5 w-4/5" />
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3.5 w-1/2" />
                </div>
              ) : topicData ? (
                <div className="mt-3 space-y-2.5">
                  <p className="text-sm font-bold text-slate-900 sm:text-base dark:text-white">
                    {topicData.topic}
                  </p>

                  {topicData.outline_hints?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Suggested structure:
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-700 dark:text-slate-300">
                        {topicData.outline_hints.map((hint, idx) => (
                          <li key={idx}>{hint}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-300">
                  Click <strong>Generate Topic</strong> to get an AI prompt for
                  your {durationMinutes}-minute{" "}
                  {MODES.find((m) => m.id === mode)?.label.toLowerCase()} answer.
                </p>
              )}

              {error && (
                <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {error}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
