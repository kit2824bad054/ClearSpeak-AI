import { jsPDF } from "jspdf";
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

function getPaceBadge(status) {
  switch (status) {
    case "optimal":
      return {
        label: "On Target (130-160)",
        classes: "bg-emerald-100 text-emerald-800",
      };
    case "too_slow":
      return {
        label: "Too Slow (< 130)",
        classes: "bg-amber-100 text-amber-800",
      };
    case "too_fast":
      return {
        label: "Too Fast (> 160)",
        classes: "bg-rose-100 text-rose-800",
      };
    default:
      return {
        label: "No Speech",
        classes: "bg-slate-100 text-slate-700",
      };
  }
}

function getClarityBadge(rating) {
  switch (rating) {
    case "Excellent":
      return "bg-emerald-100 text-emerald-800";
    case "Good":
      return "bg-indigo-100 text-indigo-800";
    case "Fair":
      return "bg-amber-100 text-amber-800";
    default:
      return "bg-rose-100 text-rose-800";
  }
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

  // 1. Pace tip
  if (pace.status === "too_slow") {
    tips.push(
      `Speed up slightly: your pace was ${pace.wpm} WPM. Aim for 130-160 WPM by connecting ideas without trailing off between phrases.`
    );
  } else if (pace.status === "too_fast") {
    tips.push(
      `Slow down a little: your pace was ${pace.wpm} WPM. Aim for 130-160 WPM and take a short breath at the end of each sentence.`
    );
  }

  // 2. Filler tip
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

  // 3. Pauses tip
  if (pauses.count > 0) {
    tips.push(
      `You had ${pauses.count} pause${pauses.count > 1 ? "s" : ""} longer than 1 second. Try outlining 3 quick bullet points before speaking so transitions stay smooth.`
    );
  }

  // 4. Volume consistency tip
  if (volume.available && volume.consistency_score !== null && volume.consistency_score < 75) {
    tips.push(
      `Keep a steady distance from your microphone and project evenly — your volume consistency was ${volume.consistency_score}%.`
    );
  }

  // Fill remaining slots up to 3 simple, encouraging tips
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
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-slate-900">{item.name}</p>
      <p className="text-slate-600">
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

  // Title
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

  // Summary Metrics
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

  // Improvement Tips
  addHeading("3 Simple Tips to Improve");
  tips.forEach((tip, idx) => {
    addParagraph(`${idx + 1}. ${tip}`);
  });

  // Practice Mode Feedback (if active)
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

  // Transcript
  addHeading("Transcript");
  addParagraph(transcript?.text || "No transcript available.");

  const dateSlug = new Date().toISOString().slice(0, 10);
  doc.save(`ClearSpeak-Report-${dateSlug}.pdf`);
}

export default function AnalysisReport({ result, practiceFeedback = null }) {
  if (!result || !result.analysis) return null;

  const { transcript, analysis } = result;
  const { pace, fillers, pauses, volume_consistency: volume, clarity } = analysis;
  const paceBadge = getPaceBadge(pace.status);
  const clarityBadgeClass = getClarityBadge(clarity.rating);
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
      color: "#059669",
    },
    {
      name: "Pauses",
      percent: Math.round(((breakdown.pause_points ?? 0) / 20) * 100),
      earned: breakdown.pause_points ?? 0,
      max: 20,
      color: "#0284c7",
    },
    ...(breakdown.volume_points !== null && breakdown.volume_points !== undefined
      ? [
          {
            name: "Volume",
            percent: Math.round((breakdown.volume_points / 20) * 100),
            earned: breakdown.volume_points,
            max: 20,
            color: "#7c3aed",
          },
        ]
      : []),
  ];

  const allWords = (transcript?.segments || []).flatMap((seg) => seg.words || []);
  const tips = generateImprovementTips(analysis);

  return (
    <div className="space-y-6">
      {/* Report Header & PDF Download */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900">
          Speech Analysis Report
        </h2>
        <button
          type="button"
          onClick={() => exportReportPdf({ result, tips, practiceFeedback })}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
        >
          Download PDF
        </button>
      </div>

      {/* Top KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {/* Pace Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Speaking Pace
            </p>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${paceBadge.classes}`}
            >
              {paceBadge.label}
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {pace.wpm}{" "}
            <span className="text-base font-medium text-slate-500">WPM</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {pace.word_count} words in {pace.duration_seconds}s
          </p>
        </div>

        {/* Filler Count Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Filler Words
            </p>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {fillers.definite_count} definite &middot; {fillers.possible_count}{" "}
              possible
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {fillers.total_count}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tracked: um, uh, you know, basically, like*, actually*
          </p>
        </div>

        {/* Clarity Score Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Clarity Score
            </p>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${clarityBadgeClass}`}
            >
              {clarity.rating}
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">
            {clarity.score}
            <span className="text-base font-medium text-slate-500"> / 100</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {pauses.count} pause{pauses.count === 1 ? "" : "s"} &gt; 1s
            {volume.available && volume.consistency_score !== null
              ? ` · Volume ${volume.consistency_score}%`
              : ""}
          </p>
        </div>
      </section>

      {/* Recharts Breakdown Chart */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Speech Performance Breakdown
            </h3>
            <p className="text-xs text-slate-500">
              Percentage score earned in each category of your Clarity Score.
            </p>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="name"
                tick={{ fill: "#475569", fontSize: 12 }}
                axisLine={{ stroke: "#cbd5e1" }}
              />
              <YAxis
                domain={[0, 100]}
                unit="%"
                tick={{ fill: "#475569", fontSize: 12 }}
                axisLine={{ stroke: "#cbd5e1" }}
              />
              <Tooltip content={<ScoreTooltip />} />
              <Bar dataKey="percent" radius={[8, 8, 0, 0]} maxBarSize={56}>
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Transcript with Highlighted Fillers */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-base font-semibold text-slate-900">
            Transcript
          </h3>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs border border-rose-300 bg-rose-100" />
              <span className="text-slate-600">Filler</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs border border-amber-300 bg-amber-100" />
              <span className="text-slate-600">
                Possible filler (like, actually)
              </span>
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 p-4 text-sm leading-7 text-slate-800 sm:text-base sm:leading-8">
          {allWords.length > 0 ? (
            allWords.map((wordObj, idx) => {
              const matchedFiller = findMatchingFiller(
                wordObj,
                fillers.items || []
              );
              const text = (wordObj.word || "").trim();

              if (!matchedFiller) {
                return <span key={`${idx}-${wordObj.start}`}>{text} </span>;
              }

              const badgeStyle = matchedFiller.possible_filler
                ? "bg-amber-100 text-amber-900 border-b-2 border-amber-400"
                : "bg-rose-100 text-rose-800 border-b-2 border-rose-400";

              return (
                <span key={`${idx}-${wordObj.start}`}>
                  <mark
                    title={
                      matchedFiller.possible_filler
                        ? `Possible filler at ${matchedFiller.timestamp}s`
                        : `Filler at ${matchedFiller.timestamp}s`
                    }
                    className={`rounded-sm px-1 py-0.5 font-medium ${badgeStyle}`}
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
            {fillers.items.map((item, idx) => (
              <span
                key={`${item.word}-${item.timestamp}-${idx}`}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  item.possible_filler
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <span>
                  &ldquo;{item.word}&rdquo;
                  {item.possible_filler ? " (possible)" : ""}
                </span>
                <span className="opacity-75">@ {item.timestamp}s</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 3 Simple Improvement Tips */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="mb-3 text-base font-semibold text-slate-900">
          3 Simple Tips to Improve
        </h3>
        <ol className="space-y-3">
          {tips.map((tip, index) => (
            <li
              key={index}
              className="flex items-start gap-3 rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                {index + 1}
              </span>
              <p className="leading-relaxed">{tip}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
