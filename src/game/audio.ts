import type { GameEvent, PlayerId } from "./sim";

/** Tiny synthesized sound effects; no audio files needed. */

let ctx: AudioContext | null = null;

/** Browsers only allow audio after a user gesture; call this from one. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(
  freq: number,
  duration: number,
  opts: { type?: OscillatorType; gain?: number; slideTo?: number; delay?: number } = {},
) {
  if (!ctx || ctx.state !== "running") return;
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(freq, t0);
  if (opts.slideTo) {
    osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + duration);
  }
  gain.gain.setValueAtTime(opts.gain ?? 0.2, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export function playEvent(e: GameEvent, localId: PlayerId) {
  switch (e.type) {
    case "swing":
      tone(520, 0.09, { type: "triangle", gain: 0.04, slideTo: 260 });
      break;
    case "hit": {
      // The hollow "pock" of a wiffle ball; harder hits are brighter.
      const f = 620 + Math.min(e.speed, 20) * 22;
      tone(f, 0.07, { type: "square", gain: 0.13, slideTo: f * 0.55 });
      tone(f * 0.5, 0.1, { gain: 0.16, slideTo: f * 0.3 });
      break;
    }
    case "bounce":
      tone(330, 0.08, { gain: Math.min(0.18, 0.04 + e.speed * 0.02), slideTo: 170 });
      break;
    case "net":
      tone(150, 0.16, { type: "triangle", gain: 0.2, slideTo: 70 });
      break;
    case "point":
      if (e.winner === localId) {
        tone(660, 0.12, { type: "triangle", gain: 0.15 });
        tone(880, 0.18, { type: "triangle", gain: 0.15, delay: 0.11 });
      } else {
        tone(300, 0.14, { type: "triangle", gain: 0.15 });
        tone(210, 0.22, { type: "triangle", gain: 0.15, delay: 0.12 });
      }
      break;
    case "gameOver": {
      const notes = e.winner === localId ? [523, 659, 784, 1047] : [392, 330, 262, 196];
      notes.forEach((n, i) =>
        tone(n, 0.22, { type: "triangle", gain: 0.16, delay: 0.3 + i * 0.15 }),
      );
      break;
    }
  }
}
