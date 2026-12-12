/**
 * Lightweight Web Audio API sound effects for ClearSpeak AI,
 * with persistent mute support via localStorage ("clearspeak-muted").
 */

const MUTE_STORAGE_KEY = "clearspeak-muted";

export function isSoundMuted() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MUTE_STORAGE_KEY) === "true";
}

export function setSoundMuted(muted) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? "true" : "false");
  }
}

function getAudioContext() {
  if (isSoundMuted()) return null;
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

function playSequence(notes, type = "triangle", volume = 0.1) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    notes.forEach(({ freq, delay, dur }, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);

      gain.gain.setValueAtTime(volume, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
      if (idx === notes.length - 1) {
        osc.onended = () => ctx.close().catch(() => {});
      }
    });
  } catch {
    ctx.close().catch(() => {});
  }
}

export function playBuzzerSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.28);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    ctx.close().catch(() => {});
  }
}

export function playCountdownBeep(isGo = false) {
  playSequence(
    [{ freq: isGo ? 880 : 520, delay: 0, dur: isGo ? 0.22 : 0.12 }],
    "sine",
    0.1
  );
}

export function playVictoryChime() {
  playSequence(
    [
      { freq: 523.25, delay: 0, dur: 0.25 },
      { freq: 659.25, delay: 0.09, dur: 0.25 },
      { freq: 783.99, delay: 0.18, dur: 0.3 },
    ],
    "triangle",
    0.11
  );
}

export function playXpChime() {
  playSequence(
    [
      { freq: 587.33, delay: 0, dur: 0.14 },
      { freq: 880.0, delay: 0.08, dur: 0.2 },
    ],
    "sine",
    0.09
  );
}

export function playBadgeUnlockChime() {
  playSequence(
    [
      { freq: 659.25, delay: 0, dur: 0.16 },
      { freq: 783.99, delay: 0.08, dur: 0.18 },
      { freq: 1046.5, delay: 0.16, dur: 0.32 },
    ],
    "triangle",
    0.1
  );
}

export function playLevelUpFanfare() {
  playSequence(
    [
      { freq: 523.25, delay: 0, dur: 0.14 },
      { freq: 659.25, delay: 0.09, dur: 0.14 },
      { freq: 783.99, delay: 0.18, dur: 0.16 },
      { freq: 1046.5, delay: 0.27, dur: 0.42 },
    ],
    "triangle",
    0.13
  );
}
