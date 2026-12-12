import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Clock,
  Play,
  RotateCcw,
  ShieldAlert,
  Timer,
  Trophy,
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

export default function JustAMinuteGame({ onBack }) {
  const [phase, setPhase] = useState("ready"); // "ready" | "countdown" | "playing" | "result"
  const [countdown, setCountdown] = useState(3);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);
  const [topic, setTopic] = useState(() => pickRandomTopic());
  const [foul, setFoul] = useState(null); // { rule, detail, atSecond } | null
  const [flashActive, setFlashActive] = useState(false);

  const engine = useLiveSpeechEngine({
    fillerWords: DEFAULT_FILLER_WORDS,
    silenceThresholdMs: 2000,
  });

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

  const endWithWin = useCallback(() => {
    clearTimers();
    engine.stop();
    setFoul(null);
    setPhase("result");
    playVictoryChime();
  }, [clearTimers, engine]);

  const triggerFoul = useCallback(
    (rule, detail) => {
      if (phaseRef.current !== "playing") return;
      phaseRef.current = "result";
      clearTimers();
      engine.stop();
      playBuzzerSound();
      setFlashActive(true);
      flashTimerRef.current = setTimeout(() => setFlashActive(false), 450);

      setFoul({
        rule,
        detail,
        atSecond: ROUND_SECONDS - secondsLeftRef.current,
      });
      setPhase("result");
    },
    [clearTimers, engine.stop]
  );

  // Subscribe to all 3 failure conditions: repeats, >2s silence, and fillers
  useEffect(() => {
    if (phase !== "playing") return undefined;

    const unsubs = [
      engine.on("repeated", (evt) => {
        triggerFoul("Repeated Word", `You repeated "${evt.word}".`);
      }),
      engine.on("filler", (evt) => {
        triggerFoul("Filler Word", `Detected filler "${evt.phrase}".`);
      }),
      engine.on("silence", (evt) => {
        triggerFoul(
          "Long Pause",
          `Paused silently for ${evt.durationSeconds}s (> 2.0s limit).`
        );
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, [phase, engine.on, triggerFoul]);

  const startCountdown = async () => {
    if (!engine.supported) return;
    clearTimers();
    engine.reset();
    setFoul(null);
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
            endWithWin();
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

  const survivedSeconds = foul ? foul.atSecond : ROUND_SECONDS;

  return (
    <div className="relative space-y-5">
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
        title="Just a Minute"
        badgeText="60s · Zero Fouls"
        onBack={() => {
          clearTimers();
          engine.stop();
          onBack();
        }}
      />

      <GameExplanationBox rules="Speak smoothly on the topic for a full 60 seconds. You fail immediately on your very first consecutive repeated word (e.g., 'I I'), any silence longer than 2 seconds, or any filler word (um, uh, like, you know, basically, actually)." />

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

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="danger">No Repeats</Badge>
              <Badge variant="warning">No &gt; 2s Pauses</Badge>
              <Badge variant="indigo">No Fillers</Badge>
            </div>

            <Button
              size="lg"
              onClick={startCountdown}
              disabled={!engine.supported}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Start 60s Survival</span>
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
            <div className="flex items-center gap-2">
              <Badge variant="teal">Zero Fouls Active</Badge>
              {engine.isSilent && engine.silentDurationMs > 800 && (
                <Badge variant="warning">
                  <Clock className="h-3 w-3" />
                  Silence {(engine.silentDurationMs / 1000).toFixed(1)}s / 2.0s
                </Badge>
              )}
            </div>

            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-1.5 font-mono text-lg font-extrabold text-indigo-700 tabular-nums dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-teal-300">
              <Timer className="h-4 w-4" />
              <span>00:{String(secondsLeft).padStart(2, "0")}</span>
            </div>
          </div>

          <GameTopicBanner topic={topic} disabled />
          <LiveVolumeBar volumeLevel={engine.volumeLevel} />

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">
              Live Speech ({engine.stats.wordsCount} words)
            </p>
            <p className="min-h-12 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {engine.transcript.fullText || "Keep speaking continuously without pauses..."}
            </p>
          </div>

          <div className="flex justify-end">
            <Button
              variant="destructive"
              size="sm"
              onClick={() => triggerFoul("Stopped Early", "Ended the round manually.")}
            >
              Forfeit Round
            </Button>
          </div>
        </Card>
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
                  !foul
                    ? "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                    : "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                }`}
              >
                {!foul ? (
                  <Trophy className="h-7 w-7" />
                ) : (
                  <ShieldAlert className="h-7 w-7" />
                )}
              </div>

              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                {!foul ? "Champion! Full 60 Seconds Clean!" : `Foul: ${foul.rule}`}
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {!foul
                  ? "No repetitions, no fillers, and no long pauses for a full minute!"
                  : foul.detail}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  Time Survived
                </p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                  {survivedSeconds}s / 60s
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  Words Spoken
                </p>
                <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                  {engine.stats.wordsCount}
                </p>
              </div>
            </div>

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
