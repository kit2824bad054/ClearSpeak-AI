import { AnimatePresence, animate, motion } from "framer-motion";
import { jsPDF } from "jspdf";
import {
  Activity,
  AudioWaveform,
  BookOpenCheck,
  CheckCheck,
  Download,
  FileText,
  Gauge,
  Lightbulb,
  Loader2,
  MessageSquareWarning,
  Play,
  RefreshCw,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import {
  buildCorrectedTranscript,
  findMistakeFeedback,
  mapMistakesToWordTokens,
  splitRawTranscriptByMistakes,
} from "../utils/grammarHelpers";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

function getPaceBadge(status) {
  switch (status) {
    case "optimal":
      return { label: "On Target (130-160)", variant: "success" };
    case "too_slow":
      return { label: "Too Slow (< 130)", variant: "warning" };
    case "too_fast":
      return { label: "Too Fast (> 160)", variant: "danger" };
    default:
      return { label: "No Speech", variant: "default" };
  }
}

function getClarityVariant(rating) {
  switch (rating) {
    case "Excellent":
      return "teal";
    case "Good":
      return "indigo";
    case "Fair":
      return "warning";
    default:
      return "danger";
  }
}

function getExpressivenessBadge(status) {
  switch (status) {
    case "expressive":
      return { label: "Expressive", variant: "teal" };
    case "moderate":
      return { label: "Moderate Variety", variant: "indigo" };
    case "monotone":
      return { label: "Monotone Detected", variant: "warning" };
    default:
      return { label: "Unavailable", variant: "default" };
  }
}

function getGrammarBadge(score, mistakeCount) {
  const numeric = Number(score) || 0;
  if (mistakeCount === 0 || numeric >= 90) {
    return { label: "Strong Grammar", variant: "teal" };
  }
  if (numeric >= 75) {
    return { label: "Good", variant: "indigo" };
  }
  if (numeric >= 55) {
    return { label: "Needs Polish", variant: "warning" };
  }
  return { label: "Focus Area", variant: "danger" };
}

function CircularScoreGauge({
  score,
  badgeLabel,
  badgeVariant = "indigo",
  description,
  gradId = "clarityGaugeGradient",
  gradientStops = [
    { offset: "0%", color: "#4f46e5" },
    { offset: "55%", color: "#2563eb" },
    { offset: "100%", color: "#14b8a6" },
  ],
  auraClass = "from-indigo-500/15 to-teal-400/20",
  compact = false,
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const [displayScore, setDisplayScore] = useState(0);

  useEffect(() => {
    const controls = animate(0, clamped, {
      duration: 1.05,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplayScore(Math.round(latest * 10) / 10),
    });
    return () => controls.stop();
  }, [clamped]);

  const targetOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className={`flex items-center ${compact ? "gap-3.5" : "gap-5"}`}>
      <div
        className={`relative shrink-0 ${
          compact ? "h-24 w-24" : "h-28 w-28 sm:h-32 sm:w-32"
        }`}
      >
        {/* Soft glowing aura behind gauge */}
        <div
          aria-hidden="true"
          className={`absolute inset-3 rounded-full bg-gradient-to-tr blur-md ${auraClass}`}
        />

        <svg className="relative h-full w-full -rotate-90" viewBox="0 0 132 132">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              {gradientStops.map((stop) => (
                <stop
                  key={stop.offset}
                  offset={stop.offset}
                  stopColor={stop.color}
                />
              ))}
            </linearGradient>
          </defs>

          <circle
            cx="66"
            cy="66"
            r={radius}
            fill="none"
            strokeWidth="10"
            className="stroke-slate-200/85 dark:stroke-slate-800"
          />

          <motion.circle
            cx="66"
            cy="66"
            r={radius}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white ${
              compact ? "text-xl" : "text-2xl"
            }`}
          >
            {Number.isInteger(clamped)
              ? Math.round(displayScore)
              : displayScore.toFixed(1)}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            / 100
          </span>
        </div>
      </div>

      <div className="min-w-0 space-y-1.5">
        <Badge variant={badgeVariant} className="px-2.5 py-0.5">
          {badgeLabel}
        </Badge>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {description}
        </p>
      </div>
    </div>
  );
}

function findMatchingFiller(word, fillerItems) {
  const wStart = Number(word.start ?? 0);
  const wEnd = Number(word.end ?? wStart);
  return fillerItems.find(
    (item) => wStart >= item.start - 0.02 && wEnd <= item.end + 0.02
  );
}

function generateImprovementTips(analysis) {
  const tips = [];
  const { pace, fillers, pauses, volume_consistency: volume } = analysis;

  if (pace.status === "too_slow") {
    tips.push(
      `Speed up slightly: your pace was ${pace.wpm} WPM. Aim for 130-160 WPM by connecting ideas without trailing off between phrases.`
    );
  } else if (pace.status === "too_fast") {
    tips.push(
      `Slow down a little: your pace was ${pace.wpm} WPM. Aim for 130-160 WPM and take a short breath at the end of each sentence.`
    );
  }

  if (fillers.total_count > 0) {
    const counts = {};
    fillers.items.forEach((item) => {
      counts[item.word] = (counts[item.word] || 0) + 1;
    });
    const topFiller = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];

    if (fillers.definite_count > 0) {
      tips.push(
        `Replace filler words like "${topFiller}" with a silent pause — pausing for half a second sounds confident and gives you time to think.`
      );
    } else {
      tips.push(
        `Watch out for possible fillers like "${topFiller}" (${fillers.possible_count} detected). Double-check whether each one was needed in your sentence.`
      );
    }
  }

  if (pauses.count > 0) {
    tips.push(
      `You had ${pauses.count} pause${pauses.count > 1 ? "s" : ""} longer than 1 second. Try outlining 3 quick bullet points before speaking so transitions stay smooth.`
    );
  }

  if (
    volume.available &&
    volume.consistency_score !== null &&
    volume.consistency_score < 75
  ) {
    tips.push(
      `Keep a steady distance from your microphone and project evenly — your volume consistency was ${volume.consistency_score}%.`
    );
  }

  const pitch = analysis.pitch_expressiveness;
  if (pitch?.available && pitch.is_monotone) {
    tips.push(
      `Vary your vocal pitch more — your expressiveness score was ${pitch.expressiveness_score}/100 (monotone). Emphasize key nouns and raise pitch slightly at the start of new ideas.`
    );
  }

  const fallbackTips = [
    `Great pacing (${pace.wpm} WPM)! Keep practicing in the 130-160 WPM sweet spot so your delivery feels natural and easy to follow.`,
    "Record a second 30-second take on the same topic and compare your clarity score to see quick progress.",
    "Emphasize key words slightly and finish the last word of every sentence clearly instead of dropping your voice.",
  ];

  for (const fallback of fallbackTips) {
    if (tips.length >= 3) break;
    if (!tips.includes(fallback)) {
      tips.push(fallback);
    }
  }

  return tips.slice(0, 3);
}

function ScoreTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="font-bold text-slate-900 dark:text-white">{item.name}</p>
      <p className="mt-0.5 text-slate-600 dark:text-slate-300">
        {item.percent}% ({item.earned} / {item.max} pts)
      </p>
    </div>
  );
}

function exportReportPdf({ result, tips, practiceFeedback, grammarData }) {
  const { transcript, analysis } = result;
  const { pace, fillers, pauses, volume_consistency: volume, clarity } = analysis;
  const breakdown = clarity.breakdown || {};

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed = 24) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
  };

  const addHeading = (text) => {
    ensureSpace(30);
    y += 10;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(30, 41, 59);
    doc.text(text, margin, y);
    y += 18;
  };

  const addParagraph = (text, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(String(text || ""), maxWidth);
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin, y);
      y += 15;
    }
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(79, 70, 229);
  doc.text("ClearSpeak AI — Speech Report", margin, y);
  y += 18;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  const reportDate = result.created_at
    ? new Date(result.created_at).toLocaleString()
    : new Date().toLocaleString();
  doc.text(`Generated: ${reportDate}`, margin, y);
  y += 16;

  addHeading("Summary Metrics");
  addParagraph(
    `Clarity Score: ${clarity.score} / 100 (${clarity.rating})  —  ` +
      `Pace ${breakdown.pace_points ?? 0}/30, Fillers ${breakdown.filler_points ?? 0}/30, ` +
      `Pauses ${breakdown.pause_points ?? 0}/20, Volume ${breakdown.volume_points ?? 0}/20`,
    true
  );
  addParagraph(
    `Speaking Pace: ${pace.wpm} WPM (${pace.word_count} words in ${pace.duration_seconds}s, target 130-160 WPM)`
  );
  addParagraph(
    `Filler Words: ${fillers.total_count} total (${fillers.definite_count} definite, ${fillers.possible_count} possible)`
  );
  addParagraph(
    `Long Pauses (> 1s): ${pauses.count} (${pauses.total_pause_duration}s total)`
  );
  if (volume?.available && volume.consistency_score !== null) {
    addParagraph(
      `Volume Consistency: ${volume.consistency_score}% (${volume.status})`
    );
  }
  const pitch = analysis.pitch_expressiveness;
  if (pitch?.available && pitch.expressiveness_score !== null) {
    addParagraph(
      `Vocal Expressiveness (Pitch): ${pitch.expressiveness_score} / 100 (${pitch.status})`
    );
  }
  if (grammarData && typeof grammarData.score === "number") {
    addParagraph(
      `Grammar Score: ${grammarData.score} / 100 (${grammarData.mistake_count ?? 0} spoken grammar issue(s))`
    );
  }

  addHeading("3 Simple Tips to Improve");
  tips.forEach((tip, idx) => {
    addParagraph(`${idx + 1}. ${tip}`);
  });

  if (practiceFeedback) {
    addHeading("Practice Mode Evaluation");
    addParagraph(`Topic: ${practiceFeedback.topic}`, true);
    addParagraph(
      `Relevance (${practiceFeedback.relevance_score}/10): ${practiceFeedback.relevance_feedback}`
    );
    addParagraph(
      `Structure (${practiceFeedback.structure_score}/10): ${practiceFeedback.structure_feedback}`
    );
    addParagraph(`Improved Version: ${practiceFeedback.improved_version}`);
  }

  addHeading("Transcript");
  addParagraph(transcript?.text || "No transcript available.");

  const dateSlug = new Date().toISOString().slice(0, 10);
  doc.save(`ClearSpeak-Report-${dateSlug}.pdf`);
}

export default function AnalysisReport({
  result,
  practiceFeedback = null,
  backendConnected = true,
  isDark = false,
  hasSessionAudio = false,
  activeAudioTime = null,
  onWordClick = null,
}) {
  const { authFetch } = useAuth();
  const [grammarData, setGrammarData] = useState(result?.grammar || null);
  const [grammarLoading, setGrammarLoading] = useState(false);
  const [grammarError, setGrammarError] = useState("");
  const [selectedMistakeIdx, setSelectedMistakeIdx] = useState(null);
  const [showCorrectedTranscript, setShowCorrectedTranscript] = useState(false);
  const [speakingId, setSpeakingId] = useState(null);

  const transcriptText = (result?.transcript?.text || "").trim();

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const speakText = useCallback(
    (text, id) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setGrammarError(
          "Text-to-speech is not supported in this browser."
        );
        return;
      }
      if (!text) return;
      if (speakingId === id) {
        stopSpeech();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = 0.96;
      utterance.onend = () => setSpeakingId(null);
      utterance.onerror = () => setSpeakingId(null);
      setSpeakingId(id);
      window.speechSynthesis.speak(utterance);
    },
    [speakingId, stopSpeech]
  );

  useEffect(() => () => stopSpeech(), [stopSpeech]);

  const attemptId =
    typeof result?.attempt_id === "number" ? result.attempt_id : null;

  const fetchGrammarCheck = useCallback(
    async (textToCheck, currentAttemptId = attemptId) => {
      if (!textToCheck) return;
      setGrammarLoading(true);
      setGrammarError("");
      try {
        const response = await authFetch("/grammar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: textToCheck,
            attempt_id: currentAttemptId,
          }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.detail || "Could not check spoken grammar.");
        }
        setGrammarData(data);
      } catch (err) {
        setGrammarError(err.message || "Could not check spoken grammar.");
      } finally {
        setGrammarLoading(false);
      }
    },
    [authFetch, attemptId]
  );

  useEffect(() => {
    stopSpeech();
    setSelectedMistakeIdx(null);
    setShowCorrectedTranscript(false);
    setGrammarError("");

    if (result?.grammar) {
      setGrammarData(result.grammar);
      setGrammarLoading(false);
      return;
    }

    setGrammarData(null);
    if (!transcriptText || !backendConnected) return;

    let cancelled = false;
    (async () => {
      setGrammarLoading(true);
      try {
        const response = await authFetch("/grammar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transcript: transcriptText,
            attempt_id: attemptId,
          }),
        });
        const data = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok) {
          throw new Error(data?.detail || "Could not check spoken grammar.");
        }
        setGrammarData(data);
      } catch (err) {
        if (!cancelled) {
          setGrammarError(err.message || "Could not check spoken grammar.");
        }
      } finally {
        if (!cancelled) setGrammarLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [result, transcriptText, attemptId, backendConnected, authFetch, stopSpeech]);

  const grammarMistakes = useMemo(
    () => (Array.isArray(grammarData?.mistakes) ? grammarData.mistakes : []),
    [grammarData]
  );

  const selectedMistake =
    selectedMistakeIdx !== null && grammarMistakes[selectedMistakeIdx]
      ? grammarMistakes[selectedMistakeIdx]
      : null;

  const selectedMistakeFeedback = useMemo(
    () => findMistakeFeedback(selectedMistake, grammarData),
    [selectedMistake, grammarData]
  );

  const correctedFullTranscript = useMemo(
    () =>
      buildCorrectedTranscript(result?.transcript?.text || "", grammarData),
    [result?.transcript?.text, grammarData]
  );

  if (!result || !result.analysis) return null;

  const { transcript, analysis } = result;
  const {
    pace,
    fillers,
    pauses,
    volume_consistency: volume,
    pitch_expressiveness: pitch,
    clarity,
  } = analysis;
  const paceBadge = getPaceBadge(pace.status);
  const pitchBadge = getExpressivenessBadge(pitch?.status);
  const breakdown = clarity.breakdown || {};

  const chartData = [
    {
      name: "Pace",
      percent: Math.round(((breakdown.pace_points ?? 0) / 30) * 100),
      earned: breakdown.pace_points ?? 0,
      max: 30,
      color: "#4f46e5",
    },
    {
      name: "Low Fillers",
      percent: Math.round(((breakdown.filler_points ?? 0) / 30) * 100),
      earned: breakdown.filler_points ?? 0,
      max: 30,
      color: "#0d9488",
    },
    {
      name: "Pauses",
      percent: Math.round(((breakdown.pause_points ?? 0) / 20) * 100),
      earned: breakdown.pause_points ?? 0,
      max: 20,
      color: "#0ea5e9",
    },
    ...(breakdown.volume_points !== null && breakdown.volume_points !== undefined
      ? [
          {
            name: "Volume",
            percent: Math.round((breakdown.volume_points / 20) * 100),
            earned: breakdown.volume_points,
            max: 20,
            color: "#6366f1",
          },
        ]
      : []),
  ];

  const allWords = (transcript?.segments || []).flatMap((seg) => seg.words || []);
  const wordTokens = mapMistakesToWordTokens(
    transcript?.text || "",
    allWords,
    grammarMistakes
  );
  const rawSegments =
    allWords.length === 0
      ? splitRawTranscriptByMistakes(transcript?.text || "", grammarMistakes)
      : [];
  const tips = generateImprovementTips(analysis);
  const grammarBadge = grammarData
    ? getGrammarBadge(grammarData.score, grammarMistakes.length)
    : null;

  const axisColor = isDark ? "#94a3b8" : "#475569";
  const gridColor = isDark ? "#1e293b" : "#e2e8f0";

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      {/* Report Header & PDF Download */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl dark:text-white">
            Speech Analysis Report
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Instant breakdown of clarity, pace, fillers, and delivery steadiness.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            exportReportPdf({ result, tips, practiceFeedback, grammarData })
          }
        >
          <Download className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
          <span>Download PDF</span>
        </Button>
      </div>

      {/* Top Bento KPI Row: Clarity Gauge + Pace + Grammar Score + Fillers */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
        <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5 xl:col-span-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Gauge className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
            Clarity Score
          </div>
          <CircularScoreGauge
            score={clarity.score}
            badgeLabel={clarity.rating}
            badgeVariant={getClarityVariant(clarity.rating)}
            description="Pace, low fillers, pause control, and volume steadiness."
            gradId="clarityGaugeGradient"
            compact
          />
        </Card>

        <Card className="flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Activity className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Pace
            </span>
            <Badge variant={paceBadge.variant}>{paceBadge.label}</Badge>
          </div>
          <div className="mt-4">
            <p className="text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white">
              {pace.wpm}{" "}
              <span className="text-sm font-semibold text-slate-400">WPM</span>
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {pace.word_count} words in {pace.duration_seconds}s
            </p>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <BookOpenCheck className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
              Grammar Score
            </span>
            {grammarData?.cached && (
              <span className="text-[10px] font-medium lowercase text-slate-400">
                cached
              </span>
            )}
          </div>

          {grammarLoading ? (
            <div className="flex items-center gap-3 py-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-violet-600 dark:text-violet-400" />
              <span>Checking spoken grammar with LanguageTool &amp; AI...</span>
            </div>
          ) : grammarData ? (
            <CircularScoreGauge
              score={grammarData.score}
              badgeLabel={grammarBadge.label}
              badgeVariant={grammarBadge.variant}
              description={
                grammarMistakes.length === 0
                  ? "No spoken grammar mistakes found."
                  : `${grammarMistakes.length} grammar issue${
                      grammarMistakes.length === 1 ? "" : "s"
                    } underlined below.`
              }
              gradId="grammarGaugeGradient"
              gradientStops={[
                { offset: "0%", color: "#7c3aed" },
                { offset: "55%", color: "#8b5cf6" },
                { offset: "100%", color: "#06b6d4" },
              ]}
              auraClass="from-violet-500/15 to-cyan-400/20"
              compact
            />
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {grammarError ||
                  (backendConnected
                    ? "Run grammar check on this transcript."
                    : "Connect the backend to run grammar analysis.")}
              </p>
              {transcriptText && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fetchGrammarCheck(transcriptText)}
                  disabled={!backendConnected}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Check Grammar</span>
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card className="flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5 xl:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <MessageSquareWarning className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Fillers &amp; Pauses
            </span>
            <Badge variant="default">
              {fillers.definite_count} definite &middot; {fillers.possible_count}{" "}
              possible
            </Badge>
          </div>
          <div className="mt-4">
            <p className="text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white">
              {fillers.total_count}{" "}
              <span className="text-sm font-semibold text-slate-400">
                filler{fillers.total_count === 1 ? "" : "s"}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {pauses.count} pause{pauses.count === 1 ? "" : "s"} &gt; 1s
              {volume.available && volume.consistency_score !== null
                ? ` · Volume ${volume.consistency_score}%`
                : ""}
            </p>
          </div>
        </Card>
      </section>

      {/* Expressiveness (Pitch Variation & Monotone Detection) */}
      {pitch?.available && pitch.expressiveness_score !== null && (
        <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <AudioWaveform className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
                  Vocal Expressiveness (Pitch)
                </span>
                <Badge variant={pitchBadge.variant}>{pitchBadge.label}</Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pitch.is_monotone
                  ? "Your pitch stayed fairly flat. Varying your tone helps keep listeners engaged."
                  : "Great vocal pitch variety detected across your sentences."}
                {pitch.mean_pitch_hz !== null
                  ? ` Mean pitch ${pitch.mean_pitch_hz} Hz · Range ${pitch.pitch_range_hz} Hz.`
                  : ""}
              </p>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-36 space-y-1">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      pitch.is_monotone
                        ? "bg-amber-500"
                        : "bg-gradient-to-r from-indigo-600 to-teal-400"
                    }`}
                    style={{ width: `${pitch.expressiveness_score}%` }}
                  />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                {pitch.expressiveness_score}
                <span className="text-xs font-semibold text-slate-400"> / 100</span>
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Recharts Breakdown + 3 Simple Tips Split */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 sm:p-6 lg:col-span-7">
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Score Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Percentage earned in each rubric pillar.
            </p>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                />
                <YAxis
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                />
                <Tooltip content={<ScoreTooltip />} />
                <Bar dataKey="percent" radius={[10, 10, 0, 0]} maxBarSize={52}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5 sm:p-6 lg:col-span-5">
          <div className="mb-3 flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              3 Simple Tips to Improve
            </h3>
          </div>
          <ol className="space-y-3">
            {tips.map((tip, index) => (
              <li
                key={index}
                className="flex items-start gap-3 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700 sm:text-sm dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200"
              >
                <span className="bg-brand-gradient flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white">
                  {index + 1}
                </span>
                <p>{tip}</p>
              </li>
            ))}
          </ol>
        </Card>
      </section>

      {/* Expressiveness (Pitch Variation & Monotone Detection) */}
      {pitch?.available && pitch.expressiveness_score !== null && (
        <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <AudioWaveform className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
                  Vocal Expressiveness (Pitch)
                </span>
                <Badge variant={pitchBadge.variant}>{pitchBadge.label}</Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pitch.is_monotone
                  ? "Your pitch stayed fairly flat. Varying your tone helps keep listeners engaged."
                  : "Great vocal pitch variety detected across your sentences."}
                {pitch.mean_pitch_hz !== null
                  ? ` Mean pitch ${pitch.mean_pitch_hz} Hz · Range ${pitch.pitch_range_hz} Hz.`
                  : ""}
              </p>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-36 space-y-1">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      pitch.is_monotone
                        ? "bg-amber-500"
                        : "bg-gradient-to-r from-indigo-600 to-teal-400"
                    }`}
                    style={{ width: `${pitch.expressiveness_score}%` }}
                  />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                {pitch.expressiveness_score}
                <span className="text-xs font-semibold text-slate-400"> / 100</span>
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Transcript with Highlighted Fillers & Clickable Word Timestamps */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600 dark:text-teal-400" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Transcript
            </h3>
            {transcript?.language && (
              <Badge variant="default" className="uppercase">
                {transcript.language}
              </Badge>
            )}
            {hasSessionAudio ? (
              <Badge variant="brand">
                <Play className="h-3 w-3 fill-current" />
                Click any word to play from timestamp
              </Badge>
            ) : (
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Record or upload audio/video in this session to jump by word
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs border border-rose-300 bg-rose-100 dark:border-rose-700 dark:bg-rose-950" />
              <span className="text-slate-600 dark:text-slate-400">Filler</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs border border-amber-300 bg-amber-100 dark:border-amber-700 dark:bg-amber-950" />
              <span className="text-slate-600 dark:text-slate-400">
                Possible filler (like, actually)
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block border-b-2 border-violet-500 bg-violet-100 px-1 text-[10px] font-bold text-violet-900 underline decoration-violet-500 decoration-wavy dark:bg-violet-950 dark:text-violet-200">
                abc
              </span>
              <span className="text-slate-600 dark:text-slate-400">
                Grammar mistake (click to fix)
              </span>
            </span>

            {grammarMistakes.length > 0 && (
              <Button
                variant={showCorrectedTranscript ? "primary" : "outline"}
                size="sm"
                onClick={() => setShowCorrectedTranscript((prev) => !prev)}
                className="ml-auto"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>
                  {showCorrectedTranscript
                    ? "Hide Corrected Transcript"
                    : "Apply all corrections"}
                </span>
              </Button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-4 text-sm leading-7 text-slate-800 sm:text-base sm:leading-8 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200">
          {wordTokens.length > 0 ? (
            wordTokens.map((token, idx) => {
              const { wordObj, text, mistakeIndex, mistake } = token;
              const matchedFiller = findMatchingFiller(
                wordObj,
                fillers.items || []
              );
              const wStart = Number(wordObj.start ?? 0);
              const wEnd = Number(wordObj.end ?? wStart);
              const isPlayingHere =
                hasSessionAudio &&
                activeAudioTime !== null &&
                activeAudioTime > 0 &&
                activeAudioTime >= wStart &&
                activeAudioTime <= wEnd + 0.08;
              const isSelectedMistake =
                mistakeIndex >= 0 && selectedMistakeIdx === mistakeIndex;

              const fillerStyle = matchedFiller
                ? matchedFiller.possible_filler
                  ? "bg-amber-100 text-amber-900 border-b-2 border-amber-400 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-500"
                  : "bg-rose-100 text-rose-800 border-b-2 border-rose-400 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-500"
                : "";

              const grammarStyle = mistake
                ? "bg-violet-100/80 text-violet-950 underline decoration-wavy decoration-2 decoration-violet-500 underline-offset-4 dark:bg-violet-950/65 dark:text-violet-100 dark:decoration-violet-400"
                : "";

              const baseWordStyle = mistake
                ? grammarStyle
                : fillerStyle;

              const activeHighlight = isSelectedMistake
                ? "ring-2 ring-violet-500"
                : isPlayingHere
                ? "ring-2 ring-indigo-500 bg-indigo-100/90 text-indigo-950 dark:ring-teal-400 dark:bg-teal-950/80 dark:text-teal-100"
                : "";

              if (mistake || (hasSessionAudio && onWordClick)) {
                return (
                  <span key={`${idx}-${wStart}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (mistake) {
                          setSelectedMistakeIdx((prev) =>
                            prev === mistakeIndex ? null : mistakeIndex
                          );
                        }
                        if (hasSessionAudio && onWordClick) {
                          onWordClick(wStart);
                        }
                      }}
                      title={
                        mistake
                          ? `Grammar (${mistake.category}): ${mistake.reason}`
                          : `Play from ${wStart.toFixed(2)}s`
                      }
                      className={`inline cursor-pointer rounded-sm px-1 py-0.5 font-normal transition hover:bg-indigo-100/80 hover:text-indigo-900 dark:hover:bg-teal-950/60 dark:hover:text-teal-200 ${
                        matchedFiller || mistake ? "font-medium" : ""
                      } ${baseWordStyle} ${activeHighlight}`}
                    >
                      {text}
                    </button>{" "}
                  </span>
                );
              }

              return <span key={`${idx}-${wStart}`}>{text} </span>;
            })
          ) : rawSegments.length > 0 ? (
            <p>
              {rawSegments.map((seg, idx) =>
                seg.mistake ? (
                  <button
                    key={`${idx}-${seg.mistakeIndex}`}
                    type="button"
                    onClick={() =>
                      setSelectedMistakeIdx((prev) =>
                        prev === seg.mistakeIndex ? null : seg.mistakeIndex
                      )
                    }
                    className={`inline cursor-pointer rounded-sm px-1 py-0.5 font-medium underline decoration-violet-500 decoration-wavy decoration-2 underline-offset-4 bg-violet-100/80 text-violet-950 dark:bg-violet-950/65 dark:text-violet-100 dark:decoration-violet-400 ${
                      selectedMistakeIdx === seg.mistakeIndex
                        ? "ring-2 ring-violet-500"
                        : ""
                    }`}
                  >
                    {seg.text}
                  </button>
                ) : (
                  <span key={idx}>{seg.text}</span>
                )
              )}
            </p>
          ) : (
            <p>{transcript?.text || "No transcript text available."}</p>
          )}
        </div>

        {/* Selected Grammar Mistake Card */}
        <AnimatePresence>
          {selectedMistake && selectedMistakeFeedback && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-4 rounded-2xl border border-violet-200 bg-violet-50/75 p-4 dark:border-violet-800/70 dark:bg-violet-950/35"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="indigo" className="uppercase">
                    {selectedMistakeFeedback.category}
                  </Badge>
                  <span className="text-xs font-semibold text-violet-900 dark:text-violet-200">
                    Grammar Fix Suggestion
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMistakeIdx(null)}
                  aria-label="Close grammar card"
                  className="rounded-lg p-1 text-slate-400 transition hover:bg-violet-200/60 hover:text-slate-700 dark:hover:bg-violet-900/50 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-rose-200/80 bg-white/90 p-3 dark:border-rose-900/50 dark:bg-slate-900/80">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                    What you said
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">
                    {selectedMistakeFeedback.originalSentence}
                  </p>
                  {selectedMistakeFeedback.whatYouSaid && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-300">
                      Flagged phrase: &ldquo;{selectedMistakeFeedback.whatYouSaid}&rdquo;
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-teal-200/80 bg-white/90 p-3 dark:border-teal-900/50 dark:bg-slate-900/80">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                    Corrected version
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-white">
                    {selectedMistakeFeedback.correctedSentence}
                  </p>
                  {selectedMistakeFeedback.suggestedCorrection && (
                    <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">
                      Quick fix: &ldquo;{selectedMistakeFeedback.suggestedCorrection}&rdquo;
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Reason:{" "}
                  </span>
                  {selectedMistakeFeedback.reason}
                </p>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    speakText(
                      selectedMistakeFeedback.correctedSentence,
                      `mistake-${selectedMistakeIdx}`
                    )
                  }
                  className="shrink-0"
                >
                  {speakingId === `mistake-${selectedMistakeIdx}` ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current text-rose-600" />
                      <span>Stop Audio</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                      <span>Hear Corrected Sentence</span>
                    </>
                  )}
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quick Clickable Mistake Pills */}
        {grammarMistakes.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Grammar fixes:
            </span>
            {grammarMistakes.map((item, idx) => (
              <button
                key={`${item.original}-${item.position?.offset}-${idx}`}
                type="button"
                onClick={() =>
                  setSelectedMistakeIdx((prev) => (prev === idx ? null : idx))
                }
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  selectedMistakeIdx === idx
                    ? "border-violet-500 bg-violet-600 text-white"
                    : "border-violet-200 bg-violet-50 text-violet-800 hover:border-violet-400 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200"
                }`}
              >
                &ldquo;{item.original}&rdquo;
                {item.suggested_correction
                  ? ` → "${item.suggested_correction}"`
                  : ""}
              </button>
            ))}
          </div>
        )}

        {/* Full Corrected Transcript Drawer ("Apply all corrections") */}
        <AnimatePresence>
          {showCorrectedTranscript && grammarMistakes.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-4 rounded-2xl border border-teal-200/90 bg-gradient-to-br from-teal-50/80 to-indigo-50/50 p-4 dark:border-teal-800/70 dark:from-teal-950/40 dark:to-indigo-950/30"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Clean Corrected Transcript
                  </h4>
                  <Badge variant="teal">Your exact meaning kept</Badge>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    speakText(correctedFullTranscript, "full-corrected")
                  }
                >
                  {speakingId === "full-corrected" ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current text-rose-600" />
                      <span>Stop Audio</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Hear Corrected Transcript</span>
                    </>
                  )}
                </Button>
              </div>

              <p className="rounded-xl border border-teal-200/70 bg-white/85 p-3.5 text-sm leading-7 text-slate-800 dark:border-teal-900/50 dark:bg-slate-900/80 dark:text-slate-100">
                {correctedFullTranscript}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {fillers.items && fillers.items.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {fillers.items.map((item, idx) =>
              hasSessionAudio && onWordClick ? (
                <button
                  key={`${item.word}-${item.timestamp}-${idx}`}
                  type="button"
                  onClick={() => onWordClick(Number(item.start ?? item.timestamp ?? 0))}
                  title={`Jump to ${item.timestamp}s`}
                  className="transition hover:scale-[1.03]"
                >
                  <Badge variant={item.possible_filler ? "warning" : "danger"}>
                    <Play className="h-2.5 w-2.5 fill-current" />
                    <span>
                      &ldquo;{item.word}&rdquo;
                      {item.possible_filler ? " (possible)" : ""}
                    </span>
                    <span className="opacity-75">@ {item.timestamp}s</span>
                  </Badge>
                </button>
              ) : (
                <Badge
                  key={`${item.word}-${item.timestamp}-${idx}`}
                  variant={item.possible_filler ? "warning" : "danger"}
                >
                  <span>
                    &ldquo;{item.word}&rdquo;
                    {item.possible_filler ? " (possible)" : ""}
                  </span>
                  <span className="opacity-75">@ {item.timestamp}s</span>
                </Badge>
              )
            )}
          </div>
        )}
      </Card>
    </motion.div>
  );
}
