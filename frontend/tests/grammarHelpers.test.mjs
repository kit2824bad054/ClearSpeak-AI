import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCorrectedTranscript,
  evaluateSpokenSentenceMatch,
  findMistakeFeedback,
  mapMistakesToWordTokens,
  splitRawTranscriptByMistakes,
} from "../src/utils/grammarHelpers.js";

test("maps mistake character offsets onto Whisper word tokens accurately", () => {
  const rawText = "Hello everyone. She go to school.";
  const wordItems = [
    { word: " Hello", start: 0.0, end: 0.4 },
    { word: " everyone.", start: 0.5, end: 1.0 },
    { word: " She", start: 1.1, end: 1.3 },
    { word: " go", start: 1.4, end: 1.7 },
    { word: " to", start: 1.8, end: 2.0 },
    { word: " school.", start: 2.1, end: 2.6 },
  ];
  const mistakes = [
    {
      original: "go",
      position: { offset: 20, length: 2, end: 22 },
      suggested_correction: "goes",
      category: "agreement",
      reason: "Use 'goes' with 'She'.",
      sentence: "She go to school.",
    },
  ];

  const mapped = mapMistakesToWordTokens(rawText, wordItems, mistakes);
  assert.equal(mapped[2].text, "She");
  assert.equal(mapped[2].mistakeIndex, -1);
  assert.equal(mapped[3].text, "go");
  assert.equal(mapped[3].mistakeIndex, 0);
  assert.equal(mapped[3].mistake?.category, "agreement");
});

test("builds full corrected transcript without changing unflagged sentences", () => {
  const rawText = "Today was nice. She go to school. Yesterday I walk home.";
  const grammarResult = {
    mistakes: [
      {
        original: "go",
        position: { offset: 20, length: 2, end: 22 },
        suggested_correction: "goes",
        category: "agreement",
        reason: "Use 'goes' with 'She'.",
        sentence: "She go to school.",
      },
      {
        original: "walk",
        position: { offset: 46, length: 4, end: 50 },
        suggested_correction: "walked",
        category: "tense",
        reason: "Use past tense with 'Yesterday'.",
        sentence: "Yesterday I walk home.",
      },
    ],
    flagged_sentences: [
      {
        flagged_sentence: "She go to school.",
        simple_explanation: "Use 'goes' for singular third-person 'She'.",
        corrected_sentence: "She goes to school.",
      },
    ],
  };

  const corrected = buildCorrectedTranscript(rawText, grammarResult);
  assert.equal(
    corrected,
    "Today was nice. She goes to school. Yesterday I walked home."
  );

  const feedback = findMistakeFeedback(grammarResult.mistakes[0], grammarResult);
  assert.equal(feedback?.correctedSentence, "She goes to school.");
  assert.equal(
    feedback?.reason,
    "Use 'goes' for singular third-person 'She'."
  );

  const rawSegments = splitRawTranscriptByMistakes(rawText, grammarResult.mistakes);
  assert.equal(
    rawSegments.filter((s) => s.mistake !== null).map((s) => s.text).join(","),
    "go,walk"
  );
});

test("evaluates spoken corrected sentence accuracy cleanly", () => {
  const exact = evaluateSpokenSentenceMatch(
    "She goes to college every morning.",
    "she goes to college every morning"
  );
  assert.equal(exact.passed, true);
  assert.equal(exact.accuracy, 100);
  assert.deepEqual(exact.missedWords, []);

  const weak = evaluateSpokenSentenceMatch(
    "She goes to college every morning.",
    "she goes"
  );
  assert.equal(weak.passed, false);
  assert.equal(weak.accuracy < 70, true);
  assert.equal(weak.missedWords.includes("college"), true);
});
