import { motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { DEFAULT_FILLER_WORDS } from "../../engine/liveSpeechEngine";
import { useLiveSpeechEngine } from "../../hooks/useLiveSpeechEngine";
import { playCountdownBeep, playVictoryChime } from "../../utils/soundEffects";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import {
  CountdownOverlay,
  GameExplanationBox,
  GameTopicBanner,
  GameTopBar,
  LiveVolumeBar,
  pickRandomTopic,
} from "./GameShared";

const ROUND_SECONDS = 45;

export default function GuessYourFillersGame({ backendConnected, onBack }) {
  const [phase, setPhase] = useState("ready"); // "ready" | "countdown" | "playing" | "guessing" | "analyzing" | "result"
  const [countdown, setCountdown] = useState(3);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);
  const [topic, setTopic] = useState(() => pickRandomTopic());
  const [guessInput, setGuessInput] = useState("");
  const [guessValue, setGuessValue] = useState(0);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [analyzeError, setAnalyzeError] = useState("");

  const { authFetch } = useAuth();
  const engine = useLiveSpeechEngine({ fillerWords: DEFAULT_FILLER_WORDS });

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const audioBlobRef = useRef(null);
  const roundTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);

  const stopMedia = useCallback(() => {
    try {
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // Ignore already stopped recorder
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    clearInterval(roundTimerRef.current);
    clearInterval(countdownTimerRef.current);
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      engine.stop();
      stopMedia();
    };
  }, [clearTimers, engine.stop, stopMedia]);

  const stopSpeakingPhase = useCallback(() => {
    clearTimers();
    engine.stop();
    stopMedia();
    setPhase("guessing");
  }, [clearTimers, engine, stopMedia]);

  const startCountdown = async () => {
    if (!engine.supported) return;
    clearTimers();
    engine.reset();
    audioBlobRef.current = null;
    chunksRef.current = [];
    setGuessInput("");
    setAnalysisResult(null);
    setFallbackUsed(false);
    setAnalyzeError("");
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

      try {
        if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = stream;
          const recorder = new MediaRecorder(stream);
          mediaRecorderRef.current = recorder;
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              chunksRef.current.push(ev.data);
            }
          };
          recorder.onstop = () => {
            const blob = new Blob(chunksRef.current, {
              type: recorder.mimeType || "audio/webm",
            });
            if (blob.size > 0) {
              audioBlobRef.current = blob;
            }
            if (streamRef.current) {
              streamRef.current.getTracks().forEach((t) => t.stop());
              streamRef.current = null;
            }
          };
          recorder.start(250);
        }
      } catch {
        // Live engine still tracks transcript if MediaRecorder cannot initialize
      }

      const started = await engine.start();
      if (!started) {
        stopMedia();
        setPhase("ready");
        return;
      }

      setPhase("playing");
      roundTimerRef.current = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            stopSpeakingPhase();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }, 1000);
  };

  const handleRevealSubmit = async (e) => {
    e.preventDefault();
    const parsedGuess = Math.max(0, Number.parseInt(guessInput || "0", 10) || 0);
    setGuessValue(parsedGuess);
    setPhase("analyzing");
    setAnalyzeError("");

    const blob = audioBlobRef.current;
    if (backendConnected && blob && blob.size > 0) {
      try {
        const formData = new FormData();
        formData.append("file", blob, "guess-your-fillers.webm");
        formData.append("language", "en");

        const response = await authFetch("/analyze", {
          method: "POST",
          body: formData,
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.detail || "Full analysis failed.");
        }

        setAnalysisResult(data);
        setFallbackUsed(false);
        setPhase("result");
        playVictoryChime();
        return;
      } catch (err) {
        setAnalyzeError(err.message || "Full backend analysis unavailable.");
      }
    }

    // Fallback cleanly if backend is offline or clip had no server-detected words
    setAnalysisResult({
      transcript: { text: engine.transcript.fullText },
      analysis: {
        fillers: {
          total_count: engine.stats.fillerCount,
          definite_count: engine.stats.fillerCount,
          possible_count: 0,
          items: [],
        },
        pace: { word_count: engine.stats.wordsCount },
      },
    });
    setFallbackUsed(true);
    setPhase("result");
    playVictoryChime();
  };

  const handleReplay = () => {
    setTopic((prev) => pickRandomTopic(prev));
    setPhase("ready");
  };

  const realCount = analysisResult?.analysis?.fillers?.total_count ?? 0;
  const difference = Math.abs(guessValue - realCount);

  return (
    <div className="space-y-5">
      <GameTopBar
        title="Guess Your Fillers"
        badgeText="45s · Self-Awareness"
        onBack={() => {
          clearTimers();
          engine.stop();
          stopMedia();
          onBack();
        }}
      />

      <GameExplanationBox rules="Speak naturally for 45 seconds on the topic. We hide your filler count while you talk! Afterwards, enter your guess for how many fillers you said, then reveal the real count from the full Whisper + speech analysis and see how close you were." />

      {!engine.supported && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{engine.unsupportedMessage}</span>
        </div>
      )}

      {phase === "ready" && (
        <Card className="space-y-5 p-6">
          <GameTopicBanner
            topic={topic}
            onShuffle={() => setTopic((prev) => pickRandomTopic(prev))}
          />

          <div className="flex justify-end">
            <Button
              size="lg"
              onClick={startCountdown}
              disabled={!engine.supported}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Start 45s Speaking Round</span>
            </Button>
          </div>
        </Card>
      )}

      {phase === "countdown" && (
        <CountdownOverlay count={countdown} topic={topic} />
      )}

      {phase === "playing" && (
        <Card className="space-y-5 border-indigo-200/80 p-6 dark:border-indigo-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Badge variant="indigo">
              <Sparkles className="h-3.5 w-3.5" />
              Fillers Hidden Until Reveal
            </Badge>

            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-1.5 font-mono text-lg font-extrabold text-indigo-700 tabular-nums dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-teal-300">
              <Timer className="h-4 w-4" />
              <span>00:{String(secondsLeft).padStart(2, "0")}</span>
            </div>
          </div>

          <GameTopicBanner topic={topic} disabled />
          <LiveVolumeBar volumeLevel={engine.volumeLevel} />

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">
              Speaking Live ({engine.stats.wordsCount} words)
            </p>
            <p className="min-h-12 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {engine.transcript.fullText || "Keep speaking naturally for 45 seconds..."}
            </p>
          </div>

          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={stopSpeakingPhase}
              disabled={ROUND_SECONDS - secondsLeft < 3}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Finish &amp; Enter Guess</span>
            </Button>
          </div>
        </Card>
      )}

      {phase === "guessing" && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Card className="space-y-5 p-6">
            <div className="flex items-center gap-3">
              <div className="bg-brand-gradient flex h-11 w-11 items-center justify-center rounded-xl text-white">
                <HelpCircle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Time&apos;s Up! Enter Your Guess
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  How many filler words (um, uh, like, you know, basically,
                  actually) do you think you said?
                </p>
              </div>
            </div>

            <form onSubmit={handleRevealSubmit} className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  type="number"
                  min={0}
                  max={200}
                  required
                  value={guessInput}
                  onChange={(e) => setGuessInput(e.target.value)}
                  placeholder="Enter your guess (e.g. 3)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base font-bold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none sm:w-56 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <Button type="submit" size="lg">
                  <Sparkles className="h-4 w-4" />
                  <span>Reveal Real Count</span>
                </Button>
              </div>
            </form>
          </Card>
        </motion.div>
      )}

      {phase === "analyzing" && (
        <Card className="flex flex-col items-center justify-center space-y-3 p-10 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-indigo-600 dark:text-teal-400" />
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Running full Whisper &amp; speech analysis to reveal your real filler count...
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
              <Badge variant={difference === 0 ? "teal" : "indigo"}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                {difference === 0
                  ? "Spot On Prediction!"
                  : `Off by ${difference} filler${difference === 1 ? "" : "s"}`}
              </Badge>
              <h3 className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white">
                Guess vs. Full Analysis Reveal
              </h3>
              {fallbackUsed && analyzeError && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  Full backend analysis note ({analyzeError}) — showing live speech count instead.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-center dark:border-slate-800 dark:bg-slate-800/50">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Your Guess
                </p>
                <p className="mt-1 text-3xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                  {guessValue}
                </p>
              </div>

              <div className="rounded-xl border border-teal-200/80 bg-teal-50/70 p-4 text-center dark:border-teal-900/50 dark:bg-teal-950/30">
                <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                  Real Count
                </p>
                <p className="mt-1 text-3xl font-extrabold text-teal-900 tabular-nums dark:text-teal-200">
                  {realCount}
                </p>
              </div>

              <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-4 text-center dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  Difference
                </p>
                <p className="mt-1 text-3xl font-extrabold text-indigo-950 tabular-nums dark:text-white">
                  {difference}
                </p>
              </div>
            </div>

            {analysisResult?.analysis?.fillers?.items?.length > 0 && (
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <p className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                  Fillers Found ({analysisResult.analysis.fillers.definite_count} definite,{" "}
                  {analysisResult.analysis.fillers.possible_count} possible):
                </p>
                <div className="flex flex-wrap gap-2">
                  {analysisResult.analysis.fillers.items.map((item, idx) => (
                    <Badge
                      key={idx}
                      variant={item.possible_filler ? "warning" : "danger"}
                    >
                      &ldquo;{item.word}&rdquo; @ {item.timestamp}s
                    </Badge>
                  ))}
                </div>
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
