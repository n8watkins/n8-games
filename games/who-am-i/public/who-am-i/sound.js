// Who Am I?'s sounds and buzzes on a player's phone, played through the party's own sound player
// (party-kit/client/sounds.js, `SoundBoard`): its "mute all sounds" is this phone's one switch for
// every game and the party room, it stays silent until a tap on this page allows sound, and it
// plays nothing while the page is hidden.
//
// The tones are the live game's (its kit's feedback.ts), made in code: each is rendered here once
// into a short WAV and given to the player as a data: address (no sound files, nothing to credit).
// A buzz goes with each where the phone can vibrate, never when sound is muted, before a tap, or
// when the phone asks for reduced motion.
import { SoundBoard, defineSound } from "/party-kit/client/sounds.js";

const RATE = 22050;
/** The live game's notes: frequency, start and length in seconds, wave, and peak. */
const TONES = {
  // Two quick rising notes: "your move".
  attention: [
    [660, 0, 0.12],
    [880, 0.11, 0.16],
  ],
  // A bright major arpeggio.
  success: [
    [523.25, 0, 0.12],
    [659.25, 0.09, 0.12],
    [783.99, 0.18, 0.26],
  ],
  victory: [
    [523.25, 0, 0.14],
    [659.25, 0.12, 0.14],
    [783.99, 0.24, 0.14],
    [1046.5, 0.36, 0.45, "sine", 0.2],
  ],
  // Gentle, not mocking: a soft falling pair.
  defeat: [
    [523.25, 0, 0.18, "triangle"],
    [392, 0.16, 0.34, "triangle"],
  ],
  draw: [
    [587.33, 0, 0.16, "triangle"],
    [587.33, 0.2, 0.24, "triangle"],
  ],
};
export const BUZZ = {
  attention: [30, 60, 30],
  success: [40],
  victory: [60, 80, 60, 80, 120],
  defeat: [80],
  draw: [50, 80, 50],
};
export const CUES = Object.keys(TONES);

/** One cue's notes as 16-bit mono PCM: each note rises in 15 ms and falls away exponentially, as live. */
function render(notes) {
  const end = Math.max(...notes.map(([, at, dur]) => at + dur)) + 0.03;
  const samples = new Float32Array(Math.ceil(end * RATE));
  for (const [freq, at, dur, wave = "sine", peak = 0.16] of notes) {
    const from = Math.floor(at * RATE);
    const n = Math.floor(dur * RATE);
    for (let i = 0; i < n && from + i < samples.length; i++) {
      const t = i / RATE;
      const phase = (freq * t) % 1;
      const x = wave === "triangle" ? 1 - 4 * Math.abs(phase - 0.5) : Math.sin(2 * Math.PI * phase);
      const rise = Math.min(1, t / 0.015);
      const fall = Math.exp((-6.9 * Math.max(0, t - 0.015)) / Math.max(0.001, dur - 0.015));
      samples[from + i] += x * peak * rise * fall;
    }
  }
  // Levelled so the loudest cue peaks at about 0.8 of full scale.
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i] * 3.2)) * 0x7fff, true);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:audio/wav;base64,${btoa(binary)}`;
}

let defined = false;
function defineCues() {
  if (defined) return;
  defined = true;
  for (const [name, notes] of Object.entries(TONES)) defineSound(`who-am-i:${name}`, render(notes));
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The cues for one mounted view: `play(cue)`, the switch (`muted`, `setMuted`) and `stop()` to
 * let go of its listeners. Sound waits for a tap on the page (`unlock` on every
 * pointer or key press, as the party room's own page does).
 */
export function createCues() {
  defineCues();
  const board = new SoundBoard();
  const unlock = () => board.unlock();
  const opts = { capture: true, passive: true };
  for (const type of ["pointerdown", "keydown", "touchend"]) addEventListener(type, unlock, opts);
  return {
    get muted() {
      return board.muted;
    },
    setMuted(on) {
      board.setMuted(on);
      if (on) {
        try {
          navigator.vibrate?.(0);
        } catch {
          // Nothing to stop.
        }
      }
    },
    /** Plays a cue's sound and buzz as far as the phone's settings allow; says what happened. */
    play(cue) {
      if (!TONES[cue]) return { sound: "unknown", buzz: false };
      const allowed = !board.muted && board.unlocked && !(typeof document !== "undefined" && document.hidden);
      let buzz = false;
      if (allowed && !reducedMotion() && typeof navigator.vibrate === "function") {
        try {
          buzz = navigator.vibrate(BUZZ[cue]) !== false;
        } catch {
          buzz = false;
        }
      }
      const sound = board.play(`who-am-i:${cue}`, { late: 1500 });
      const detail = { cue, buzz };
      void sound.then((what) => dispatchEvent(new CustomEvent("who-am-i:cue", { detail: { ...detail, sound: what } })));
      return detail;
    },
    stop() {
      for (const type of ["pointerdown", "keydown", "touchend"]) removeEventListener(type, unlock, opts);
      board.stopAll();
      // Each match mounts its own player: let this one's audio go.
      void board.ctx?.close?.().catch(() => {});
    },
  };
}
