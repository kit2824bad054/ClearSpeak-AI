import test from "node:test";
import assert from "node:assert/strict";
import {
  createLiveSpeechEngine,
  getSpeechEngineSupport,
  UNSUPPORTED_BROWSER_MESSAGE,
} from "../src/engine/liveSpeechEngine.js";

function makeFakeSpeechRecognitionClass() {
  const instances = [];
  class FakeSpeechRecognition {
    constructor() {
      this.continuous = false;
      this.interimResults = false;
      this.lang = "";
      this.started = false;
      this.stopped = false;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      instances.push(this);
    }
    start() {
      this.started = true;
    }
    stop() {
      this.stopped = true;
    }
  }
  return { FakeSpeechRecognition, instances };
}

test("returns fallback message when SpeechRecognition is unsupported", async () => {
  const support = getSpeechEngineSupport({});
  assert.equal(support.supported, false);
  assert.equal(support.message, UNSUPPORTED_BROWSER_MESSAGE);

  const engine = createLiveSpeechEngine({});
  const stateEvents = [];
  const errorEvents = [];
  engine.on("state", (e) => stateEvents.push(e));
  engine.on("error", (e) => errorEvents.push(e));

  const started = await engine.start();
  assert.equal(started, false);
  assert.equal(engine.getStatus(), "unsupported");
  assert.equal(stateEvents.at(-1).error, UNSUPPORTED_BROWSER_MESSAGE);
  assert.equal(errorEvents.at(-1).code, "unsupported_browser");
});

test("configures SpeechRecognition with continuous and interimResults and emits incremental words", async () => {
  const { FakeSpeechRecognition, instances } = makeFakeSpeechRecognitionClass();
  let t = 1000;
  const engine = createLiveSpeechEngine({
    SpeechRecognitionClass: FakeSpeechRecognition,
    interimSettleMs: 0,
    now: () => (t += 100),
  });

  const words = [];
  engine.on("word", (w) => words.push(w));

  const ok = await engine.start();
  assert.equal(ok, true);
  assert.equal(instances.length, 1);
  assert.equal(instances[0].continuous, true);
  assert.equal(instances[0].interimResults, true);

  // Growing interim result followed by final result should not duplicate "Hello"
  engine._handleRecognitionResult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: "Hello" } }],
  });
  engine._handleRecognitionResult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: "Hello clear" } }],
  });
  engine._handleRecognitionResult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: "Hello clear world" } }],
  });

  assert.deepEqual(
    words.map((w) => w.cleanWord),
    ["hello", "clear", "world"]
  );
  assert.equal(words[0].isFinal, false);
  assert.equal(words[2].isFinal, true);

  engine.stop();
  assert.equal(instances[0].stopped, true);
});

test("emits repeated, configurable filler, and banned word events", () => {
  let t = 5000;
  const engine = createLiveSpeechEngine({
    fillerWords: ["um", "you know"],
    bannedWords: ["spoiler", "very good"],
    interimSettleMs: 0,
    now: () => (t += 150),
  });

  const repeated = [];
  const fillers = [];
  const banned = [];

  engine.on("repeated", (e) => repeated.push(e));
  engine.on("filler", (e) => fillers.push(e));
  engine.on("banned", (e) => banned.push(e));

  engine._handleRecognitionResult({
    resultIndex: 0,
    results: [
      {
        isFinal: true,
        0: { transcript: "I I um think you know spoiler is very good" },
      },
    ],
  });

  assert.equal(repeated.length, 1);
  assert.equal(repeated[0].cleanWord, "i");
  assert.equal(repeated[0].count, 2);

  assert.deepEqual(
    fillers.map((f) => f.cleanPhrase),
    ["um", "you know"]
  );
  assert.deepEqual(
    banned.map((b) => b.cleanPhrase),
    ["spoiler", "very good"]
  );

  // Dynamically update filler words list at runtime
  engine.updateConfig({ fillerWords: ["essentially"] });
  engine._handleRecognitionResult({
    resultIndex: 1,
    results: [
      { isFinal: true, 0: { transcript: "I I um think you know spoiler is very good" } },
      { isFinal: true, 0: { transcript: "um essentially done" } },
    ],
  });
  assert.deepEqual(
    fillers.map((f) => f.cleanPhrase),
    ["um", "you know", "essentially"]
  );
});

test("emits silence events only when low volume exceeds 2 seconds and resets on voice", () => {
  const engine = createLiveSpeechEngine({
    silenceThresholdMs: 2000,
    silenceVolumeThreshold: 0.015,
  });

  const silences = [];
  engine.on("silence", (s) => silences.push(s));

  // Initial voice activity at t=1000ms
  engine._processVolumeSample(0.08, 1000);
  // Silent for 1800ms -> should NOT trigger >2s silence yet
  engine._processVolumeSample(0.002, 2800);
  assert.equal(silences.length, 0);

  // Silent reaches 2100ms (> 2000ms) -> triggers once
  engine._processVolumeSample(0.003, 3100);
  assert.equal(silences.length, 1);
  assert.equal(silences[0].durationMs, 2100);

  // Still silent at 4000ms -> should not spam duplicate event for same episode
  engine._processVolumeSample(0.002, 4000);
  assert.equal(silences.length, 1);

  // Voice resumes at 4500ms, then goes quiet again for 2200ms -> triggers 2nd silence event
  engine._processVolumeSample(0.1, 4500);
  engine._processVolumeSample(0.001, 6700);
  assert.equal(silences.length, 2);
  assert.equal(silences[1].durationMs, 2200);
});
