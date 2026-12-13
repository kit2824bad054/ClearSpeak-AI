/**
 * Reusable browser Live Speech Engine (UI-free).
 *
 * Combines:
 * - Web Speech API (SpeechRecognition, continuous + interimResults) for live words
 * - Web Audio API (AudioContext + AnalyserNode) for real-time volume & silence detection
 *
 * Emits events:
 * - "word": { word, cleanWord, isFinal, index, resultIndex, timestamp }
 * - "repeated": { word, cleanWord, count, isFinal, previousTimestamp, timestamp }
 * - "filler": { phrase, cleanPhrase, words, isFinal, timestamp }
 * - "banned": { phrase, cleanPhrase, words, isFinal, timestamp }
 * - "silence": { durationMs, durationSeconds, thresholdMs, volumeLevel, timestamp }
 * - "volume": { volumeLevel, rms, isSilent, silentDurationMs, timestamp }
 * - "transcript": { finalText, interimText, fullText }
 * - "state": { status, error }
 * - "error": { code, message }
 */

export const DEFAULT_FILLER_WORDS = [
  "um",
  "uh",
  "like",
  "you know",
  "basically",
  "actually",
];

export const UNSUPPORTED_BROWSER_MESSAGE =
  "Live speech recognition is not supported in this browser. Please open ClearSpeak AI in Google Chrome or Microsoft Edge (on localhost or HTTPS) to use live voice games.";

export function normalizeWord(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, "");
}

export function tokenizeWords(text) {
  const tokens = [];
  for (const part of String(text || "").split(/\s+/)) {
    const raw = part.trim();
    if (!raw) continue;
    const clean = normalizeWord(raw);
    if (!clean) continue;
    tokens.push({ raw, clean });
  }
  return tokens;
}

function buildPhraseTrieList(phrases = []) {
  return phrases
    .map((phrase) => {
      const words = tokenizeWords(phrase).map((t) => t.clean);
      return {
        raw: String(phrase || "").trim(),
        words,
        cleanPhrase: words.join(" "),
      };
    })
    .filter((entry) => entry.words.length > 0)
    .sort((a, b) => b.words.length - a.words.length);
}

export function getSpeechEngineSupport({
  SpeechRecognitionClass,
  AudioContextClass,
  mediaDevices,
} = {}) {
  const win = typeof window !== "undefined" ? window : undefined;
  const SR =
    SpeechRecognitionClass ||
    win?.SpeechRecognition ||
    win?.webkitSpeechRecognition ||
    null;
  const AC =
    AudioContextClass || win?.AudioContext || win?.webkitAudioContext || null;
  const MD =
    mediaDevices ||
    (typeof navigator !== "undefined" ? navigator.mediaDevices : null);

  const speechRecognitionSupported = typeof SR === "function";
  const webAudioSupported =
    typeof AC === "function" && typeof MD?.getUserMedia === "function";
  const supported = speechRecognitionSupported;

  return {
    supported,
    speechRecognitionSupported,
    webAudioSupported,
    SpeechRecognitionClass: SR,
    AudioContextClass: AC,
    mediaDevices: MD,
    message: supported ? "" : UNSUPPORTED_BROWSER_MESSAGE,
  };
}

export function createLiveSpeechEngine(initialOptions = {}) {
  const config = {
    lang: initialOptions.lang || "en-US",
    fillerWords: initialOptions.fillerWords ?? DEFAULT_FILLER_WORDS,
    bannedWords: initialOptions.bannedWords ?? [],
    silenceThresholdMs:
      typeof initialOptions.silenceThresholdMs === "number"
        ? initialOptions.silenceThresholdMs
        : 2000,
    silenceVolumeThreshold:
      typeof initialOptions.silenceVolumeThreshold === "number"
        ? initialOptions.silenceVolumeThreshold
        : 0.015,
    interimSettleMs:
      typeof initialOptions.interimSettleMs === "number"
        ? initialOptions.interimSettleMs
        : 250,
    volumePollMs:
      typeof initialOptions.volumePollMs === "number"
        ? initialOptions.volumePollMs
        : 100,
    now: initialOptions.now || (() => Date.now()),
  };

  let fillerEntries = buildPhraseTrieList(config.fillerWords);
  let bannedEntries = buildPhraseTrieList(config.bannedWords);

  const listeners = new Map();
  const emit = (eventName, payload) => {
    const set = listeners.get(eventName);
    if (!set || set.size === 0) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch {
        // Keep engine resilient if an external game subscriber throws
      }
    }
  };

  const on = (eventName, handler) => {
    if (typeof handler !== "function") return () => {};
    if (!listeners.has(eventName)) {
      listeners.set(eventName, new Set());
    }
    listeners.get(eventName).add(handler);
    return () => off(eventName, handler);
  };

  const off = (eventName, handler) => {
    const set = listeners.get(eventName);
    if (set) {
      set.delete(handler);
    }
  };

  let status = "idle";
  let shouldListen = false;
  let recognition = null;
  let mediaStream = null;
  let audioCtx = null;
  let analyser = null;
  let sourceNode = null;
  let volumeTimer = null;
  let interimFlushTimer = null;

  // Word recognition tracking across SpeechRecognition continuous results
  let finalizedResults = new Set();
  let committedTokensByResult = new Map(); // resultIndex -> [{ raw, clean }]
  let pendingInterimByResult = new Map(); // resultIndex -> { tokens, timestamp }
  let totalEmittedWords = 0;
  let wordHistory = []; // [{ raw, clean, timestamp }]
  let lastSoundAt = 0;
  let silenceEmittedForCurrentGap = false;
  let lastTranscript = { finalText: "", interimText: "", fullText: "" };

  const setStatus = (nextStatus, error = "") => {
    status = nextStatus;
    emit("state", { status: nextStatus, error });
  };

  const checkPhraseMatches = (historySlice, entries, isFinal, timestamp) => {
    if (!entries.length || !historySlice.length) return [];
    const matches = [];
    for (const entry of entries) {
      const len = entry.words.length;
      if (historySlice.length < len) continue;
      const tail = historySlice.slice(historySlice.length - len);
      const isMatch = entry.words.every((w, idx) => tail[idx].clean === w);
      if (isMatch) {
        matches.push({
          phrase: entry.raw || entry.cleanPhrase,
          cleanPhrase: entry.cleanPhrase,
          words: tail.map((t) => t.raw),
          isFinal,
          timestamp,
        });
      }
    }
    return matches;
  };

  const emitSingleWord = (token, { isFinal, resultIndex, timestamp }) => {
    const prevWord =
      wordHistory.length > 0 ? wordHistory[wordHistory.length - 1] : null;

    const index = totalEmittedWords;
    totalEmittedWords += 1;
    wordHistory.push({
      raw: token.raw,
      clean: token.clean,
      timestamp,
    });

    // Sound / speech clearly active when a word arrives
    lastSoundAt = timestamp;
    silenceEmittedForCurrentGap = false;

    emit("word", {
      word: token.raw,
      cleanWord: token.clean,
      isFinal,
      index,
      resultIndex,
      timestamp,
    });

    // Consecutive repeated word detection (e.g., "the the", "I I")
    if (prevWord && prevWord.clean === token.clean) {
      let streak = 2;
      for (let i = wordHistory.length - 3; i >= 0; i -= 1) {
        if (wordHistory[i].clean === token.clean) {
          streak += 1;
        } else {
          break;
        }
      }
      emit("repeated", {
        word: token.raw,
        cleanWord: token.clean,
        count: streak,
        isFinal,
        previousTimestamp: prevWord.timestamp,
        timestamp,
      });
    }

    // Filler words & multi-word fillers (e.g., "um", "like", "you know")
    const fillerMatches = checkPhraseMatches(
      wordHistory,
      fillerEntries,
      isFinal,
      timestamp
    );
    for (const match of fillerMatches) {
      emit("filler", match);
    }

    // Banned words / phrases
    const bannedMatches = checkPhraseMatches(
      wordHistory,
      bannedEntries,
      isFinal,
      timestamp
    );
    for (const match of bannedMatches) {
      emit("banned", match);
    }
  };

  const commitTokensForResult = (resultIndex, tokens, isFinal, timestamp) => {
    const previouslyCommitted = committedTokensByResult.get(resultIndex) || [];

    // Find longest matching prefix so interim updates do not re-emit stable words
    let sharedPrefix = 0;
    const maxShared = Math.min(previouslyCommitted.length, tokens.length);
    while (
      sharedPrefix < maxShared &&
      previouslyCommitted[sharedPrefix].clean === tokens[sharedPrefix].clean
    ) {
      sharedPrefix += 1;
    }

    // On interim updates, hold back only the very last token in case it's still
    // half-spoken unless interimSettleMs === 0 or this result is final.
    const commitLimit =
      isFinal || config.interimSettleMs <= 0
        ? tokens.length
        : Math.max(0, tokens.length - 1);

    if (commitLimit > sharedPrefix) {
      for (let idx = sharedPrefix; idx < commitLimit; idx += 1) {
        emitSingleWord(tokens[idx], { isFinal, resultIndex, timestamp });
      }
      committedTokensByResult.set(resultIndex, tokens.slice(0, commitLimit));
    } else if (isFinal && sharedPrefix < tokens.length) {
      for (let idx = sharedPrefix; idx < tokens.length; idx += 1) {
        emitSingleWord(tokens[idx], { isFinal: true, resultIndex, timestamp });
      }
      committedTokensByResult.set(resultIndex, tokens.slice());
    }

    if (!isFinal && commitLimit < tokens.length) {
      pendingInterimByResult.set(resultIndex, { tokens, timestamp });
      if (interimFlushTimer) clearTimeout(interimFlushTimer);
      interimFlushTimer = setTimeout(() => {
        for (const [pendingIdx, entry] of pendingInterimByResult.entries()) {
          if (finalizedResults.has(pendingIdx)) continue;
          const prev = committedTokensByResult.get(pendingIdx) || [];
          let prefix = 0;
          const maxLen = Math.min(prev.length, entry.tokens.length);
          while (
            prefix < maxLen &&
            prev[prefix].clean === entry.tokens[prefix].clean
          ) {
            prefix += 1;
          }
          for (let idx = prefix; idx < entry.tokens.length; idx += 1) {
            emitSingleWord(entry.tokens[idx], {
              isFinal: false,
              resultIndex: pendingIdx,
              timestamp: config.now(),
            });
          }
          committedTokensByResult.set(pendingIdx, entry.tokens.slice());
        }
        pendingInterimByResult.clear();
      }, config.interimSettleMs);
    } else if (isFinal) {
      pendingInterimByResult.delete(resultIndex);
      finalizedResults.add(resultIndex);
    }
  };

  /**
   * Process a Web Speech API `SpeechRecognitionEvent` (exposed for testing too).
   */
  const handleRecognitionResult = (event) => {
    if (!event || !event.results) return;
    const now = config.now();
    const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;

    const finalParts = [];
    const interimParts = [];

    for (let i = 0; i < event.results.length; i += 1) {
      const res = event.results[i];
      const text = String(res?.[0]?.transcript || "").trim();
      if (!text) continue;
      if (res.isFinal) {
        finalParts.push(text);
      } else {
        interimParts.push(text);
      }
    }

    for (let i = startIdx; i < event.results.length; i += 1) {
      if (finalizedResults.has(i)) continue;
      const res = event.results[i];
      const transcriptText = String(res?.[0]?.transcript || "");
      const tokens = tokenizeWords(transcriptText);
      commitTokensForResult(i, tokens, Boolean(res?.isFinal), now);
    }

    const finalText = finalParts.join(" ").trim();
    const interimText = interimParts.join(" ").trim();
    const fullText = [finalText, interimText].filter(Boolean).join(" ").trim();
    lastTranscript = { finalText, interimText, fullText };
    emit("transcript", lastTranscript);
  };

  /**
   * Evaluate one Web Audio RMS sample for volume level & >2s silence events.
   */
  const processVolumeSample = (rms, timestamp = config.now()) => {
    const volumeLevel = Math.min(100, Math.round(rms * 400));
    const isSilent = rms < config.silenceVolumeThreshold;

    if (!isSilent) {
      lastSoundAt = timestamp;
      silenceEmittedForCurrentGap = false;
      emit("volume", {
        volumeLevel,
        rms,
        isSilent: false,
        silentDurationMs: 0,
        timestamp,
      });
      return;
    }

    if (!lastSoundAt) {
      lastSoundAt = timestamp;
    }

    const silentDurationMs = Math.max(0, timestamp - lastSoundAt);
    emit("volume", {
      volumeLevel,
      rms,
      isSilent: true,
      silentDurationMs,
      timestamp,
    });

    if (
      silentDurationMs > config.silenceThresholdMs &&
      !silenceEmittedForCurrentGap
    ) {
      silenceEmittedForCurrentGap = true;
      emit("silence", {
        durationMs: silentDurationMs,
        durationSeconds: Number((silentDurationMs / 1000).toFixed(2)),
        thresholdMs: config.silenceThresholdMs,
        volumeLevel,
        timestamp,
      });
    }
  };

  const stopAudioMonitor = () => {
    if (volumeTimer) {
      clearInterval(volumeTimer);
      volumeTimer = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // Ignore already disconnected node
      }
      sourceNode = null;
    }
    analyser = null;
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
    audioCtx = null;
    if (mediaStream) {
      mediaStream.getTracks?.().forEach((track) => track.stop());
      mediaStream = null;
    }
  };

  const startAudioMonitor = async (support) => {
    if (!support.webAudioSupported) return;
    try {
      mediaStream = await support.mediaDevices.getUserMedia({ audio: true });
      const ctx = new support.AudioContextClass();
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      const node = ctx.createAnalyser();
      node.fftSize = 1024;
      node.smoothingTimeConstant = 0.75;

      const src = ctx.createMediaStreamSource(mediaStream);
      src.connect(node);

      audioCtx = ctx;
      analyser = node;
      sourceNode = src;
      lastSoundAt = config.now();
      silenceEmittedForCurrentGap = false;

      const buffer = new Uint8Array(node.fftSize);
      volumeTimer = setInterval(() => {
        if (!analyser) return;
        analyser.getByteTimeDomainData(buffer);
        let sumSquares = 0;
        for (let i = 0; i < buffer.length; i += 1) {
          const norm = (buffer[i] - 128) / 128;
          sumSquares += norm * norm;
        }
        const rms = Math.sqrt(sumSquares / buffer.length);
        processVolumeSample(rms, config.now());
      }, config.volumePollMs);
    } catch (err) {
      emit("error", {
        code: err?.name || "microphone_error",
        message:
          err?.name === "NotAllowedError"
            ? "Microphone permission was denied for live volume detection."
            : err?.name === "NotFoundError" ||
              err?.name === "DevicesNotFoundError"
            ? "No active microphone was found on this device. Connect/enable a mic in Windows Sound settings and open localhost:5173 in Chrome or Edge."
            : err?.message || "Could not access microphone for volume monitoring.",
      });
    }
  };

  const reset = () => {
    if (interimFlushTimer) {
      clearTimeout(interimFlushTimer);
      interimFlushTimer = null;
    }
    finalizedResults = new Set();
    committedTokensByResult = new Map();
    pendingInterimByResult = new Map();
    totalEmittedWords = 0;
    wordHistory = [];
    lastSoundAt = config.now();
    silenceEmittedForCurrentGap = false;
    lastTranscript = { finalText: "", interimText: "", fullText: "" };
    emit("transcript", lastTranscript);
  };

  const stop = () => {
    shouldListen = false;
    if (interimFlushTimer) {
      clearTimeout(interimFlushTimer);
      interimFlushTimer = null;
    }
    stopAudioMonitor();

    if (recognition) {
      try {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.stop();
      } catch {
        // Ignore stop errors if recognition already stopped
      }
      recognition = null;
    }

    if (status !== "unsupported") {
      setStatus("stopped", "");
    }
  };

  const start = async () => {
    const support = getSpeechEngineSupport({
      SpeechRecognitionClass: initialOptions.SpeechRecognitionClass,
      AudioContextClass: initialOptions.AudioContextClass,
      mediaDevices: initialOptions.mediaDevices,
    });

    if (!support.supported) {
      setStatus("unsupported", support.message);
      emit("error", { code: "unsupported_browser", message: support.message });
      return false;
    }

    if (shouldListen) return true;

    reset();
    shouldListen = true;
    setStatus("starting", "");

    try {
      const sr = new support.SpeechRecognitionClass();
      sr.continuous = true;
      sr.interimResults = true;
      sr.lang = config.lang;

      sr.onresult = handleRecognitionResult;

      sr.onerror = (errEvent) => {
        const code = errEvent?.error || "speech_recognition_error";
        // "no-speech" is normal in continuous mode; restart via onend silently
        if (code === "no-speech") return;

        const message =
          code === "not-allowed" || code === "service-not-allowed"
            ? "Microphone permission was denied. Allow microphone access in browser settings."
            : `Live speech recognition error: ${code}.`;
        emit("error", { code, message });
        if (code === "not-allowed" || code === "service-not-allowed") {
          shouldListen = false;
          stopAudioMonitor();
          setStatus("error", message);
        }
      };

      sr.onend = () => {
        if (shouldListen) {
          // Continuous sessions occasionally end after long pauses; reset per-session result indices
          finalizedResults = new Set();
          committedTokensByResult = new Map();
          pendingInterimByResult = new Map();
          try {
            sr.start();
          } catch {
            // Browser may reject immediate restart if mic closed
          }
        }
      };

      recognition = sr;
      sr.start();
      await startAudioMonitor(support);
      if (shouldListen) {
        setStatus("listening", "");
      }
      return true;
    } catch (err) {
      shouldListen = false;
      stopAudioMonitor();
      const message =
        err?.message || "Could not start live speech recognition.";
      setStatus("error", message);
      emit("error", { code: "start_failed", message });
      return false;
    }
  };

  const updateConfig = (nextConfig = {}) => {
    if (typeof nextConfig.lang === "string" && nextConfig.lang.trim()) {
      config.lang = nextConfig.lang.trim();
      if (recognition) {
        recognition.lang = config.lang;
      }
    }
    if (Array.isArray(nextConfig.fillerWords)) {
      config.fillerWords = [...nextConfig.fillerWords];
      fillerEntries = buildPhraseTrieList(config.fillerWords);
    }
    if (Array.isArray(nextConfig.bannedWords)) {
      config.bannedWords = [...nextConfig.bannedWords];
      bannedEntries = buildPhraseTrieList(config.bannedWords);
    }
    if (typeof nextConfig.silenceThresholdMs === "number") {
      config.silenceThresholdMs = nextConfig.silenceThresholdMs;
    }
    if (typeof nextConfig.silenceVolumeThreshold === "number") {
      config.silenceVolumeThreshold = nextConfig.silenceVolumeThreshold;
    }
  };

  return {
    start,
    stop,
    reset,
    on,
    off,
    updateConfig,
    getStatus: () => status,
    getTranscript: () => lastTranscript,
    getSupport: () =>
      getSpeechEngineSupport({
        SpeechRecognitionClass: initialOptions.SpeechRecognitionClass,
        AudioContextClass: initialOptions.AudioContextClass,
        mediaDevices: initialOptions.mediaDevices,
      }),
    // Exposed for deterministic headless unit tests without DOM globals
    _handleRecognitionResult: handleRecognitionResult,
    _processVolumeSample: processVolumeSample,
  };
}
