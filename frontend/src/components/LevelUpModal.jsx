import { AnimatePresence, motion } from "framer-motion";
import { Sparkles, Trophy, X } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export default function LevelUpModal({ levelUpEvent, onClose }) {
  return (
    <AnimatePresence>
      {levelUpEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Level Up Celebration"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.72, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 12 }}
            transition={{ type: "spring", stiffness: 280, damping: 20 }}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-teal-300/60 bg-white p-6 text-center shadow-2xl sm:p-8 dark:border-teal-700/60 dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close level up modal"
              className="absolute top-4 right-4 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Glowing Badge Animation */}
            <div className="relative mx-auto mb-5 flex h-24 w-24 items-center justify-center">
              <motion.span
                aria-hidden="true"
                animate={{ scale: [1, 1.35, 1], opacity: [0.55, 0.15, 0.55] }}
                transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                className="bg-brand-gradient absolute inset-0 rounded-full blur-md"
              />
              <motion.div
                initial={{ rotate: -20, scale: 0.6 }}
                animate={{ rotate: [0, -8, 8, 0], scale: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.1 }}
                className="bg-brand-gradient relative flex h-20 w-20 items-center justify-center rounded-2xl text-white shadow-xl"
              >
                <Trophy className="h-10 w-10" />
              </motion.div>
            </div>

            <Badge variant="teal" className="px-3 py-1">
              <Sparkles className="h-3.5 w-3.5" />
              Level Up!
            </Badge>

            <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Level {levelUpEvent.newLevel} Reached
            </h3>
            <p className="mt-1 text-sm font-semibold text-indigo-600 dark:text-teal-400">
              {levelUpEvent.xpInfo?.title || "Clear Communicator"}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              You leveled up from Level {levelUpEvent.previousLevel} with +
              {levelUpEvent.xpEarned} XP this session! Every improvement adds up.
            </p>

            {levelUpEvent.xpInfo && (
              <div className="mt-5 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-3.5 text-left dark:border-slate-800 dark:bg-slate-800/50">
                <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-700 dark:text-slate-200">
                    Total XP: {levelUpEvent.xpInfo.total_xp}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {levelUpEvent.xpInfo.xp_needed_for_next} XP to Lv{" "}
                    {levelUpEvent.newLevel + 1}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${levelUpEvent.xpInfo.progress_percent}%` }}
                    transition={{ duration: 0.8, delay: 0.2 }}
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-400"
                  />
                </div>
              </div>
            )}

            <Button size="lg" onClick={onClose} className="mt-6 w-full">
              Keep Practicing
            </Button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
