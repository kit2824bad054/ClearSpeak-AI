import { motion } from "framer-motion";
import {
  AlertTriangle,
  Bot,
  Dices,
  Gamepad2,
  Gauge,
  HelpCircle,
  Lock,
  Play,
  Timer,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";
import { getSpeechEngineSupport } from "../engine/liveSpeechEngine";
import DebateAiGame from "./games/DebateAiGame";
import FillerBuzzerGame from "./games/FillerBuzzerGame";
import GuessYourFillersGame from "./games/GuessYourFillersGame";
import JustAMinuteGame from "./games/JustAMinuteGame";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

const GAME_CARDS = [
  {
    id: "filler_buzzer",
    title: "Filler Buzzer",
    duration: "60s · 3 Lives",
    description:
      "Speak on a random topic for 60 seconds. Each filler buzzes, flashes the screen, and costs one life.",
    icon: Zap,
    playable: true,
    accent: "from-rose-500 to-amber-500",
  },
  {
    id: "guess_fillers",
    title: "Guess Your Fillers",
    duration: "45s · Full Analysis",
    description:
      "Speak for 45 seconds with live counts hidden, enter your guess, then reveal the real count and difference.",
    icon: HelpCircle,
    playable: true,
    accent: "from-indigo-600 to-teal-500",
  },
  {
    id: "just_a_minute",
    title: "Just a Minute",
    duration: "60s · Survival",
    description:
      "Speak continuously for 60 seconds—one repeat, >2s pause, or filler word ends the round immediately.",
    icon: Timer,
    playable: true,
    accent: "from-indigo-500 to-blue-500",
  },
  {
    id: "debate_ai",
    title: "Debate the AI",
    duration: "30s · Gemini Rebuttal",
    description:
      "Gemini argues a simple topic in under 80 words; counter by voice for 30s and get scored on structure, clarity & persuasiveness.",
    icon: Bot,
    playable: true,
    accent: "from-teal-500 to-indigo-600",
  },
  {
    id: "pace_racer",
    title: "Pace Racer",
    duration: "Coming Next",
    description:
      "Animated speed racer whose velocity tracks your live WPM with a 130–160 WPM green target zone.",
    icon: Gauge,
    playable: false,
    accent: "from-slate-500 to-slate-600",
  },
  {
    id: "story_dice",
    title: "Story Dice",
    duration: "Coming Next",
    description:
      "Roll 3 random prompt words and weave all three naturally into an impromptu short story.",
    icon: Dices,
    playable: false,
    accent: "from-slate-500 to-slate-600",
  },
];

export default function GamesPage({ backendConnected }) {
  const [activeGame, setActiveGame] = useState(null);
  const support = useMemo(() => getSpeechEngineSupport(), []);

  if (activeGame === "filler_buzzer") {
    return <FillerBuzzerGame onBack={() => setActiveGame(null)} />;
  }
  if (activeGame === "guess_fillers") {
    return (
      <GuessYourFillersGame
        backendConnected={backendConnected}
        onBack={() => setActiveGame(null)}
      />
    );
  }
  if (activeGame === "just_a_minute") {
    return <JustAMinuteGame onBack={() => setActiveGame(null)} />;
  }
  if (activeGame === "debate_ai") {
    return (
      <DebateAiGame
        backendConnected={backendConnected}
        onBack={() => setActiveGame(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Gamepad2 className="h-5 w-5 text-indigo-600 dark:text-teal-400" />
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Speech Training Games
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            Practice fluency, filler awareness, and quick thinking under timed
            challenges powered by the Live Speech Engine.
          </p>
        </div>

        <Badge variant="brand" className="w-fit">
          4 Games Live · 2 Coming Next
        </Badge>
      </section>

      {!support.supported && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{support.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {GAME_CARDS.map((game, idx) => {
          const Icon = game.icon;
          return (
            <motion.div
              key={game.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: idx * 0.05 }}
              className="flex"
            >
              <Card
                className={`flex w-full flex-col justify-between p-5 transition-all duration-200 ${
                  game.playable
                    ? "hover:-translate-y-0.5 hover:border-indigo-300 dark:hover:border-teal-500/50"
                    : "opacity-75"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${game.accent}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <Badge variant={game.playable ? "teal" : "default"}>
                      {game.duration}
                    </Badge>
                  </div>

                  <h3 className="mt-4 text-base font-extrabold text-slate-900 dark:text-white">
                    {game.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {game.description}
                  </p>
                </div>

                <div className="mt-5">
                  {game.playable ? (
                    <Button
                      onClick={() => setActiveGame(game.id)}
                      className="w-full"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>Play {game.title}</span>
                    </Button>
                  ) : (
                    <Button variant="secondary" disabled className="w-full">
                      <Lock className="h-3.5 w-3.5" />
                      <span>Coming Next</span>
                    </Button>
                  )}
                </div>
              </Card>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
