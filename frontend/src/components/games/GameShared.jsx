import { motion } from "framer-motion";
import { ArrowLeft, Info, Shuffle, Volume2 } from "lucide-react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";

export const GAME_TOPICS = [
  "Why students should learn public speaking early",
  "Describe a favorite project or skill you are proud of",
  "Should college homework be replaced by hands-on labs?",
  "How technology has changed the way we communicate",
  "Explain your morning routine like it is an Olympic sport",
  "One mistake that taught you a valuable lesson",
  "If you could build an app for your campus, what would it do?",
  "Why taking breaks actually makes studying more productive",
  "Convince someone to read your favorite book or watch your favorite film",
  "What makes a great teammate during group projects?",
];

export function pickRandomTopic(excludeTopic = "") {
  const pool = GAME_TOPICS.filter((t) => t !== excludeTopic);
  return pool[Math.floor(Math.random() * pool.length)] || GAME_TOPICS[0];
}

export function GameTopBar({ title, badgeText, onBack }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          <span>All Games</span>
        </Button>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl dark:text-white">
              {title}
            </h2>
            {badgeText && <Badge variant="brand">{badgeText}</Badge>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function GameExplanationBox({ rules }) {
  return (
    <div className="flex items-start gap-2.5 rounded-2xl border border-indigo-200/75 bg-indigo-50/70 p-4 text-xs leading-relaxed text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-indigo-200">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-teal-400" />
      <div className="space-y-1">
        <p className="font-bold">How to Play</p>
        <p>{rules}</p>
      </div>
    </div>
  );
}

export function GameTopicBanner({ topic, onShuffle, disabled }) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950/50">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Your Speaking Topic
        </p>
        <p className="mt-0.5 text-sm font-bold text-slate-900 sm:text-base dark:text-white">
          &ldquo;{topic}&rdquo;
        </p>
      </div>
      {onShuffle && (
        <Button
          variant="outline"
          size="sm"
          onClick={onShuffle}
          disabled={disabled}
          className="w-fit shrink-0"
        >
          <Shuffle className="h-3.5 w-3.5" />
          <span>New Topic</span>
        </Button>
      )}
    </div>
  );
}

export function CountdownOverlay({ count, topic }) {
  return (
    <Card className="flex flex-col items-center justify-center p-10 text-center">
      <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-teal-400">
        Get Ready to Speak
      </p>
      <motion.div
        key={count}
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 18 }}
        className="bg-brand-gradient my-5 flex h-24 w-24 items-center justify-center rounded-full text-4xl font-extrabold text-white shadow-xl"
      >
        {count > 0 ? count : "GO!"}
      </motion.div>
      {topic && (
        <p className="max-w-md text-sm font-semibold text-slate-700 dark:text-slate-300">
          Topic: &ldquo;{topic}&rdquo;
        </p>
      )}
    </Card>
  );
}

export function LiveVolumeBar({ volumeLevel }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
          <Volume2 className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
          Mic Volume
        </span>
        <span className="font-mono text-slate-500 dark:text-slate-400">
          {volumeLevel}%
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
        <div
          className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-400 transition-all duration-75"
          style={{ width: `${volumeLevel}%` }}
        />
      </div>
    </div>
  );
}
