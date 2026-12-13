import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Loader2,
  Mic,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Volume2,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { useLiveSpeechEngine } from "../hooks/useLiveSpeechEngine";
import { evaluateSpokenSentenceMatch } from "../utils/grammarHelpers";
import { playBuzzerSound } from "../utils/soundEffects";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { Skeleton } from "./ui/skeleton";

function WeeklyChartTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="font-bold text-slate-900 dark:text-white">{label}</p>
      <p className="mt-1 text-indigo-600 dark:text-teal-400">
        Grammar Score:{" "}
        {row?.avg_score !== null && row?.avg_score !== undefined
          ? `${row.avg_score} / 100`
          : "No checks"}
      </p>
      <p className="text-violet-600 dark:text-violet-400">
        Mistakes logged: {row?.mistake_count ?? 0} ({row?.checks_count ?? 0} check
        {row?.checks_count === 1 ? "" : "s"})
      </p>
    </div>
  );
}

function CategoryCountTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  const count = payload[0]?.value ?? 0;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="font-bold text-slate-900 dark:text-white">{label}</p>
      <p className="mt-0.5 text-violet-600 dark:text-violet-400">
        {count} mistake{count === 1 ? "" : "s"}
      </p>
    </div>
  );
}

export default function MistakeNotebookPage({
  backendConnected = false,
  isDark = false,
  onXpReward = null,
}) {
  const { authFetch } = useAuth();
  const [notebook, setNotebook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [practiceTarget, setPracticeTarget] = useState(null);

  // Practice speech evaluation state
  const [checkResult, setCheckResult] = useState(null);
  const [awardingXp, setAwardingXp] = useState(false);
  const [practiceError, setPracticeError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [isTtsSpeaking, setIsTtsSpeaking] = useState(false);

  const speechEngine = useLiveSpeechEngine({ lang: "en-US" });

  const loadNotebook = useCallback(async () => {
    if (!backendConnected) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await authFetch("/grammar/notebook");
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not load Mistake Notebook.");
      }
      setNotebook(data);
      setSelectedCategory((prev) => {
        if (prev && data.categories?.some((c) => c.category === prev)) {
          return prev;
        }
        return data.categories?.[0]?.category || "";
      });
    } catch (err) {
      setError(err.message || "Could not load Mistake Notebook.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, backendConnected]);

  useEffect(() => {
    loadNotebook();
  }, [loadNotebook]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const practiceQueue = useMemo(
    () => (Array.isArray(notebook?.practice_queue) ? notebook.practice_queue : []),
    [notebook]
  );

  const activePracticeItem = useMemo(() => {
    if (practiceTarget) {
      const refreshed = practiceQueue.find((m) => m.id === practiceTarget.id);
      return refreshed || practiceTarget;
    }
    if (practiceQueue.length === 0) return null;
    return practiceQueue[practiceIndex % practiceQueue.length];
  }, [practiceTarget, practiceQueue, practiceIndex]);

  const activeCategoryData = useMemo(() => {
    const categories = Array.isArray(notebook?.categories)
      ? notebook.categories
      : [];
    return (
      categories.find((c) => c.category === selectedCategory) ||
      categories[0] ||
      null
    );
  }, [notebook, selectedCategory]);

  const speakSentence = (sentence) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setPracticeError("Text-to-speech is not supported in this browser.");
      return;
    }
    if (!sentence) return;
    if (isTtsSpeaking) {
      window.speechSynthesis.cancel();
      setIsTtsSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(sentence);
    utter.lang = "en-US";
    utter.rate = 0.95;
    utter.onend = () => setIsTtsSpeaking(false);
    utter.onerror = () => setIsTtsSpeaking(false);
    setIsTtsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const selectPracticeMistake = (mistake) => {
    speechEngine.stop();
    speechEngine.reset();
    setCheckResult(null);
    setPracticeError("");
    setPracticeTarget(mistake);
  };

  const nextPracticeMistake = () => {
    if (practiceQueue.length === 0) return;
    speechEngine.stop();
    speechEngine.reset();
    setCheckResult(null);
    setPracticeError("");
    setPracticeTarget(null);
    setPracticeIndex((prev) => (prev + 1) % practiceQueue.length);
  };

  const handleStartSpeaking = async () => {
    setCheckResult(null);
    setPracticeError("");
    speechEngine.reset();
    await speechEngine.start();
  };

  const handleStopAndCheck = async () => {
    speechEngine.stop();
    if (!activePracticeItem) return;

    const spokenText = (speechEngine.transcript?.fullText || "").trim();
    const targetSentence =
      activePracticeItem.corrected_sentence || activePracticeItem.corrected || "";
    const evaluation = evaluateSpokenSentenceMatch(targetSentence, spokenText);

    if (!spokenText) {
      setPracticeError(
        "No words were heard yet. Click Start Speaking, say the corrected sentence aloud, and try again."
      );
      return;
    }

    if (!evaluation.passed) {
      playBuzzerSound();
      setCheckResult({
        ...evaluation,
        spokenText,
        xpEarned: 0,
        xpReasons: [],
      });
      return;
    }

    setAwardingXp(true);
    setPracticeError("");
    try {
      const response = await authFetch("/grammar/practice/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mistake_id: activePracticeItem.id,
          target_sentence: targetSentence,
          spoken_text: spokenText,
          accuracy: evaluation.accuracy,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not award XP.");
      }
      setCheckResult({
        ...evaluation,
        spokenText,
        xpEarned: data.xp_earned ?? 0,
        xpReasons: data.xp_reasons || [],
      });
      onXpReward?.(data);
      await loadNotebook();
    } catch (err) {
      setPracticeError(err.message || "Could not save practice completion.");
    } finally {
      setAwardingXp(false);
    }
  };

  const handleDeleteMistake = async (id) => {
    setDeletingId(id);
    try {
      const response = await authFetch(`/grammar/mistakes/${id}`, {
        method: "DELETE",
      });
      if (response.ok) {
        if (practiceTarget?.id === id) {
          setPracticeTarget(null);
        }
        await loadNotebook();
      }
    } finally {
      setDeletingId(null);
    }
  };

  const axisColor = isDark ? "#94a3b8" : "#475569";
  const gridColor = isDark ? "#1e293b" : "#e2e8f0";

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (!backendConnected) {
    return (
      <EmptyState
        icon={BookOpen}
        title="Connect the backend to open your Mistake Notebook"
        description="Start the FastAPI backend to load your saved grammar mistakes, weekly improvement chart, and spoken XP practice."
      />
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold">Could not load Mistake Notebook</p>
            <p className="mt-0.5 text-xs">{error}</p>
          </div>
          <Button variant="outline" size="sm" onClick={loadNotebook}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      )}

      {/* Top Insight & KPI Summary */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand">
                <BookOpen className="h-3 w-3" />
                Personal Mistake Notebook
              </Badge>
              {notebook?.top_category && (
                <Badge variant="warning" className="uppercase">
                  Top focus: {notebook.top_category}
                </Badge>
              )}
            </div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl dark:text-white">
              {notebook?.summary_insight ||
                "Track recurring spoken grammar habits over time."}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every checked transcript logs your spoken grammar mistakes per account
              so you can practice fixes aloud and watch your weekly score climb.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:min-w-[300px]">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-center dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Mistakes
              </p>
              <p className="mt-0.5 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                {notebook?.total_mistakes ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-center dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Mastered
              </p>
              <p className="mt-0.5 text-2xl font-extrabold text-teal-600 tabular-nums dark:text-teal-400">
                {notebook?.mastered_mistakes ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-center dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Latest Score
              </p>
              <p className="mt-0.5 text-2xl font-extrabold text-indigo-600 tabular-nums dark:text-indigo-400">
                {notebook?.weekly_stats?.latest_score ?? "--"}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Weekly Grammar Improvement Chart + Say-It-Aloud Practice Split */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Weekly Grammar Improvement Chart */}
        <Card className="p-5 sm:p-6 lg:col-span-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <TrendingUp className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                Weekly Grammar Improvement
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily average grammar score (line) and logged mistakes (bars) over
                the past 7 days.
              </p>
            </div>
            {notebook?.weekly_stats?.improvement_delta !== 0 &&
              notebook?.weekly_stats?.improvement_delta !== undefined && (
                <Badge
                  variant={
                    notebook.weekly_stats.improvement_delta > 0
                      ? "teal"
                      : "warning"
                  }
                >
                  {notebook.weekly_stats.improvement_delta > 0 ? "+" : ""}
                  {notebook.weekly_stats.improvement_delta} pts this week
                </Badge>
              )}
          </div>

          {notebook?.checks_count > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={notebook.weekly_improvement}
                  margin={{ top: 10, right: 12, left: -14, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={gridColor}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="score"
                    domain={[0, 100]}
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="mistakes"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<WeeklyChartTooltip />} />
                  <Bar
                    yAxisId="mistakes"
                    dataKey="mistake_count"
                    fill="#8b5cf6"
                    opacity={0.45}
                    radius={[6, 6, 0, 0]}
                    barSize={22}
                    name="Mistakes"
                  />
                  <Line
                    yAxisId="score"
                    type="monotone"
                    dataKey="avg_score"
                    stroke="#14b8a6"
                    strokeWidth={3}
                    dot={{ r: 4, fill: "#4f46e5", strokeWidth: 2, stroke: "#fff" }}
                    connectNulls
                    name="Grammar Score"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-800">
              <TrendingUp className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                No weekly grammar checks yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Analyze a recording or uploaded clip in Practice Studio to start
                charting your weekly grammar improvement.
              </p>
            </div>
          )}
        </Card>

        {/* Say-It-Aloud Practice Mode (Web Speech Engine + XP) */}
        <Card className="p-5 sm:p-6 lg:col-span-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                Practice Corrected Sentences Aloud
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Say the fixed sentence cleanly into your mic to check it with the
                live speech engine and earn +25–35 XP.
              </p>
            </div>

            {practiceQueue.length > 1 && (
              <Button variant="outline" size="sm" onClick={nextPracticeMistake}>
                <span>Next Sentence</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          {!activePracticeItem ? (
            <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-800">
              <Award className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Your practice queue is empty
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Once grammar mistakes are saved from your speech reports, they will
                appear here ready to practice aloud.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-violet-200/80 bg-violet-50/70 p-4 dark:border-violet-800/60 dark:bg-violet-950/35">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="indigo" className="uppercase">
                      {activePracticeItem.category}
                    </Badge>
                    {activePracticeItem.mastered && (
                      <Badge variant="teal">
                        <CheckCircle2 className="h-3 w-3" />
                        Mastered
                      </Badge>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      speakSentence(activePracticeItem.corrected_sentence)
                    }
                  >
                    {isTtsSpeaking ? (
                      <>
                        <Square className="h-3 w-3 fill-current text-rose-600" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                        <span>Hear It</span>
                      </>
                    )}
                  </Button>
                </div>

                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Read this corrected sentence aloud:
                </p>
                <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                  &ldquo;{activePracticeItem.corrected_sentence}&rdquo;
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Original:{" "}
                  <span className="line-through opacity-80">
                    {activePracticeItem.flagged_sentence}
                  </span>{" "}
                  · Fix: {activePracticeItem.reason}
                </p>
              </div>

              {/* Unsupported Web Speech API Fallback */}
              {speechEngine.status === "unsupported" ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {speechEngine.error}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {speechEngine.status !== "listening" ? (
                      <Button
                        onClick={handleStartSpeaking}
                        disabled={awardingXp}
                      >
                        <Mic className="h-4 w-4" />
                        <span>Start Speaking</span>
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        onClick={handleStopAndCheck}
                        disabled={awardingXp}
                        className="bg-rose-600 hover:bg-rose-700"
                      >
                        {awardingXp ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Square className="h-4 w-4 fill-current" />
                        )}
                        <span>Stop &amp; Check Speech</span>
                      </Button>
                    )}

                    {speechEngine.status === "listening" && (
                      <div className="flex flex-1 items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-teal-400 transition-all duration-100"
                            style={{ width: `${speechEngine.volumeLevel}%` }}
                          />
                        </div>
                        <span className="text-xs font-medium text-indigo-600 dark:text-teal-400">
                          Listening...
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Live Recognized Transcript Preview */}
                  {(speechEngine.transcript.fullText ||
                    speechEngine.status === "listening") && (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                      <span className="font-semibold text-slate-500 dark:text-slate-400">
                        You spoke:{" "}
                      </span>
                      <span>
                        {speechEngine.transcript.fullText ||
                          "Listening for your voice..."}
                      </span>
                    </div>
                  )}

                  {(practiceError || speechEngine.error) && (
                    <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                      {practiceError || speechEngine.error}
                    </p>
                  )}

                  <AnimatePresence>
                    {checkResult && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className={`rounded-xl border p-3.5 text-xs ${
                          checkResult.passed
                            ? "border-teal-200 bg-teal-50/90 text-teal-900 dark:border-teal-800 dark:bg-teal-950/45 dark:text-teal-100"
                            : "border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-800 dark:bg-amber-950/45 dark:text-amber-100"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-bold">
                            {checkResult.passed
                              ? `Awesome! ${checkResult.accuracy}% match`
                              : `Almost there (${checkResult.accuracy}% match — need 70%+)`}
                          </p>
                          {checkResult.xpEarned > 0 && (
                            <Badge variant="teal">
                              <Zap className="h-3 w-3" />+{checkResult.xpEarned} XP
                            </Badge>
                          )}
                        </div>
                        {checkResult.missedWords?.length > 0 && (
                          <p className="mt-1 opacity-85">
                            Missed/unclear words:{" "}
                            {checkResult.missedWords.join(", ")}
                          </p>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          )}
        </Card>
      </section>

      {/* Recurring Errors Grouped by Category + Counts Over Time */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Recurring Mistakes by Category
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pick a grammar category to view daily counts over time and drill
              saved fixes.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={loadNotebook}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </Button>
        </div>

        {!notebook?.categories?.length ? (
          <EmptyState
            icon={CheckCircle2}
            title="No recurring grammar mistakes logged yet"
            description="Analyze a speech clip in Practice Studio first. Any detected spoken grammar issues will appear here grouped by category."
          />
        ) : (
          <div className="space-y-6">
            {/* Category Tabs Ordered by Highest Count */}
            <div className="flex flex-wrap gap-2">
              {notebook.categories.map((cat) => {
                const isActive =
                  activeCategoryData?.category === cat.category;
                return (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => setSelectedCategory(cat.category)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold capitalize transition ${
                      isActive
                        ? "border-indigo-500 bg-indigo-600 text-white shadow-sm"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    }`}
                  >
                    <span>{cat.category}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {cat.total_count}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeCategoryData && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Category Counts Over Time Bar Chart */}
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 lg:col-span-5 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 capitalize dark:text-slate-400">
                      {activeCategoryData.category} counts over time
                    </h4>
                    <Badge variant="default">
                      {activeCategoryData.mastered_count}/
                      {activeCategoryData.total_count} mastered
                    </Badge>
                  </div>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={activeCategoryData.over_time}
                        margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={gridColor}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: axisColor, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: axisColor, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<CategoryCountTooltip />} />
                        <Bar
                          dataKey="count"
                          fill="#6366f1"
                          radius={[6, 6, 0, 0]}
                          barSize={26}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Saved Mistakes List for This Category */}
                <div className="space-y-3 lg:col-span-7">
                  {activeCategoryData.mistakes.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900/70"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="warning">
                            {m.occurrences > 1
                              ? `${m.occurrences}x recurring`
                              : "Logged"}
                          </Badge>
                          {m.mastered && (
                            <Badge variant="teal">
                              <CheckCircle2 className="h-3 w-3" />
                              Mastered ({m.practiced_count}x)
                            </Badge>
                          )}
                          <span className="text-[11px] text-slate-400">
                            {new Date(m.created_at).toLocaleDateString()}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => selectPracticeMistake(m)}
                          >
                            <Mic className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
                            <span>Practice Aloud</span>
                          </Button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMistake(m.id)}
                            disabled={deletingId === m.id}
                            aria-label="Delete saved mistake"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2.5 space-y-1 text-sm">
                        <p className="text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            Said:{" "}
                          </span>
                          &ldquo;{m.flagged_sentence}&rdquo;{" "}
                          <span className="text-xs text-slate-400">
                            (&ldquo;{m.original}&rdquo;)
                          </span>
                        </p>
                        <p className="font-medium text-slate-900 dark:text-white">
                          <span className="font-semibold text-teal-600 dark:text-teal-400">
                            Corrected:{" "}
                          </span>
                          &ldquo;{m.corrected_sentence}&rdquo;
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {m.reason}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
