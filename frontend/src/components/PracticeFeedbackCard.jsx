function getScoreStyle(score) {
  if (score >= 8) return "bg-emerald-100 text-emerald-800";
  if (score >= 5) return "bg-amber-100 text-amber-800";
  return "bg-rose-100 text-rose-800";
}

export default function PracticeFeedbackCard({
  topic,
  originalTranscript,
  feedback,
  isLoading,
  error,
  onRetry,
}) {
  if (!topic) return null;

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Practice Feedback: Relevance &amp; Structure
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Topic: <span className="font-medium text-slate-700">{topic}</span>
          </p>
        </div>
      </div>

      {isLoading && (
        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-800">
          Evaluating relevance, structure, and writing an improved version
          using only your spoken facts...
        </div>
      )}

      {error && !isLoading && (
        <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 sm:flex-row sm:items-center">
          <span>
            <strong>Could not evaluate practice answer:</strong> {error}
          </span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="w-fit cursor-pointer rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
            >
              Retry Evaluation
            </button>
          )}
        </div>
      )}

      {feedback && !isLoading && (
        <div className="mt-4 space-y-5">
          {/* Relevance & Structure Feedback Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  Topic Relevance
                </h4>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${getScoreStyle(
                    feedback.relevance_score
                  )}`}
                >
                  {feedback.relevance_score} / 10
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {feedback.relevance_feedback}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  Answer Structure
                </h4>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${getScoreStyle(
                    feedback.structure_score
                  )}`}
                >
                  {feedback.structure_score} / 10
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {feedback.structure_feedback}
              </p>
            </div>
          </div>

          {/* Side-by-Side Original vs Improved Version */}
          <div>
            <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h4 className="text-sm font-semibold text-slate-900">
                Original vs. Improved Version
              </h4>
              <span className="text-xs text-slate-500">
                Uses only your own facts — nothing invented
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Your Original Answer
                </p>
                <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
                  {originalTranscript}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Improved Version
                </p>
                <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                  {feedback.improved_version}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
