import { useCallback, useEffect, useState } from "react";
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

function getScoreBadgeClasses(rating) {
  switch (rating) {
    case "Excellent":
      return "bg-emerald-100 text-emerald-800";
    case "Good":
      return "bg-indigo-100 text-indigo-800";
    case "Fair":
      return "bg-amber-100 text-amber-800";
    default:
      return "bg-rose-100 text-rose-800";
  }
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-slate-900">
        {point.label} &middot; {point.fullDate}
      </p>
      {payload.map((entry) => (
        <p key={entry.dataKey} style={{ color: entry.color }}>
          {entry.name}: <strong>{entry.value}</strong>
        </p>
      ))}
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

export default function HistoryPage({ apiBaseUrl, backendConnected }) {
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

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError("");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch(`${apiBaseUrl}/history`, {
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
  }, [apiBaseUrl]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const handleDelete = async (attemptId) => {
    setDeletingId(attemptId);
    setError("");

    try {
      const response = await fetch(`${apiBaseUrl}/history/${attemptId}`, {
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
      const response = await fetch(`${apiBaseUrl}/goals`, {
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

  // Chronological order (oldest -> newest) for progress charts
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

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Practice History &amp; Progress
          </h2>
          <p className="text-sm text-slate-500">
            Saved in SQLite (transcripts and scores only — audio files are never
            stored).
          </p>
        </div>

        <button
          type="button"
          onClick={fetchHistory}
          disabled={loading}
          className="inline-flex w-fit cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!backendConnected && !loading && attempts.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Start the FastAPI backend to load your saved attempts.
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading saved attempts...
        </div>
      ) : (
        <>
          {/* Streaks, Daily Goal & User Goals */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Daily Streak & Today's Progress */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  Daily Streak
                </h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    stats?.daily_goal_met
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {stats?.daily_goal_met
                    ? "Today's goal complete"
                    : `${stats?.today_attempts ?? 0} / ${
                        goals.daily_goal_attempts
                      } today`}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-indigo-50 p-3.5">
                  <p className="text-xs font-medium text-indigo-700">
                    Current Streak
                  </p>
                  <p className="mt-1 text-2xl font-bold text-indigo-950">
                    {stats?.current_streak ?? 0}{" "}
                    <span className="text-sm font-medium">
                      {(stats?.current_streak ?? 0) === 1 ? "day" : "days"}
                    </span>
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-600">
                    Longest Streak
                  </p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">
                    {stats?.longest_streak ?? 0}{" "}
                    <span className="text-sm font-medium">
                      {(stats?.longest_streak ?? 0) === 1 ? "day" : "days"}
                    </span>
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-slate-500">
                  <span>Daily Practice Progress</span>
                  <span>
                    {Math.min(
                      100,
                      Math.round(
                        ((stats?.today_attempts ?? 0) /
                          Math.max(goals.daily_goal_attempts, 1)) *
                          100
                      )
                    )}
                    %
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((stats?.today_attempts ?? 0) /
                            Math.max(goals.daily_goal_attempts, 1)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* User Goals Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  Your Speaking Goals
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setDraftGoals(goals);
                    setEditingGoals((prev) => !prev);
                  }}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {editingGoals ? "Cancel" : "Edit Goals"}
                </button>
              </div>

              {!editingGoals ? (
                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-slate-500">Target Clarity</p>
                    <p className="mt-1 text-base font-bold text-slate-900">
                      {goals.target_clarity}+ / 100
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-slate-500">Target Pace</p>
                    <p className="mt-1 text-base font-bold text-slate-900">
                      {goals.target_wpm_min}-{goals.target_wpm_max} WPM
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-slate-500">Max Fillers</p>
                    <p className="mt-1 text-base font-bold text-slate-900">
                      &le; {goals.max_fillers} per session
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-slate-500">Daily Goal</p>
                    <p className="mt-1 text-base font-bold text-slate-900">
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
                    <span className="font-medium text-slate-600">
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-600">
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-600">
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-600">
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                  <label className="col-span-2 space-y-1">
                    <span className="font-medium text-slate-600">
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </label>
                  <div className="col-span-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingGoals}
                      className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {savingGoals ? "Saving..." : "Save Goals"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </section>

          {/* Progress Badges */}
          {stats?.badges && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  Progress Badges
                </h3>
                <span className="text-xs font-medium text-slate-500">
                  {stats.badges.filter((b) => b.unlocked).length} /{" "}
                  {stats.badges.length} unlocked
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {stats.badges.map((badge) => (
                  <div
                    key={badge.id}
                    className={`rounded-xl border p-3.5 ${
                      badge.unlocked
                        ? "border-emerald-200 bg-emerald-50/70"
                        : "border-slate-200 bg-slate-50 opacity-70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        {badge.title}
                      </p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          badge.unlocked
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {badge.unlocked ? "Earned" : "Locked"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {badge.description}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {attempts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="font-medium text-slate-800">
                No saved attempts yet
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Record and analyze your first speech on the Record tab to start
                tracking your progress.
              </p>
            </div>
          ) : (
            <>
          {/* Summary Stats */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Attempts
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {attempts.length}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Average Clarity
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {avgScore}
                <span className="text-base font-medium text-slate-500">
                  {" "}
                  / 100
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Average Pace
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {avgWpm}{" "}
                <span className="text-base font-medium text-slate-500">
                  WPM
                </span>
              </p>
            </div>
          </section>

          {/* Progress Charts */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="mb-1 text-base font-semibold text-slate-900">
                Clarity Score Over Time
              </h3>
              <p className="mb-4 text-xs text-slate-500">
                Higher is better (out of 100).
              </p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#475569", fontSize: 12 }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: "#475569", fontSize: 12 }}
                    />
                    <Tooltip content={<TrendTooltip />} />
                    <Line
                      type="monotone"
                      dataKey="clarity_score"
                      name="Clarity Score"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#4f46e5" }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="mb-1 text-base font-semibold text-slate-900">
                Pace (WPM) &amp; Fillers Over Time
              </h3>
              <p className="mb-4 text-xs text-slate-500">
                Aim for 130-160 WPM and fewer filler words.
              </p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#475569", fontSize: 12 }}
                    />
                    <YAxis tick={{ fill: "#475569", fontSize: 12 }} />
                    <Tooltip content={<TrendTooltip />} />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Line
                      type="monotone"
                      dataKey="wpm"
                      name="Pace (WPM)"
                      stroke="#059669"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#059669" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="filler_count"
                      name="Fillers"
                      stroke="#e11d48"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#e11d48" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Past Attempts List */}
          <section className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              Past Attempts
            </h3>

            {attempts.map((attempt) => {
              const isExpanded = expandedId === attempt.id;
              const isLong = (attempt.transcript || "").length > 180;
              const displayTranscript =
                isLong && !isExpanded
                  ? `${attempt.transcript.slice(0, 180)}...`
                  : attempt.transcript;

              return (
                <article
                  key={attempt.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-slate-500">
                          {formatDate(attempt.created_at)}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${getScoreBadgeClasses(
                            attempt.clarity_rating
                          )}`}
                        >
                          {attempt.clarity_score} / 100 &middot;{" "}
                          {attempt.clarity_rating}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          <strong>{attempt.wpm}</strong> WPM
                        </span>
                        <span>
                          <strong>{attempt.filler_count}</strong> filler
                          {attempt.filler_count === 1 ? "" : "s"}
                        </span>
                        <span>
                          <strong>{attempt.duration_seconds}s</strong> duration
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDelete(attempt.id)}
                      disabled={deletingId === attempt.id}
                      className="inline-flex w-fit cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {deletingId === attempt.id ? "Deleting..." : "Delete"}
                    </button>
                  </div>

                  <p className="mt-3 rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700">
                    {displayTranscript}
                  </p>

                  {isLong && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId(isExpanded ? null : attempt.id)
                      }
                      className="mt-2 cursor-pointer text-xs font-medium text-indigo-600 hover:underline"
                    >
                      {isExpanded ? "Show less" : "Show full transcript"}
                    </button>
                  )}
                </article>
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
