/**
 * Pure helpers to map backend grammar mistake character offsets onto Whisper
 * word tokens and build a clean corrected transcript without inventing speech.
 */

export function mapMistakesToWordTokens(rawText, wordItems, mistakes) {
  if (!Array.isArray(wordItems) || wordItems.length === 0) {
    return [];
  }

  const text = String(rawText || "");
  const lowerText = text.toLowerCase();
  const safeMistakes = Array.isArray(mistakes) ? mistakes : [];

  let cursor = 0;
  return wordItems.map((wordObj) => {
    const cleanWord = String(wordObj?.word || "").trim();
    let startChar = -1;
    let endChar = -1;

    if (cleanWord && text) {
      const exactIdx = text.indexOf(cleanWord, cursor);
      if (exactIdx !== -1) {
        startChar = exactIdx;
        endChar = exactIdx + cleanWord.length;
        cursor = endChar;
      } else {
        const lowerIdx = lowerText.indexOf(cleanWord.toLowerCase(), cursor);
        if (lowerIdx !== -1) {
          startChar = lowerIdx;
          endChar = lowerIdx + cleanWord.length;
          cursor = endChar;
        }
      }
    }

    let mistakeIndex = -1;
    if (startChar !== -1 && safeMistakes.length > 0) {
      mistakeIndex = safeMistakes.findIndex((m) => {
        const mStart = Number(m?.position?.offset ?? -1);
        const mEnd = Number(
          m?.position?.end ??
            mStart + Number(m?.position?.length ?? (m?.original?.length || 0))
        );
        return mStart >= 0 && startChar < mEnd && endChar > mStart;
      });
    }

    return {
      wordObj,
      text: cleanWord,
      startChar,
      endChar,
      mistakeIndex,
      mistake: mistakeIndex >= 0 ? safeMistakes[mistakeIndex] : null,
    };
  });
}

export function splitRawTranscriptByMistakes(rawText, mistakes) {
  const text = String(rawText || "");
  if (!text) return [];
  const sorted = (Array.isArray(mistakes) ? mistakes : [])
    .map((mistake, index) => {
      const start = Number(mistake?.position?.offset ?? -1);
      const end = Number(
        mistake?.position?.end ??
          start + Number(mistake?.position?.length ?? (mistake?.original?.length || 0))
      );
      return { mistake, index, start, end };
    })
    .filter((item) => item.start >= 0 && item.end > item.start && item.end <= text.length)
    .sort((a, b) => a.start - b.start);

  const segments = [];
  let cursor = 0;
  for (const item of sorted) {
    if (item.start < cursor) continue;
    if (item.start > cursor) {
      segments.push({
        text: text.slice(cursor, item.start),
        mistake: null,
        mistakeIndex: -1,
      });
    }
    segments.push({
      text: text.slice(item.start, item.end),
      mistake: item.mistake,
      mistakeIndex: item.index,
    });
    cursor = item.end;
  }
  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      mistake: null,
      mistakeIndex: -1,
    });
  }
  return segments;
}

export function findMistakeFeedback(mistake, grammarResult) {
  if (!mistake) return null;
  const flaggedList = Array.isArray(grammarResult?.flagged_sentences)
    ? grammarResult.flagged_sentences
    : [];

  const matchedSentenceFeedback = flaggedList.find((item) => {
    if (!item?.flagged_sentence) return false;
    if (mistake.sentence && item.flagged_sentence === mistake.sentence) {
      return true;
    }
    return (
      mistake.original &&
      item.flagged_sentence.includes(mistake.original) &&
      (!mistake.sentence ||
        item.flagged_sentence.includes(mistake.sentence) ||
        mistake.sentence.includes(item.flagged_sentence))
    );
  });

  const fallbackSentence = (() => {
    const baseSentence = mistake.sentence || mistake.original || "";
    const orig = mistake.original || "";
    const sugg = mistake.suggested_correction || "";
    if (orig && sugg && baseSentence.includes(orig)) {
      return baseSentence.replace(orig, sugg);
    }
    return baseSentence;
  })();

  return {
    whatYouSaid: mistake.original || "",
    originalSentence:
      matchedSentenceFeedback?.flagged_sentence || mistake.sentence || mistake.original || "",
    correctedSentence:
      matchedSentenceFeedback?.corrected_sentence || fallbackSentence,
    suggestedCorrection: mistake.suggested_correction || "",
    category: mistake.category || "word choice",
    reason:
      matchedSentenceFeedback?.simple_explanation ||
      mistake.reason ||
      "Possible spoken grammar improvement.",
  };
}

export function buildCorrectedTranscript(rawText, grammarResult) {
  const original = String(rawText || "");
  if (!original) return "";

  const flaggedList = Array.isArray(grammarResult?.flagged_sentences)
    ? grammarResult.flagged_sentences
    : [];
  const edits = [];
  let searchCursor = 0;

  for (const item of flaggedList) {
    const origSent = item?.flagged_sentence;
    const corrSent = item?.corrected_sentence;
    if (!origSent || !corrSent) continue;
    let idx = original.indexOf(origSent, searchCursor);
    if (idx === -1) {
      idx = original.indexOf(origSent);
    }
    if (idx !== -1) {
      edits.push({
        start: idx,
        end: idx + origSent.length,
        replacement: corrSent,
      });
      searchCursor = idx + origSent.length;
    }
  }

  // Apply any remaining offset-based fixes whose span is outside sentence-level edits
  const rawMistakes = Array.isArray(grammarResult?.mistakes)
    ? grammarResult.mistakes
    : [];
  for (const m of rawMistakes) {
    const start = Number(m?.position?.offset ?? -1);
    const end = Number(
      m?.position?.end ??
        start + Number(m?.position?.length ?? (m?.original?.length || 0))
    );
    const suggestion = String(m?.suggested_correction ?? "");
    if (
      start < 0 ||
      end <= start ||
      end > original.length ||
      !suggestion
    ) {
      continue;
    }
    const overlapsSentenceEdit = edits.some(
      (e) => start < e.end && end > e.start
    );
    if (!overlapsSentenceEdit) {
      edits.push({ start, end, replacement: suggestion });
    }
  }

  // Apply all edits right-to-left in original string coordinates so offsets stay valid
  edits.sort((a, b) => b.start - a.start);
  let updated = original;
  let prevStart = Infinity;
  for (const edit of edits) {
    if (edit.end > prevStart) continue;
    updated =
      updated.slice(0, edit.start) + edit.replacement + updated.slice(edit.end);
    prevStart = edit.start;
  }

  return updated.replace(/\s{2,}/g, " ").trim();
}

function normalizeSpokenWords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Evaluate how closely the user's spoken transcript (from Web Speech API)
 * matches the target corrected sentence. Returns { passed, accuracy, matchedWords, missedWords }.
 */
export function evaluateSpokenSentenceMatch(targetSentence, spokenText) {
  const targetWords = normalizeSpokenWords(targetSentence);
  const spokenWords = normalizeSpokenWords(spokenText);

  if (targetWords.length === 0) {
    return {
      passed: false,
      accuracy: 0,
      matchedWords: [],
      missedWords: [],
    };
  }
  if (spokenWords.length === 0) {
    return {
      passed: false,
      accuracy: 0,
      matchedWords: [],
      missedWords: targetWords,
    };
  }

  // Ordered subsequence scan first, plus bag fallback for slight speech-recognition quirks
  let spokenIdx = 0;
  const matchedWords = [];
  const missedWords = [];
  const remainingSpoken = [...spokenWords];

  for (const targetWord of targetWords) {
    let foundAt = -1;
    for (let i = spokenIdx; i < remainingSpoken.length; i += 1) {
      if (remainingSpoken[i] === targetWord) {
        foundAt = i;
        break;
      }
    }
    if (foundAt !== -1) {
      matchedWords.push(targetWord);
      remainingSpoken[foundAt] = null;
      spokenIdx = foundAt + 1;
    } else {
      const anyIdx = remainingSpoken.indexOf(targetWord);
      if (anyIdx !== -1) {
        matchedWords.push(targetWord);
        remainingSpoken[anyIdx] = null;
      } else {
        missedWords.push(targetWord);
      }
    }
  }

  const accuracy = Math.round((matchedWords.length / targetWords.length) * 100);
  return {
    passed: accuracy >= 70,
    accuracy,
    matchedWords,
    missedWords,
  };
}
