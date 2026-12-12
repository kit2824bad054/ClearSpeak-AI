import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Dumbbell,
  Flame,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Wind,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

function GuidedBreathingModal({ warmup, onClose }) {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [cycle, setCycle] = useState(1);
  const [secondsLeft, setSecondsLeft] = useState(warmup.phases[0]?.seconds || 4);
  const [finished, setFinished] = useState(false);

  const timerRef = useRef(null);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;
        // Advance phase
        setPhaseIdx((currPhase) => {
          const nextPhase = currPhase + 1;
          if (nextPhase < warmup.phases.length) {
            setSecondsLeft(warmup.phases[nextPhase].seconds);
            return nextPhase;
          }
          setCycle((currCycle) => {
            if (currCycle < warmup.cycles) {
              setSecondsLeft(warmup.phases[0].seconds);
              return currCycle + 1;
            }
            setFinished(true);
            clearInterval(timerRef.current);
            return currCycle;
          });
          return 0;
        });
        return prev;
      });
    }, 1000);

    return () => clearInterval(timerRef.current);
  }, [warmup]);

  const currentPhase = warmup.phases[phaseIdx] || warmup.phases[0];
  const isInhale = currentPhase?.label.toLowerCase().includes("inhale");
  const isExhale = currentPhase?.label.toLowerCase().includes("exhale");

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
    >
      <Card className="border-teal-300/80 bg-gradient-to-br from-indigo-50/80 via-white to-teal-50/80 p-6 dark:border-teal-800/60 dark:from-indigo-950/40 dark:via-slate-900 dark:to-teal-950/30">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Badge variant="teal">
              <Wind className="h-3 w-3" />
              Guided Warm-Up
            </Badge>
            <h4 className="mt-1.5 text-base font-bold text-slate-900 dark:text-white">
              {warmup.title}
            </h4>
          </div>
          <Button variant="outline" size="sm" onClick={onClose}>
            <Square className="h-3 w-3 fill-current" />
            <span>Stop</span>
          </Button>
        </div>

        <div className="my-6 flex flex-col items-center text-center">
          {finished ? (
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="space-y-2 py-4"
            >
              <CheckCircle2 className="mx-auto h-12 w-12 text-teal-500" />
              <p className="text-lg font-extrabold text-slate-900 dark:text-white">
                Warm-up complete!
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your breath support is ready for Practice Studio.
              </p>
            </motion.div>
          ) : (
            <>
              <div className="relative flex h-36 w-36 items-center justify-center">
                <motion.div
                  animate={{
                    scale: isInhale ? 1.25 : isExhale ? 0.78 : 1.05,
                  }}
                  transition={{
                    duration: Math.max(1, currentPhase?.seconds || 4),
                    ease: "easeInOut",
                  }}
                  className="bg-brand-gradient absolute inset-3 rounded-full opacity-25 blur-md"
                />
                <motion.div
                  animate={{
                    scale: isInhale ? 1.18 : isExhale ? 0.82 : 1.02,
                  }}
                  transition={{
                    duration: Math.max(1, currentPhase?.seconds || 4),
                    ease: "easeInOut",
                  }}
                  className="bg-brand-gradient relative flex h-28 w-28 flex-col items-center justify-center rounded-full text-white shadow-lg"
                >
                  <span className="font-mono text-2xl font-bold tabular-nums">
                    {secondsLeft}s
                  </span>
                  <span className="text-[10px] font-semibold uppercase opacity-90">
                    Cycle {cycle}/{warmup.cycles}
                  </span>
                </motion.div>
              </div>
              <p className="mt-3 text-sm font-bold text-indigo-700 dark:text-teal-300">
                {currentPhase?.label}
              </p>
            </>
          )}
        </div>
      </Card>
    </motion.div>
  );
}

export default function DrillsPage({ backendConnected }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeWarmup, setActiveWarmup] = useState(null);
  const [twisterCounts, setTwisterCounts] = useState({});
  const [dailyDone, setDailyDone] = useState(false);

  const { authFetch } = useAuth();
  const navigate = useNavigate();

  const fetchDrills = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await authFetch("/drills");
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(json?.detail || "Could not load personalized drills.");
      }
      setData(json);
    } catch (err) {
      setError(err.message || "Failed to load drills.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    fetchDrills();
  }, [fetchDrills]);

  const incrementTwister = (id, maxReps) => {
    setTwisterCounts((prev) => {
      const next = ((prev[id] || 0) + 1) % (maxReps + 1);
      return { ...prev, [id]: next };
    });
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  const daily = data?.weakest_area_drill;
  const twisters = data?.tongue_twisters || [];
  const warmups = data?.breathing_warmups || [];

  return (
    <div className="space-y-7">
      {/* Header */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Daily Speaking Drills &amp; Warm-Ups
          </h2>
          <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            Targeted vocal warm-ups, tongue twisters, and a custom drill chosen
            from your last 5 recordings.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchDrills}
          disabled={loading}
          className="w-fit"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh Drills</span>
        </Button>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {!backendConnected && !data && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
          Start the FastAPI backend to load your personalized drill.
        </div>
      )}

      {/* 1. "Your Weakest Area" Daily Exercise */}
      {daily && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Card className="relative overflow-hidden border-indigo-200/80 p-5 sm:p-6 dark:border-indigo-900/60">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-indigo-600 via-blue-500 to-teal-400"
            />
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="brand">
                    <Flame className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    Your Weakest Area Daily Exercise
                  </Badge>
                  <Badge variant="default">{daily.area_label}</Badge>
                  <Badge variant="teal">{daily.duration_minutes} min</Badge>
                </div>

                <h3 className="text-lg font-extrabold text-slate-900 sm:text-xl dark:text-white">
                  {daily.title}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                  {daily.reason}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant={dailyDone ? "outline" : "default"}
                  size="sm"
                  onClick={() => setDailyDone((prev) => !prev)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{dailyDone ? "Completed Today" : "Mark Done"}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate("/")}>
                  <Mic className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
                  <span>Practice in Studio</span>
                </Button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200/75 bg-slate-50/80 p-4 lg:col-span-7 dark:border-slate-800 dark:bg-slate-800/50">
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Step-by-Step Drill
                </p>
                <ol className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm dark:text-slate-200">
                  {(daily.steps || []).map((step, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="bg-brand-gradient flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-teal-200/75 bg-teal-50/50 p-4 lg:col-span-5 dark:border-teal-900/50 dark:bg-teal-950/25">
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    Try Saying This Aloud
                  </p>
                  <p className="text-sm font-semibold leading-relaxed text-slate-800 dark:text-slate-100">
                    &ldquo;{daily.practice_prompt}&rdquo;
                  </p>
                </div>
                {daily.analyzed_count > 0 && daily.averages && (
                  <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="rounded-lg bg-white/80 px-2 py-1 font-medium dark:bg-slate-900/70">
                      Last {daily.analyzed_count} avg: {daily.averages.clarity}/100
                    </span>
                    <span className="rounded-lg bg-white/80 px-2 py-1 font-medium dark:bg-slate-900/70">
                      {daily.averages.wpm} WPM
                    </span>
                    <span className="rounded-lg bg-white/80 px-2 py-1 font-medium dark:bg-slate-900/70">
                      {daily.averages.fillers} fillers
                    </span>
                  </div>
                )}
              </div>
            </div>
          </Card>
        </motion.section>
      )}

      {/* Guided Breathing Player */}
      <AnimatePresence>
        {activeWarmup && (
          <GuidedBreathingModal
            warmup={activeWarmup}
            onClose={() => setActiveWarmup(null)}
          />
        )}
      </AnimatePresence>

      {/* 2. Breathing Warm-ups */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Wind className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Breathing Warm-Ups
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {warmups.map((item) => (
            <Card
              key={item.id}
              className="flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {item.title}
                  </h4>
                  <Badge variant="indigo">{item.cycles}x</Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {item.goal}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {item.phases.map((p, idx) => (
                    <span
                      key={idx}
                      className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {p.label.split(" ")[0]} {p.seconds}s
                    </span>
                  ))}
                </div>
              </div>

              <Button
                variant={activeWarmup?.id === item.id ? "secondary" : "outline"}
                size="sm"
                onClick={() =>
                  setActiveWarmup(activeWarmup?.id === item.id ? null : item)
                }
                className="mt-4 w-full"
              >
                {activeWarmup?.id === item.id ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Close Timer</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current text-indigo-600 dark:text-teal-400" />
                    <span>Start Guided Timer</span>
                  </>
                )}
              </Button>
            </Card>
          ))}
        </div>
      </section>

      {/* 3. Tongue Twisters */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Dumbbell className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Tongue Twisters
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {twisters.map((twister) => {
            const count = twisterCounts[twister.id] || 0;
            const completed = count >= twister.repetitions;
            return (
              <Card
                key={twister.id}
                className={`flex flex-col justify-between p-5 transition-all duration-200 hover:-translate-y-0.5 ${
                  completed
                    ? "border-teal-300/80 dark:border-teal-800/70"
                    : ""
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {twister.title}
                    </h4>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="default">{twister.difficulty}</Badge>
                      <Badge variant="brand">{twister.focus}</Badge>
                    </div>
                  </div>

                  <p className="rounded-xl border border-slate-200/75 bg-slate-50/90 p-3.5 text-sm font-bold leading-relaxed text-slate-900 dark:border-slate-800 dark:bg-slate-950/50 dark:text-white">
                    &ldquo;{twister.text}&rdquo;
                  </p>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <strong>Tip:</strong> {twister.tip}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-600 tabular-nums dark:text-slate-300">
                    Reps: {count} / {twister.repetitions}
                  </span>
                  <Button
                    size="sm"
                    variant={completed ? "default" : "outline"}
                    onClick={() =>
                      incrementTwister(twister.id, twister.repetitions)
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {completed ? "Completed! (Tap to reset)" : "Count 1 Rep"}
                    </span>
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
