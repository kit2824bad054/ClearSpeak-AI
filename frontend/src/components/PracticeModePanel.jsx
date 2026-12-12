import { useState } from "react";

const MODES = [
  { id: "free", label: "Free Practice" },
  { id: "interview", label: "Interview" },
  { id: "presentation", label: "Presentation" },
  { id: "self_introduction", label: "Self-introduction" },
];

export default function PracticeModePanel({
  apiBaseUrl,
  backendConnected,
  mode,
  durationMinutes,
  topicData,
  onModeChange,
  onDurationChange,
  onTopicGenerated,
}) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");

  const isGuidedMode = mode !== "free";

  const handleGenerateTopic = async (targetMode = mode, targetDuration = durationMinutes) => {
    if (targetMode === "free" || isGenerating) return;
    if (!backendConnected) {
      setError(
        "Backend is disconnected. Start the backend server and click Retry at the top."
      );
      return;
    }

    setIsGenerating(true);
    setError("");

    try {
      const response = await fetch(`${apiBaseUrl}/practice/topic`, {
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
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Practice Mode
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Pick a guided mode to get an AI-generated topic with a 1 or 2 minute
            timer and structure feedback.
          </p>
        </div>

        {isGuidedMode && (
          <div className="inline-flex w-fit rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            {[1, 2].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => onDurationChange(mins)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 transition ${
                  durationMinutes === mins
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {mins} Min Timer
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mode Buttons */}
      <div className="mt-4 flex flex-wrap gap-2">
        {MODES.map((item) => {
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setError("");
                onModeChange(item.id);
              }}
              className={`cursor-pointer rounded-xl border px-4 py-2 text-sm font-medium transition ${
                active
                  ? "border-indigo-600 bg-indigo-600 text-white shadow-xs"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Topic Generator & Display */}
      {isGuidedMode && (
        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
              {MODES.find((m) => m.id === mode)?.label} Topic ({durationMinutes}{" "}
              min)
            </span>

            <button
              type="button"
              onClick={() => handleGenerateTopic(mode, durationMinutes)}
              disabled={isGenerating}
              className="inline-flex w-fit cursor-pointer items-center justify-center rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isGenerating
                ? "Generating..."
                : topicData
                ? "New Topic"
                : "Generate Topic"}
            </button>
          </div>

          {topicData ? (
            <div className="mt-3 space-y-2.5">
              <p className="text-sm font-semibold text-slate-900 sm:text-base">
                {topicData.topic}
              </p>

              {topicData.outline_hints?.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-600">
                    Suggested structure:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-700">
                    {topicData.outline_hints.map((hint, idx) => (
                      <li key={idx}>{hint}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              Click <strong>Generate Topic</strong> to get a Gemini prompt for
              your {durationMinutes}-minute{" "}
              {MODES.find((m) => m.id === mode)?.label.toLowerCase()} practice.
            </p>
          )}

          {error && (
            <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
