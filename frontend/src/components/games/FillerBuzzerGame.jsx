import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Heart,
  Play,
  RotateCcw,
  Timer,
  Trophy,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FILLER_WORDS } from "../../engine/liveSpeechEngine";
import { useLiveSpeechEngine } from "../../hooks/useLiveSpeechEngine";
import {
  playBuzzerSound,
  playCountdownBeep,
  playVictoryChime,
} from "../../utils/soundEffects";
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

const ROUND_SECONDS = 60;
const MAX_LIVES = 3;

export default function FillerBuzzerGame({ onBack }) {
  const [phase, setPhase] = useState("ready"); // "ready" | "countdown" | "playing" | "result"
  const [countdown, setCountdown] = useState(3);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);
  const [lives, setLives] = useState(MAX_LIVES);
  const [topic, setTopic] = useState(() => pickRandomTopic());
  const [caughtFillers, setCaughtFillers] = useState([]);
  const [flashActive, setFlashActive] = useState(false);
  const [outcome, setOutcome] = useState("won"); // "won" | "buzzed_out"

  const engine = useLiveSpeechEngine({ fillerWords: DEFAULT_FILLER_WORDS });
  const roundTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const flashTimerRef = useRef(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const secondsLeftRef = useRef(secondsLeft);
  secondsLeftRef.current = secondsLeft;

  const clearTimers = useCallback(() => {
    clearInterval(roundTimerRef.current);
    clearInterval(countdownTimerRef.current);
    clearTimeout(flashTimerRef.current);
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      engine.stop();
    };
  }, [clearTimers, engine.stop]);

  const finishGame = useCallback(
    (resultOutcome) => {
      clearTimers();
      engine.stop();
      setOutcome(resultOutcome);
      setPhase("result");
      if (resultOutcome === "won") {
        playVictoryChime();
      }
    },
    [clearTimers, engine]
  );

  // Listen for live filler detections while playing
  useEffect(() => {
    if (phase !== "playing") return undefined;

    const unsub = engine.on("filler", (evt) => {
      if (phaseRef.current !== "playing") return;
      playBuzzerSound();
      setFlashActive(true);
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setFlashActive(false), 450);

      setCaughtFillers((prev) => [
        ...prev,
        { phrase: evt.phrase, atSecond: ROUND_SECONDS - secondsLeftRef.current },
      ]);

      setLives((prevLives) => {
        const nextLives = Math.max(0, prevLives - 1);
        if (nextLives === 0) {
          setTimeout(() => finishGame("buzzed_out"), 220);
        }
        return nextLives;
      });
    });

    return unsub;
  }, [phase, engine.on, finishGame]);

  const startCountdown = async () => {
    if (!engine.supported) return;
    clearTimers();
    engine.reset();
    setLives(MAX_LIVES);
    setSecondsLeft(ROUND_SECONDS);
    setCaughtFillers([]);
    setOutcome("won");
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
            finishGame("won");
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }, 1000);
  };

  const handleReplay = () => {
    setTopic((prev) => pickRandomTopic(prev));
    setPhase("ready");
  };

  const survivedSeconds = ROUND_SECONDS - secondsLeft;

  return (
    <div className="relative space-y-5">
      {/* Screen Flash Overlay on Buzzer Hit */}
      <AnimatePresence>
        {flashActive && (
          <motion.div
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-50 bg-rose-500/45 ring-8 ring-inset ring-rose-500"
          />
        )}
      </AnimatePresence>

      <GameTopBar
        title="Filler Buzzer"
        badgeText="60s · 3 Lives"
        onBack={() => {
          clearTimers();
          engine.stop();
          onBack();
        }}
      />

      <GameExplanationBox rules="Speak for 60 seconds on the random topic shown below without using filler words (um, uh, like, you know, basically, actually). Each detected filler triggers a buzzer sound, flashes the screen, and costs 1 of your 3 lives." />

      {!engine.supported && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{engine.unsupportedMessage}</span>
        </div>
      )}

      {engine.error && engine.supported && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {engine.error}
        </div>
      )}

      {phase === "ready" && (
        <Card className="space-y-5 p-6">
          <GameTopicBanner
            topic={topic}
            onShuffle={() => setTopic((prev) => pickRandomTopic(prev))}
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              {Array.from({ length: MAX_LIVES }).map((_, idx) => (
                <Heart
                  key={idx}
                  className="h-6 w-6 fill-rose-500 text-rose-500"
                />
              ))}
              <span className="ml-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                3 Lives Ready
              </span>
            </div>

            <Button
              size="lg"
              onClick={startCountdown}
              disabled={!engine.supported}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Start 60s Challenge</span>
            </Button>
          </div>
        </Card>
      )}

      {phase === "countdown" && (
        <CountdownOverlay count={countdown} topic={topic} />
      )}

      {phase === "playing" && (
        <motion.div
          animate={flashActive ? { x: [-8, 8, -6, 6, 0] } : { x: 0 }}
          transition={{ duration: 0.35 }}
        >
          <Card className="space-y-5 border-indigo-200/80 p-6 dark:border-indigo-900/60">
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* 3 Lives HUD */}
              <div className="flex items-center gap-2">
                {Array.from({ length: MAX_LIVES }).map((_, idx) => {
                  const alive = idx < lives;
                  return (
                    <motion.div
                      key={idx}
                      animate={alive ? { scale: 1 } : { scale: 0.85, opacity: 0.3 }}
                    >
                      <Heart
                        className={`h-7 w-7 transition ${
                          alive
                            ? "fill-rose-500 text-rose-500 drop-shadow-xs"
                            : "text-slate-300 dark:text-slate-700"
                        }`}
                      />
                    </motion.div>
                  );
                })}
                <span className="ml-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                  {lives} {lives === 1 ? "life" : "lives"} left
                </span>
              </div>

              {/* 60s Countdown HUD */}
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-1.5 font-mono text-lg font-extrabold text-indigo-700 tabular-nums dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-teal-300">
                <Timer className="h-4 w-4" />
                <span>00:{String(secondsLeft).padStart(2, "0")}</span>
              </div>
            </div>

            <GameTopicBanner topic={topic} disabled />

            <LiveVolumeBar volumeLevel={engine.volumeLevel} />

            {/* Live Transcript Feed */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-slate-400">
                  Live Speech
                </span>
                <span className="font-semibold text-slate-500">
                  {engine.stats.wordsCount} words
                </span>
              </div>
              <p className="min-h-12 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {engine.transcript.fullText || "Start speaking cleanly..."}
              </p>
            </div>

            {caughtFillers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-rose-600 dark:text-rose-400">
                  Caught:
                </span>
                {caughtFillers.map((f, idx) => (
                  <Badge key={idx} variant="danger">
                    <Zap className="h-3 w-3" />
                    &ldquo;{f.phrase}&rdquo; ({f.atSecond}s)
                  </Badge>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => finishGame("buzzed_out")}
              >
                End Round Early
              </Button>
            </div>
          </Card>
        </motion.div>
      )}

      {phase === "result" && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Card className="space-y-5 p-6">
            <div className="flex flex-col items-center text-center">
              <div
                className={`mb-3 flex h-14 w-14 items-center justify-center rounded-2xl ${
                  outcome === "won"
                    ? "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                    : "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                }`}
              >
                {outcome === "won" ? (
                  <Trophy className="h-7 w-7" />
                ) : (
                  <Zap className="h-7 w-7" />
                )}
              </div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                {outcome === "won"
                  ? "Clean Run — You Survived 60s!"
                  : "Buzzed Out!"}
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {outcome === "won"
                  ? `You finished with ${lives} ${lives === 1 ? "life" : "lives"} remaining.`
                  : `You lasted ${survivedSeconds}s before running out of lives.`}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  Time
                </p>
                <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                  {outcome === "won" ? 60 : survivedSeconds}s
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  Lives Left
                </p>
                <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                  {lives} / 3
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  Words
                </p>
                <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                  {engine.stats.wordsCount}
                </p>
              </div>
            </div>

            {caughtFillers.length > 0 && (
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-4 dark:border-rose-900/50 dark:bg-rose-950/30">
                <p className="mb-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                  Caught Fillers ({caughtFillers.length}):
                </p>
                <div className="flex flex-wrap gap-2">
                  {caughtFillers.map((item, idx) => (
                    <Badge key={idx} variant="danger">
                      &ldquo;{item.phrase}&rdquo; @ {item.atSecond}s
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
