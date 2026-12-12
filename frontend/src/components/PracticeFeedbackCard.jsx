import { motion } from "framer-motion";
import { CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

function getScoreVariant(score) {
  if (score >= 8) return "success";
  if (score >= 5) return "warning";
  return "danger";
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
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
    >
      <Card className="border-indigo-200/80 p-5 sm:p-6 dark:border-indigo-900/60">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Practice Feedback: Relevance &amp; Structure
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Topic:{" "}
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                {topic}
              </span>
            </p>
          </div>
        </div>

        {isLoading && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
            <Skeleton className="h-24 w-full" />
            <p className="text-xs font-medium text-indigo-700 dark:text-teal-300">
              Evaluating relevance, structure, and writing an improved version
              using only your spoken facts...
            </p>
          </div>
        )}

        {error && !isLoading && (
          <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 sm:flex-row sm:items-center dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            <span>
              <strong>Could not evaluate practice answer:</strong> {error}
            </span>
            {onRetry && (
              <Button variant="destructive" size="sm" onClick={onRetry}>
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Evaluation
              </Button>
            )}
          </div>
        )}

        {feedback && !isLoading && (
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Topic Relevance
                  </h4>
                  <Badge variant={getScoreVariant(feedback.relevance_score)}>
                    {feedback.relevance_score} / 10
                  </Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {feedback.relevance_feedback}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Answer Structure
                  </h4>
                  <Badge variant={getScoreVariant(feedback.structure_score)}>
                    {feedback.structure_score} / 10
                  </Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {feedback.structure_feedback}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Original vs. Improved Version
                </h4>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Uses only your own facts — nothing invented
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Your Original Answer
                  </p>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                    {originalTranscript}
                  </p>
                </div>

                <div className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-4 dark:border-teal-900/60 dark:bg-teal-950/25">
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    Improved Version
                  </p>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                    {feedback.improved_version}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </Card>
    </motion.div>
  );
}
