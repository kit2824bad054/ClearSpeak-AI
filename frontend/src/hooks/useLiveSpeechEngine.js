import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createLiveSpeechEngine,
  DEFAULT_FILLER_WORDS,
  getSpeechEngineSupport,
} from "../engine/liveSpeechEngine";

/**
 * Reusable React hook wrapping `createLiveSpeechEngine` (no UI rendered).
 * Speech games can pass custom `fillerWords`, `bannedWords`, `silenceThresholdMs`,
 * and subscribe either to reactive state (`stats`, `lastEvents`, `transcript`) or
 * imperative events (`on("banned", fn)`).
 */
export function useLiveSpeechEngine({
  lang = "en-US",
  fillerWords = DEFAULT_FILLER_WORDS,
  bannedWords = [],
  silenceThresholdMs = 2000,
  silenceVolumeThreshold = 0.015,
} = {}) {
  const support = useMemo(() => getSpeechEngineSupport(), []);

  const [status, setStatus] = useState(
    support.supported ? "idle" : "unsupported"
  );
  const [error, setError] = useState(support.supported ? "" : support.message);
  const [transcript, setTranscript] = useState({
    finalText: "",
    interimText: "",
    fullText: "",
  });
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [isSilent, setIsSilent] = useState(false);
  const [silentDurationMs, setSilentDurationMs] = useState(0);

  const [stats, setStats] = useState({
    wordsCount: 0,
    repeatedCount: 0,
    fillerCount: 0,
    bannedCount: 0,
    silenceCount: 0,
  });

  const [lastEvents, setLastEvents] = useState({
    word: null,
    repeated: null,
    filler: null,
    banned: null,
    silence: null,
  });

  const engineRef = useRef(null);
  if (!engineRef.current) {
    engineRef.current = createLiveSpeechEngine({
      lang,
      fillerWords,
      bannedWords,
      silenceThresholdMs,
      silenceVolumeThreshold,
    });
  }

  // Sync dynamic config changes from game props
  useEffect(() => {
    engineRef.current?.updateConfig({
      lang,
      fillerWords,
      bannedWords,
      silenceThresholdMs,
      silenceVolumeThreshold,
    });
  }, [lang, fillerWords, bannedWords, silenceThresholdMs, silenceVolumeThreshold]);

  // Subscribe React state to engine events and clean up on unmount
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return undefined;

    const unsubs = [
      engine.on("state", ({ status: nextStatus, error: nextErr }) => {
        setStatus(nextStatus);
        if (nextErr) setError(nextErr);
      }),
      engine.on("error", ({ message }) => {
        setError(message);
      }),
      engine.on("transcript", (nextTranscript) => {
        setTranscript(nextTranscript);
      }),
      engine.on("volume", ({ volumeLevel: lvl, isSilent: silent, silentDurationMs: dur }) => {
        setVolumeLevel(lvl);
        setIsSilent(silent);
        setSilentDurationMs(dur);
      }),
      engine.on("word", (evt) => {
        setStats((s) => ({ ...s, wordsCount: s.wordsCount + 1 }));
        setLastEvents((prev) => ({ ...prev, word: evt }));
      }),
      engine.on("repeated", (evt) => {
        setStats((s) => ({ ...s, repeatedCount: s.repeatedCount + 1 }));
        setLastEvents((prev) => ({ ...prev, repeated: evt }));
      }),
      engine.on("filler", (evt) => {
        setStats((s) => ({ ...s, fillerCount: s.fillerCount + 1 }));
        setLastEvents((prev) => ({ ...prev, filler: evt }));
      }),
      engine.on("banned", (evt) => {
        setStats((s) => ({ ...s, bannedCount: s.bannedCount + 1 }));
        setLastEvents((prev) => ({ ...prev, banned: evt }));
      }),
      engine.on("silence", (evt) => {
        setStats((s) => ({ ...s, silenceCount: s.silenceCount + 1 }));
        setLastEvents((prev) => ({ ...prev, silence: evt }));
      }),
    ];

    return () => {
      unsubs.forEach((unsub) => unsub());
      engine.stop();
    };
  }, []);

  const reset = useCallback(() => {
    engineRef.current?.reset();
    setStats({
      wordsCount: 0,
      repeatedCount: 0,
      fillerCount: 0,
      bannedCount: 0,
      silenceCount: 0,
    });
    setLastEvents({
      word: null,
      repeated: null,
      filler: null,
      banned: null,
      silence: null,
    });
    setVolumeLevel(0);
    setIsSilent(false);
    setSilentDurationMs(0);
    setError(support.supported ? "" : support.message);
  }, [support.supported, support.message]);

  const start = useCallback(async () => {
    setError(support.supported ? "" : support.message);
    return engineRef.current.start();
  }, [support.supported, support.message]);

  const stop = useCallback(() => {
    engineRef.current?.stop();
  }, []);

  const on = useCallback((eventName, handler) => {
    return engineRef.current ? engineRef.current.on(eventName, handler) : () => {};
  }, []);

  const updateConfig = useCallback((partial) => {
    engineRef.current?.updateConfig(partial);
  }, []);

  return {
    supported: support.supported,
    webAudioSupported: support.webAudioSupported,
    unsupportedMessage: support.message,
    status,
    isListening: status === "listening" || status === "starting",
    error,
    transcript,
    volumeLevel,
    isSilent,
    silentDurationMs,
    stats,
    lastEvents,
    start,
    stop,
    reset,
    on,
    updateConfig,
  };
}
