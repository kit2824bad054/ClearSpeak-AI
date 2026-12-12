import { motion } from "framer-motion";
import {
  AlertTriangle,
  Bot,
  Lightbulb,
  Loader2,
  MessageSquareQuote,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Timer,
  Trophy,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLiveSpeechEngine } from "../../hooks/useLiveSpeechEngine";
import { playCountdownBeep, playVictoryChime } from "../../utils/soundEffects";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Skeleton } from "../ui/skeleton";
import {
  CountdownOverlay,
  GameExplanationBox,
  GameTopBar,
  LiveVolumeBar,
} from "./GameShared";

const ROUND_SECONDS = 30;

export default function DebateAiGame({ backendConnected, onBack }) {
  const [phase, setPhase] = useState("ready"); // "ready" | "countdown" | "playing" | "scoring" | "result"
  const [countdown, setCountdown] = useState(3);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);

  const [debatePrompt, setDebatePrompt] = useState(null);
  const [loadingPrompt, setLoadingPrompt] = useState(false);
  const [promptError, setPromptError] = useState("");

  const [scoreResult, setScoreResult] = useState(null);
  const [scoreError, setScoreError] = useState("");

  const { authFetch } = useAuth();
  const engine = useLiveSpeechEngine();

  const roundTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const transcriptRef = useRef("");
  transcriptRef.current = engine.transcript.fullText;

  const clearTimers = useCallback(() => {
    clearInterval(roundTimerRef.current);
    clearInterval(countdownTimerRef.current);
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      engine.stop();
    };
  }, [clearTimers, engine.stop]);

  const fetchNewArgument = useCallback(async () => {
    if (!backendConnected) {
      setPromptError(
        "Backend is disconnected. Start the FastAPI server to debate Gemini."
      );
      return;
    }

    setLoadingPrompt(true);
    setPromptError("");
    try {
      const response = await authFetch("/games/debate/topic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not load debate topic.");
      }
      setDebatePrompt(data);
    } catch (err) {
      setPromptError(err.message || "Failed to generate AI debate argument.");
    } finally {
      setLoadingPrompt(false);
    }
  }, [authFetch, backendConnected]);

  useEffect(() => {
    fetchNewArgument();
  }, [fetchNewArgument]);

  const finishSpeakingAndScore = useCallback(async () => {
    clearTimers();
    engine.stop();

    const spokenText = (
      transcriptRef.current ||
      engine.getTranscript?.()?.fullText ||
      ""
    ).trim();

    if (!spokenText) {
      setScoreError(
        "No spoken words were detected during the 30-second rebuttal. Check your mic and try again."
      );
      setScoreResult(null);
      setPhase("result");
      return;
    }

    setPhase("scoring");
    setScoreError("");

    try {
      const response = await authFetch("/games/debate/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: debatePrompt.topic,
          ai_argument: debatePrompt.ai_argument,
          transcript: spokenText,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || "Could not score your rebuttal.");
      }
      setScoreResult({ ...data, user_transcript: spokenText });
      setPhase("result");
      playVictoryChime();
    } catch (err) {
      setScoreError(err.message || "Failed to score rebuttal.");
      setScoreResult({
        structure_score: 0,
        clarity_score: 0,
        persuasiveness_score: 0,
        feedback: "",
        tip: "",
        user_transcript: spokenText,
      });
      setPhase("result");
    }
  }, [authFetch, clearTimers, debatePrompt, engine]);

  const startCountdown = async () => {
    if (!engine.supported || !debatePrompt) return;
    clearTimers();
    engine.reset();
    setScoreResult(null);
    setScoreError("");
    setSecondsLeft(ROUND_SECONDS);
    setCountdown(3);
    setPhase("countdown");
    playCountdownBeep(false);

    let current = 3;
    countdownTimerRef.current = setInterval(async () => {
      current -= 1;
      if (current > 0) {
        setCountdown(current);
        playCountdownBeep(false);
        return;
      }

      clearInterval(countdownTimerRef.current);
      playCountdownBeep(true);
      const started = await engine.start();
      if (!started) {
        setPhase("ready");
        return;
      }

      setPhase("playing");
      roundTimerRef.current = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            finishSpeakingAndScore();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }, 1000);
  };

  const handleReplay = () => {
    setPhase("ready");
    setScoreResult(null);
    setScoreError("");
    fetchNewArgument();
  };

  return (
    <div className="space-y-5">
      <GameTopBar
        title="Debate the AI"
        badgeText="30s · Gemini Rebuttal"
        onBack={() => {
          clearTimers();
          engine.stop();
          onBack();
        }}
      />

      <GameExplanationBox rules="Gemini makes a short opening argument (< 80 words) on a simple topic. You take the opposing side and counter by voice for 30 seconds. Gemini then scores your Structure, Clarity, and Persuasiveness (out of 10) with one tip." />

      {!engine.supported && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{engine.unsupportedMessage}</span>
        </div>
      )}

      {promptError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{promptError}</span>
          <Button variant="destructive" size="sm" onClick={fetchNewArgument}>
            Retry
          </Button>
        </div>
      )}

      {phase === "ready" && (
        <Card className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="brand">
              <Bot className="h-3.5 w-3.5" />
              AI Opening Argument
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchNewArgument}
              disabled={loadingPrompt || !backendConnected}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingPrompt ? "animate-spin" : ""}`}
              />
              <span>New Topic</span>
            </Button>
          </div>

          {loadingPrompt ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : debatePrompt ? (
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Debate Topic
                </p>
                <h3 className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                  {debatePrompt.topic}
                </h3>
              </div>

              <div className="rounded-2xl border border-indigo-200/75 bg-gradient-to-br from-indigo-50/80 via-white to-teal-50/70 p-4 dark:border-indigo-900/50 dark:from-indigo-950/35 dark:via-slate-900 dark:to-teal-950/30">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="indigo">
                    AI Stance: {debatePrompt.ai_stance}
                  </Badge>
                  <Badge variant="teal">
                    Your Side: {debatePrompt.user_stance}
                  </Badge>
                </div>
                <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  &ldquo;{debatePrompt.ai_argument}&rdquo;
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Click <strong>New Topic</strong> once backend is connected to
              start.
            </p>
          )}

          <div className="flex justify-end">
            <Button
              size="lg"
              onClick={startCountdown}
              disabled={!engine.supported || !debatePrompt || loadingPrompt}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Start 30s Rebuttal</span>
            </Button>
          </div>
        </Card>
      )}

      {phase === "countdown" && (
        <CountdownOverlay
          count={countdown}
          topic={
            debatePrompt
              ? `Argue "${debatePrompt.user_stance}" on: ${debatePrompt.topic}`
              : ""
          }
        />
      )}

      {phase === "playing" && debatePrompt && (
        <Card className="space-y-5 border-indigo-200/80 p-6 dark:border-indigo-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Badge variant="teal">
              Your Side: {debatePrompt.user_stance}
            </Badge>

            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-1.5 font-mono text-lg font-extrabold text-indigo-700 tabular-nums dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-teal-300">
              <Timer className="h-4 w-4" />
              <span>00:{String(secondsLeft).padStart(2, "0")}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">
              AI argued ({debatePrompt.ai_stance}):
            </strong>{" "}
            &ldquo;{debatePrompt.ai_argument}&rdquo;
          </div>

          <LiveVolumeBar volumeLevel={engine.volumeLevel} />

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">
              Your Spoken Rebuttal ({engine.stats.wordsCount} words)
            </p>
            <p className="min-h-14 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {engine.transcript.fullText || "Deliver your counter-argument now..."}
            </p>
          </div>

          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={finishSpeakingAndScore}
              disabled={ROUND_SECONDS - secondsLeft < 3}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Submit Rebuttal Early</span>
            </Button>
          </div>
        </Card>
      )}

      {phase === "scoring" && (
        <Card className="flex flex-col items-center justify-center space-y-3 p-10 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-indigo-600 dark:text-teal-400" />
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Gemini is judging your structure, clarity, and persuasiveness...
          </p>
        </Card>
      )}

      {phase === "result" && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Card className="space-y-5 p-6">
            <div className="text-center">
              <div className="bg-brand-gradient mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl text-white">
                <Trophy className="h-6 w-6" />
              </div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                Debate Scorecard
              </h3>
              {debatePrompt && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Topic: {debatePrompt.topic}
                </p>
              )}
            </div>

            {scoreError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {scoreError}
              </div>
            )}

            {scoreResult && !scoreError && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    {
                      label: "Structure",
                      val: scoreResult.structure_score,
                    },
                    {
                      label: "Clarity",
                      val: scoreResult.clarity_score,
                    },
                    {
                      label: "Persuasiveness",
                      val: scoreResult.persuasiveness_score,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-center dark:border-slate-800 dark:bg-slate-800/50"
                    >
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {item.label}
                      </p>
                      <p className="mt-1 text-3xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                        {item.val}
                        <span className="text-sm font-medium text-slate-400">
                          {" "}
                          / 10
                        </span>
                      </p>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl border border-indigo-200/75 bg-indigo-50/70 p-4 space-y-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/35">
                  <div className="flex items-start gap-2 text-sm text-slate-800 dark:text-slate-100">
                    <MessageSquareQuote className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-teal-400" />
                    <p>{scoreResult.feedback}</p>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl bg-white/80 p-3 text-xs text-slate-700 dark:bg-slate-900/70 dark:text-slate-200">
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    <p>
                      <strong>Tip:</strong> {scoreResult.tip}
                    </p>
                  </div>
                </div>
              </>
            )}

            {scoreResult?.user_transcript && (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Your Spoken Rebuttal
                </p>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  &ldquo;{scoreResult.user_transcript}&rdquo;
                </p>
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-3">
              <Button size="lg" onClick={handleReplay}>
                <RotateCcw className="h-4 w-4" />
                <span>Play Again</span>
              </Button>
              <Button variant="outline" size="lg" onClick={onBack}>
                Back to Games
              </Button>
            </div>
          </Card>
        </motion.div>
      )}
    </div>
  );
}
