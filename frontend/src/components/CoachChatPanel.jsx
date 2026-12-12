import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Loader2,
  PenLine,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

const SUGGESTED_QUESTIONS = [
  "How can I improve my clarity score?",
  "Why did I get this pace score?",
  "Which filler words should I fix first?",
  "Give me a 1-minute practice drill for my pauses",
];

const CHAT_TIMEOUT_MS = 30_000;

export default function CoachChatPanel({
  apiBaseUrl,
  backendConnected,
  result,
  onLoadSampleReport,
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const [upgrades, setUpgrades] = useState(null);
  const [upgradesLoading, setUpgradesLoading] = useState(false);
  const [upgradesError, setUpgradesError] = useState("");
  const { authFetch } = useAuth();

  const abortRef = useRef(null);
  const timedOutRef = useRef(false);
  const hasReport = Boolean(result && result.analysis);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, []);

  const buildReportPayload = (targetResult) => ({
    transcript: targetResult?.transcript?.text || "",
    pace: targetResult.analysis.pace,
    fillers: targetResult.analysis.fillers,
    pauses: targetResult.analysis.pauses,
    clarity: targetResult.analysis.clarity,
    volume_consistency: targetResult.analysis.volume_consistency ?? null,
    pitch_expressiveness: targetResult.analysis.pitch_expressiveness ?? null,
  });

  const sendQuestion = async (rawQuestion) => {
    const question = rawQuestion.trim();
    if (!question || isSending) return;

    if (!backendConnected) {
      setError(
        "Backend is disconnected. Start the backend server and click Retry."
      );
      return;
    }

    let activeResult = result;
    if (!hasReport) {
      if (onLoadSampleReport) {
        activeResult = onLoadSampleReport();
      }
      if (!activeResult || !activeResult.analysis) {
        setError(
          "No speech report is loaded yet. Analyze a recording first or click 'Try Sample Report' above."
        );
        return;
      }
    }

    setError("");
    setIsSending(true);
    timedOutRef.current = false;

    const recentHistory = messages.slice(-10);
    const optimisticUserMsg = { role: "user", content: question };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setInput("");

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => {
      timedOutRef.current = true;
      controller.abort();
    }, CHAT_TIMEOUT_MS);

    try {
      const response = await authFetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          report: buildReportPayload(activeResult),
          history: recentHistory,
        }),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 429) {
          throw new Error(
            data?.detail ||
              "Rate limit reached. Please wait a few seconds and try again."
          );
        }
        throw new Error(
          data?.detail || `Coach request failed (HTTP ${response.status}).`
        );
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.reply },
      ]);
    } catch (err) {
      setMessages((prev) => prev.slice(0, -1));
      setInput(question);

      if (err.name === "AbortError") {
        setError(
          timedOutRef.current
            ? "The AI coach took too long to respond. Please try again."
            : "Request cancelled."
        );
      } else {
        setError(
          err.message ||
            "Could not reach the AI coach. Make sure the backend is running."
        );
      }
    } finally {
      clearTimeout(timeoutId);
      abortRef.current = null;
      setIsSending(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    sendQuestion(input);
  };

  const fetchWordAndSentenceUpgrades = async () => {
    if (upgradesLoading) return;
    if (!backendConnected) {
      setUpgradesError(
        "Backend is disconnected. Start the backend server and click Retry."
      );
      return;
    }

    let activeResult = result;
    if (!hasReport) {
      if (onLoadSampleReport) {
        activeResult = onLoadSampleReport();
      }
      if (!activeResult || !activeResult.transcript?.text) {
        setUpgradesError("Analyze a recording first or load the Sample Report.");
        return;
      }
    }

    setUpgradesLoading(true);
    setUpgradesError("");

    try {
      const response = await authFetch("/chat/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: activeResult.transcript?.text || "",
          fillers: activeResult.analysis?.fillers ?? null,
          clarity_score: activeResult.analysis?.clarity?.score ?? 0,
          pace_wpm: activeResult.analysis?.pace?.wpm ?? 0,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 429) {
          throw new Error(
            data?.detail ||
              "Rate limit reached. Please wait a few seconds and try again."
          );
        }
        throw new Error(
          data?.detail || `Could not fetch upgrades (HTTP ${response.status}).`
        );
      }
      setUpgrades(data);
    } catch (err) {
      setUpgradesError(err.message || "Failed to get word & sentence upgrades.");
    } finally {
      setUpgradesLoading(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="bg-brand-gradient flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Ask ClearSpeak AI Coach
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Get data-backed coaching based on your clarity score, pace, and
              transcript.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!hasReport && onLoadSampleReport && (
            <Button size="sm" onClick={onLoadSampleReport}>
              <Sparkles className="h-3.5 w-3.5" />
              <span>Try Sample Report</span>
            </Button>
          )}

          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setMessages([]);
                setError("");
              }}
              disabled={isSending}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear chat</span>
            </Button>
          )}
        </div>
      </div>

      {/* Privacy Notice */}
      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-indigo-200/70 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-indigo-200">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-teal-400" />
        <p>
          <strong>AI Privacy Notice:</strong> When you send a message, your
          speech transcript and report metrics are sent to an external AI service
          (Google Gemini) to generate coaching feedback.
        </p>
      </div>

      {!hasReport && (
        <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
          Record or upload an audio clip first — or click{" "}
          <strong>Try Sample Report</strong> above to preview the charts and test
          the AI Coach immediately.
        </div>
      )}

      {/* Gemini Word Replacements & Sentence Rewrite Before/After Cards */}
      <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-slate-950/45">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-1.5">
              <PenLine className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Stronger Words &amp; Sentence Rewrite
              </h4>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Upgrades repeated or weak words and clarifies one weak sentence
              using only what you said.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchWordAndSentenceUpgrades}
            disabled={upgradesLoading}
            className="w-fit shrink-0"
          >
            {upgradesLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Analyzing Wording...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
                <span>
                  {upgrades ? "Refresh Upgrades" : "Suggest Upgrades"}
                </span>
              </>
            )}
          </Button>
        </div>

        {upgradesLoading && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
            <Skeleton className="h-24 w-full" />
          </div>
        )}

        {upgradesError && !upgradesLoading && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {upgradesError}
          </div>
        )}

        {upgrades && !upgradesLoading && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 space-y-4"
          >
            {/* Word Replacements Before -> After Cards */}
            {upgrades.word_replacements?.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Word &amp; Phrase Upgrades
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {upgrades.word_replacements.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                        <span className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700 line-through dark:bg-rose-950/50 dark:text-rose-300">
                          {item.before}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                        <span className="rounded-md bg-teal-50 px-2 py-0.5 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                          {item.after}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {item.reason}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sentence Rewrite Before / After Cards */}
            {upgrades.sentence_rewrite && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Sentence Clarity Rewrite
                  </p>
                  <Badge variant="default">Nothing invented</Badge>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-rose-200/70 bg-white p-3.5 dark:border-rose-900/50 dark:bg-slate-900">
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                      Before
                    </p>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      &ldquo;{upgrades.sentence_rewrite.before}&rdquo;
                    </p>
                  </div>

                  <div className="rounded-xl border border-teal-200/80 bg-teal-50/45 p-3.5 dark:border-teal-900/60 dark:bg-teal-950/25">
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                      After
                    </p>
                    <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                      &ldquo;{upgrades.sentence_rewrite.after}&rdquo;
                    </p>
                  </div>
                </div>
                {upgrades.sentence_rewrite.reason && (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    <strong>Why clearer:</strong> {upgrades.sentence_rewrite.reason}
                  </p>
                )}
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Suggested Questions */}
      <div className="mt-4">
        <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          Suggested questions:
        </p>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => sendQuestion(q)}
              disabled={isSending}
              className="rounded-full border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-teal-500/60 dark:hover:bg-slate-800 dark:hover:text-teal-300"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages */}
      {messages.length > 0 && (
        <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-2xl border border-slate-200/70 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
          {messages.map((msg, idx) => (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className={`flex ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-gradient-to-r from-indigo-600 to-teal-500 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-800 shadow-2xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                }`}
              >
                {msg.content}
              </div>
            </motion.div>
          ))}

          {isSending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-teal-400" />
                <span>Coach is thinking...</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <strong>Could not get coach reply:</strong> {error}
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={handleSubmit}
        className="mt-4 flex flex-col gap-2 sm:flex-row"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about your speech..."
          disabled={isSending}
          maxLength={1000}
          className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-400 dark:focus:bg-slate-800"
        />
        <Button type="submit" disabled={isSending || !input.trim()} size="lg">
          {isSending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Sending...</span>
            </>
          ) : (
            <>
              <Send className="h-4 w-4" />
              <span>Ask Coach</span>
            </>
          )}
        </Button>
      </form>
    </Card>
  );
}
