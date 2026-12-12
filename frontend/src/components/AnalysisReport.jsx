import { animate, motion } from "framer-motion";
import { jsPDF } from "jspdf";
import {
  Activity,
  AudioWaveform,
  Download,
  FileText,
  Gauge,
  Lightbulb,
  MessageSquareWarning,
  Play,
} from "lucide-react";
import { useEffect, useState } from "react";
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

function CircularClarityGauge({ score, rating }) {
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
  const gradId = "clarityGaugeGradient";

  return (
    <div className="flex items-center gap-5">
      <div className="relative h-32 w-32 shrink-0">
        {/* Soft glowing aura behind gauge */}
        <div
          aria-hidden="true"
          className="absolute inset-3 rounded-full bg-gradient-to-tr from-indigo-500/15 to-teal-400/20 blur-md"
        />

        <svg className="relative h-full w-full -rotate-90" viewBox="0 0 132 132">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#4f46e5" />
              <stop offset="55%" stopColor="#2563eb" />
              <stop offset="100%" stopColor="#14b8a6" />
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
          <span className="text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white">
            {Number.isInteger(clamped)
              ? Math.round(displayScore)
              : displayScore.toFixed(1)}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            / 100
          </span>
        </div>
      </div>

      <div className="min-w-0 space-y-2">
        <Badge variant={getClarityVariant(rating)} className="px-3 py-0.5">
          {rating}
        </Badge>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Weighted score combining pace, low fillers, pause control, and volume
          steadiness.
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

function exportReportPdf({ result, tips, practiceFeedback }) {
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
  isDark = false,
  hasSessionAudio = false,
  activeAudioTime = null,
  onWordClick = null,
}) {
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
  const tips = generateImprovementTips(analysis);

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
          onClick={() => exportReportPdf({ result, tips, practiceFeedback })}
        >
          <Download className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
          <span>Download PDF</span>
        </Button>
      </div>

      {/* Top Bento KPI Row: Clarity Gauge + Pace + Fillers */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="p-5 transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Gauge className="h-3.5 w-3.5 text-indigo-600 dark:text-teal-400" />
            Clarity Score
          </div>
          <CircularClarityGauge score={clarity.score} rating={clarity.rating} />
        </Card>

        <Card className="flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-3">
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

        <Card className="flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-4">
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
                Record or upload audio in this session to jump by word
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
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-4 text-sm leading-7 text-slate-800 sm:text-base sm:leading-8 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200">
          {allWords.length > 0 ? (
            allWords.map((wordObj, idx) => {
              const matchedFiller = findMatchingFiller(
                wordObj,
                fillers.items || []
              );
              const text = (wordObj.word || "").trim();
              const wStart = Number(wordObj.start ?? 0);
              const wEnd = Number(wordObj.end ?? wStart);
              const isPlayingHere =
                hasSessionAudio &&
                activeAudioTime !== null &&
                activeAudioTime > 0 &&
                activeAudioTime >= wStart &&
                activeAudioTime <= wEnd + 0.08;

              const baseWordStyle = matchedFiller
                ? matchedFiller.possible_filler
                  ? "bg-amber-100 text-amber-900 border-b-2 border-amber-400 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-500"
                  : "bg-rose-100 text-rose-800 border-b-2 border-rose-400 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-500"
                : "";

              const activeHighlight = isPlayingHere
                ? "ring-2 ring-indigo-500 bg-indigo-100/90 text-indigo-950 dark:ring-teal-400 dark:bg-teal-950/80 dark:text-teal-100"
                : "";

              if (hasSessionAudio && onWordClick) {
                return (
                  <span key={`${idx}-${wStart}`}>
                    <button
                      type="button"
                      onClick={() => onWordClick(wStart)}
                      title={`Play from ${wStart.toFixed(2)}s`}
                      className={`inline rounded-sm px-1 py-0.5 font-normal transition hover:bg-indigo-100/80 hover:text-indigo-900 dark:hover:bg-teal-950/60 dark:hover:text-teal-200 ${
                        matchedFiller ? "font-medium" : ""
                      } ${baseWordStyle} ${activeHighlight}`}
                    >
                      {text}
                    </button>{" "}
                  </span>
                );
              }

              if (!matchedFiller) {
                return <span key={`${idx}-${wStart}`}>{text} </span>;
              }

              return (
                <span key={`${idx}-${wStart}`}>
                  <mark
                    title={
                      matchedFiller.possible_filler
                        ? `Possible filler at ${matchedFiller.timestamp}s`
                        : `Filler at ${matchedFiller.timestamp}s`
                    }
                    className={`rounded-sm px-1 py-0.5 font-medium ${baseWordStyle}`}
                  >
                    {text}
                  </mark>{" "}
                </span>
              );
            })
          ) : (
            <p>{transcript?.text || "No transcript text available."}</p>
          )}
        </div>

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
