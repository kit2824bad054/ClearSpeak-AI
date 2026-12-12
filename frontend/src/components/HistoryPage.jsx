import { motion } from "framer-motion";
import {
  Award,
  ChevronDown,
  ChevronUp,
  Flame,
  Mic,
  RefreshCw,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { Skeleton } from "./ui/skeleton";

function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getScoreVariant(rating) {
  switch (rating) {
    case "Excellent":
      return "teal";
    case "Good":
      return "indigo";
    case "Fair":
      return "warning";
    default:
      return "danger";
  }
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="font-bold text-slate-900 dark:text-white">
        {point.label} &middot; {point.fullDate}
      </p>
      {payload.map((entry) => (
        <p key={entry.dataKey} style={{ color: entry.color }} className="mt-0.5">
          {entry.name}: <strong>{entry.value}</strong>
        </p>
      ))}
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <Skeleton className="h-5 w-36" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
          <Skeleton className="h-2.5 w-full" />
        </Card>
        <Card className="space-y-4 p-5">
          <Skeleton className="h-5 w-40" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    </div>
  );
}

const DEFAULT_GOALS = {
  target_clarity: 80,
  target_wpm_min: 130,
  target_wpm_max: 160,
  max_fillers: 3,
  daily_goal_attempts: 1,
};

export default function HistoryPage({
  apiBaseUrl,
  backendConnected,
  isDark = false,
}) {
  const [attempts, setAttempts] = useState([]);
  const [goals, setGoals] = useState(DEFAULT_GOALS);
  const [draftGoals, setDraftGoals] = useState(DEFAULT_GOALS);
  const [editingGoals, setEditingGoals] = useState(false);
  const [savingGoals, setSavingGoals] = useState(false);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const { authFetch } = useAuth();
  const navigate = useNavigate();

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError("");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await authFetch("/history", {
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not load history.");
      }
      setAttempts(data.attempts || []);
      if (data.goals) {
        setGoals(data.goals);
        setDraftGoals(data.goals);
      }
      if (data.stats) {
        setStats(data.stats);
      }
    } catch (err) {
      setError(
        err.name === "AbortError"
          ? "Loading history timed out. The backend may still be waking up — click Refresh."
          : err.message || "Failed to fetch history from the backend."
      );
    } finally {
      clearTimeout(timeoutId);
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const handleDelete = async (attemptId) => {
    setDeletingId(attemptId);
    setError("");

    try {
      const response = await authFetch(`/history/${attemptId}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not delete attempt.");
      }
      await fetchHistory();
    } catch (err) {
      setError(err.message || "Failed to delete attempt.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveGoals = async (event) => {
    event.preventDefault();
    setSavingGoals(true);
    setError("");

    try {
      const response = await authFetch("/goals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_clarity: Number(draftGoals.target_clarity),
          target_wpm_min: Number(draftGoals.target_wpm_min),
          target_wpm_max: Number(draftGoals.target_wpm_max),
          max_fillers: Number(draftGoals.max_fillers),
          daily_goal_attempts: Number(draftGoals.daily_goal_attempts),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not save goals.");
      }
      setEditingGoals(false);
      await fetchHistory();
    } catch (err) {
      setError(err.message || "Failed to save goals.");
    } finally {
      setSavingGoals(false);
    }
  };

  const chartData = [...attempts].reverse().map((attempt, index) => ({
    label: `#${index + 1}`,
    fullDate: formatDate(attempt.created_at),
    clarity_score: attempt.clarity_score,
    wpm: attempt.wpm,
    filler_count: attempt.filler_count,
  }));

  const avgScore =
    attempts.length > 0
      ? (
          attempts.reduce((sum, a) => sum + a.clarity_score, 0) /
          attempts.length
        ).toFixed(1)
      : 0;

  const avgWpm =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((sum, a) => sum + a.wpm, 0) / attempts.length
        )
      : 0;

  const dailyPct = Math.min(
    100,
    Math.round(
      ((stats?.today_attempts ?? 0) /
        Math.max(goals.daily_goal_attempts, 1)) *
        100
    )
  );

  const axisColor = isDark ? "#94a3b8" : "#475569";
  const gridColor = isDark ? "#1e293b" : "#e2e8f0";

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Practice History &amp; Progress
          </h2>
          <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            Transcripts and scores saved privately in SQLite — audio recordings are
            never stored.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchHistory}
          disabled={loading}
          className="w-fit"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{loading ? "Refreshing..." : "Refresh"}</span>
        </Button>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {!backendConnected && !loading && attempts.length === 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
          Start the FastAPI backend to load your saved attempts.
        </div>
      )}

      {loading ? (
        <HistorySkeleton />
      ) : (
        <>
          {/* Streaks, Daily Goal & User Goals */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Daily Streak */}
            <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Daily Streak
                  </h3>
                </div>
                <Badge variant={stats?.daily_goal_met ? "teal" : "default"}>
                  {stats?.daily_goal_met
                    ? "Today's goal complete"
                    : `${stats?.today_attempts ?? 0} / ${
                        goals.daily_goal_attempts
                      } today`}
                </Badge>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-indigo-200/60 bg-gradient-to-br from-indigo-50/80 to-teal-50/70 p-3.5 dark:border-indigo-900/50 dark:from-indigo-950/40 dark:to-teal-950/30">
                  <p className="text-xs font-semibold text-indigo-700 dark:text-teal-300">
                    Current Streak
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                    {stats?.current_streak ?? 0}{" "}
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                      {(stats?.current_streak ?? 0) === 1 ? "day" : "days"}
                    </span>
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Longest Streak
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                    {stats?.longest_streak ?? 0}{" "}
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                      {(stats?.longest_streak ?? 0) === 1 ? "day" : "days"}
                    </span>
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-1.5 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Daily Practice Progress</span>
                  <span className="font-semibold tabular-nums">{dailyPct}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-400 transition-all duration-500"
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
              </div>
            </Card>

            {/* User Goals Card */}
            <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Your Speaking Goals
                  </h3>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDraftGoals(goals);
                    setEditingGoals((prev) => !prev);
                  }}
                >
                  {editingGoals ? "Cancel" : "Edit Goals"}
                </Button>
              </div>

              {!editingGoals ? (
                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-slate-500 dark:text-slate-400">
                      Target Clarity
                    </p>
                    <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                      {goals.target_clarity}+ / 100
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-slate-500 dark:text-slate-400">
                      Target Pace
                    </p>
                    <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                      {goals.target_wpm_min}-{goals.target_wpm_max} WPM
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-slate-500 dark:text-slate-400">
                      Max Fillers
                    </p>
                    <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                      &le; {goals.max_fillers} per session
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-slate-500 dark:text-slate-400">
                      Daily Goal
                    </p>
                    <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                      {goals.daily_goal_attempts}{" "}
                      {goals.daily_goal_attempts === 1 ? "session" : "sessions"}
                    </p>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSaveGoals}
                  className="mt-4 grid grid-cols-2 gap-3 text-xs"
                >
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      Clarity (50-100)
                    </span>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={draftGoals.target_clarity}
                      onChange={(e) =>
                        setDraftGoals({
                          ...draftGoals,
                          target_clarity: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      Daily Sessions (1-20)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={draftGoals.daily_goal_attempts}
                      onChange={(e) =>
                        setDraftGoals({
                          ...draftGoals,
                          daily_goal_attempts: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      Min WPM
                    </span>
                    <input
                      type="number"
                      min={60}
                      max={200}
                      value={draftGoals.target_wpm_min}
                      onChange={(e) =>
                        setDraftGoals({
                          ...draftGoals,
                          target_wpm_min: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      Max WPM
                    </span>
                    <input
                      type="number"
                      min={80}
                      max={240}
                      value={draftGoals.target_wpm_max}
                      onChange={(e) =>
                        setDraftGoals({
                          ...draftGoals,
                          target_wpm_max: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </label>
                  <label className="col-span-2 space-y-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      Max Fillers per Session
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={draftGoals.max_fillers}
                      onChange={(e) =>
                        setDraftGoals({
                          ...draftGoals,
                          max_fillers: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </label>
                  <div className="col-span-2 flex justify-end">
                    <Button type="submit" size="sm" disabled={savingGoals}>
                      {savingGoals ? "Saving..." : "Save Goals"}
                    </Button>
                  </div>
                </form>
              )}
            </Card>
          </section>

          {/* Progress Badges */}
          {stats?.badges && (
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Progress Badges
                  </h3>
                </div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {stats.badges.filter((b) => b.unlocked).length} /{" "}
                  {stats.badges.length} unlocked
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {stats.badges.map((badge) => (
                  <div
                    key={badge.id}
                    className={`rounded-xl border p-3.5 transition ${
                      badge.unlocked
                        ? "border-teal-200/80 bg-gradient-to-br from-indigo-50/50 to-teal-50/70 dark:border-teal-800/60 dark:from-indigo-950/30 dark:to-teal-950/30"
                        : "border-slate-200/80 bg-slate-50/70 opacity-70 dark:border-slate-800 dark:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {badge.title}
                      </p>
                      <Badge variant={badge.unlocked ? "teal" : "default"}>
                        {badge.unlocked ? "Earned" : "Locked"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      {badge.description}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {attempts.length === 0 ? (
            <EmptyState
              icon={Mic}
              title="No saved practice sessions yet"
              description="Record your first speech in Practice Studio to start unlocking clarity trends, daily streaks, and badges."
              action={
                <Button onClick={() => navigate("/")}>
                  <Mic className="h-4 w-4" />
                  <span>Go to Practice Studio</span>
                </Button>
              }
            />
          ) : (
            <>
              {/* Summary Stats */}
              <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Attempts
                  </p>
                  <p className="mt-2 text-3xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                    {attempts.length}
                  </p>
                </Card>
                <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Average Clarity
                  </p>
                  <p className="mt-2 text-3xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                    {avgScore}
                    <span className="text-base font-medium text-slate-400">
                      {" "}
                      / 100
                    </span>
                  </p>
                </Card>
                <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Average Pace
                  </p>
                  <p className="mt-2 text-3xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                    {avgWpm}{" "}
                    <span className="text-base font-medium text-slate-400">
                      WPM
                    </span>
                  </p>
                </Card>
              </section>

              {/* Progress Charts */}
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <div className="mb-4 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        Clarity Score Over Time
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Higher is better (out of 100).
                      </p>
                    </div>
                  </div>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={chartData}
                        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: axisColor, fontSize: 12 }}
                          axisLine={{ stroke: gridColor }}
                        />
                        <YAxis
                          domain={[0, 100]}
                          tick={{ fill: axisColor, fontSize: 12 }}
                          axisLine={{ stroke: gridColor }}
                        />
                        <Tooltip content={<TrendTooltip />} />
                        <Line
                          type="monotone"
                          dataKey="clarity_score"
                          name="Clarity Score"
                          stroke="#4f46e5"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: "#4f46e5" }}
                          activeDot={{ r: 6, fill: "#14b8a6" }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="p-5">
                  <div className="mb-4 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        Pace (WPM) &amp; Fillers Over Time
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Aim for 130-160 WPM and fewer filler words.
                      </p>
                    </div>
                  </div>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={chartData}
                        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: axisColor, fontSize: 12 }}
                          axisLine={{ stroke: gridColor }}
                        />
                        <YAxis
                          tick={{ fill: axisColor, fontSize: 12 }}
                          axisLine={{ stroke: gridColor }}
                        />
                        <Tooltip content={<TrendTooltip />} />
                        <Legend wrapperStyle={{ fontSize: "12px" }} />
                        <Line
                          type="monotone"
                          dataKey="wpm"
                          name="Pace (WPM)"
                          stroke="#0d9488"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: "#0d9488" }}
                        />
                        <Line
                          type="monotone"
                          dataKey="filler_count"
                          name="Fillers"
                          stroke="#f43f5e"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: "#f43f5e" }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </section>

              {/* Past Attempts List */}
              <section className="space-y-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Past Attempts
                </h3>

                {attempts.map((attempt, idx) => {
                  const isExpanded = expandedId === attempt.id;
                  const isLong = (attempt.transcript || "").length > 180;
                  const displayTranscript =
                    isLong && !isExpanded
                      ? `${attempt.transcript.slice(0, 180)}...`
                      : attempt.transcript;

                  return (
                    <motion.article
                      key={attempt.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, delay: Math.min(idx * 0.04, 0.24) }}
                    >
                      <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                {formatDate(attempt.created_at)}
                              </span>
                              <Badge variant={getScoreVariant(attempt.clarity_rating)}>
                                {attempt.clarity_score} / 100 &middot;{" "}
                                {attempt.clarity_rating}
                              </Badge>
                            </div>

                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                              <span>
                                <strong>{attempt.wpm}</strong> WPM
                              </span>
                              <span>
                                <strong>{attempt.filler_count}</strong> filler
                                {attempt.filler_count === 1 ? "" : "s"}
                              </span>
                              <span>
                                <strong>{attempt.duration_seconds}s</strong>{" "}
                                duration
                              </span>
                            </div>
                          </div>

                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => handleDelete(attempt.id)}
                            disabled={deletingId === attempt.id}
                            className="w-fit"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>
                              {deletingId === attempt.id ? "Deleting..." : "Delete"}
                            </span>
                          </Button>
                        </div>

                        <p className="mt-3 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3.5 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                          {displayTranscript}
                        </p>

                        {isLong && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId(isExpanded ? null : attempt.id)
                            }
                            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-teal-400"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="h-3.5 w-3.5" />
                                Show less
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-3.5 w-3.5" />
                                Show full transcript
                              </>
                            )}
                          </button>
                        )}
                      </Card>
                    </motion.article>
                  );
                })}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
