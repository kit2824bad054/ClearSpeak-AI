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

export default function HistoryPage({ apiBaseUrl, backendConnected }) {
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${apiBaseUrl}/history`);
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not load history.");
      }
      setAttempts(data.attempts || []);
    } catch (err) {
      setError(err.message || "Failed to fetch history from the backend.");
    } finally {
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
      setAttempts((prev) => prev.filter((item) => item.id !== attemptId));
    } catch (err) {
      setError(err.message || "Failed to delete attempt.");
    } finally {
      setDeletingId(null);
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
      ) : attempts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="font-medium text-slate-800">No saved attempts yet</p>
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
    </div>
  );
}
