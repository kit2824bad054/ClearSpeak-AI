import { useEffect, useRef, useState } from "react";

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
  });

  const sendQuestion = async (rawQuestion) => {
    const question = rawQuestion.trim();
    if (!question || isSending) return;

    if (!backendConnected) {
      setError(
        "Backend is disconnected. Start the backend server and click Retry at the top."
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
      const response = await fetch(`${apiBaseUrl}/chat`, {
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
      // Restore question in input and remove optimistic message if request failed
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

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Ask ClearSpeak AI Coach
          </h3>
          <p className="text-xs text-slate-500">
            Ask follow-up questions about your score, fillers, pace, or get a
            quick practice exercise.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!hasReport && onLoadSampleReport && (
            <button
              type="button"
              onClick={onLoadSampleReport}
              className="w-fit cursor-pointer rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              Try Sample Report
            </button>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError("");
              }}
              disabled={isSending}
              className="w-fit cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800 disabled:opacity-50"
            >
              Clear chat
            </button>
          )}
        </div>
      </div>

      {/* Privacy Notice */}
      <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
        <strong>AI Privacy Notice:</strong> When you send a message, your
        speech transcript and report numbers are sent to an external AI service
        (Google Gemini) to generate coaching feedback.
      </div>

      {!hasReport && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
          Record or upload an audio clip first — or click{" "}
          <strong>Try Sample Report</strong> above to preview the full report
          and test the AI Coach right away.
        </div>
      )}

      {/* Suggested Questions */}
      <div className="mt-4">
        <p className="mb-2 text-xs font-medium text-slate-500">
          Suggested questions:
        </p>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => sendQuestion(q)}
              disabled={isSending}
              className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages */}
      {messages.length > 0 && (
        <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50 p-3.5">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-white text-slate-800"
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))}

          {isSending && (
            <div className="flex justify-start">
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-500">
                Coach is thinking...
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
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
          className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
        />
        <button
          type="submit"
          disabled={isSending || !input.trim()}
          className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSending ? "Sending..." : "Ask Coach"}
        </button>
      </form>
    </section>
  );
}
