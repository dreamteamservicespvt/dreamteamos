import agrees from "./sounds/agrees.mp3?url";
import came from "./sounds/came.mp3?url";
import moved from "./sounds/moved.mp3?url";
import open from "./sounds/open.mp3?url";
import paid from "./sounds/paid.mp3?url";
import streak from "./sounds/streak.mp3?url";
import undone from "./sounds/undone.mp3?url";
import wrong from "./sounds/wrong.mp3?url";

/**
 * ── What a thing done sounds and feels like (2026-12-25, owner: "like Duolingo: smooth, satisfying, bubbles, a du-dum in the hand, never disturbing") ──
 *
 * A stamp, coins and a desk bell came first and were not liked: noises, each from another room. Now it is one small instrument: real marimba notes (VSCO 2 CE, public
 * domain) with a real drop of water on them, everything in C major, soft at the top. Up is good, down is not. A thing done is two bubbles going up, money that came is
 * four, a bank that agrees is a little tune; a mistake sinks and never scolds. The hand feels the same notes at the same moments (Android; an iPhone has no
 * tremble for web apps).
 * Only the DTS Money app sounds (`soundsHere`); the page inside DTS-OS, open in an office, stays silent. Never over Nidhi's talk or an open microphone.
 */
export type Feel = "paid" | "came" | "moved" | "undone" | "agrees" | "wrong" | "open" | "streak";
const FILES: Record<Feel, string> = { agrees, came, moved, open, paid, streak, undone, wrong };
/** On, off, on …, in ms: each "on" begins with its note (the notes of `paid` are at 0 and 95 ms, those of `came` at 0, 80, 160 and 255). The last is the longest: du-dum. */
const TREMBLE: Record<Feel, number[]> = {
  open: [16], paid: [16, 79, 28], came: [12, 68, 14, 66, 16, 79, 36], moved: [16, 104, 20], undone: [18, 82, 12], wrong: [26, 114, 42],
  streak: [16, 94, 20, 90, 44], agrees: [12, 63, 12, 63, 14, 61, 20, 215, 60, 140, 22, 70, 48],
};
/** Several things done one after another climb, a step each, as when somebody is getting on well. After a pause it begins low again. */
const STEPS = [0, 2, 4, 5, 7], CLIMBS: ReadonlySet<Feel> = new Set<Feel>(["paid", "came", "moved"]), ON_MS = 45_000;
let climbed = 0, last = -Infinity;
const stepOf = (f: Feel, at: number): number => {
  if (!CLIMBS.has(f)) { if (f === "wrong" || f === "undone") climbed = 0; return 0; }
  climbed = at - last < ON_MS ? Math.min(climbed + 1, STEPS.length - 1) : 0;
  last = at;
  return STEPS[climbed];
};
/** Quiet: it lies under a voice in the room, not over it. */
const LOUD = 0.5;
/** The loudspeaker is let go so long after the last one. */
const REST_MS = 3_000;

type Sense = "sounds" | "trembles";
const KEY: Record<Sense, string> = { sounds: "dts.money.sounds", trembles: "dts.money.trembles" };
/** Both are on until somebody turns them off, on this phone. */
export const hasSense = (s: Sense): boolean => { try { return localStorage.getItem(KEY[s]) !== "off"; } catch { return true; } };
export const setSense = (s: Sense, on: boolean): void => { try { if (on) localStorage.removeItem(KEY[s]); else localStorage.setItem(KEY[s], "off"); } catch { /* private mode: until the app is closed nothing is kept */ } };
export const canTremble = (): boolean => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

let here = false;
export const soundsHere = (): void => { here = true; };

let context: AudioContext | null = null, resting: ReturnType<typeof setTimeout> | undefined;
const ready = new Map<Feel, Promise<AudioBuffer | null>>();
const load = (made: AudioContext, f: Feel): Promise<AudioBuffer | null> => {
  let one = ready.get(f);
  if (!one) {
    one = fetch(FILES[f]).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("no file")))).then((data) => made.decodeAudioData(data)).catch(() => { ready.delete(f); return null; });
    ready.set(f, one);
  }
  return one;
};
const rest = (): void => { clearTimeout(resting); resting = setTimeout(() => void context?.suspend().catch(() => undefined), REST_MS); };

/** Call it in the tap, before anything is waited for: a phone gives sound to a finger only. */
export function readyFeel(...soon: Feel[]): void {
  if (!here || !hasSense("sounds")) return;
  try {
    const Kind = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Kind) return;
    if (!context || context.state === "closed") { context = new Kind({ latencyHint: "interactive" }); ready.clear(); }
    if (context.state !== "running") void context.resume().catch(() => undefined);
    for (const f of soon) void load(context, f);
    rest();
  } catch { /* a phone without it: silent */ }
}

/** Something was done. A sound that would come late does not come at all. */
export function feel(f: Feel): void {
  const at = performance.now(), rate = 2 ** (stepOf(f, at) / 12);
  if (hasSense("trembles")) try { navigator.vibrate?.(TREMBLE[f].map((ms) => Math.round(ms / rate))); } catch { /* not allowed here */ }
  if (!here || !hasSense("sounds") || document.documentElement.dataset.talk !== undefined || document.hidden) return;
  readyFeel(f);
  const made = context;
  if (!made) return;
  void Promise.all([load(made, f), made.state === "running" ? undefined : made.resume()]).then(([sound]) => {
    if (!sound || made.state !== "running" || performance.now() - at > 700) return;
    const source = made.createBufferSource(), level = made.createGain();
    source.buffer = sound; level.gain.value = LOUD; source.playbackRate.value = rate;
    source.connect(level).connect(made.destination);
    source.start();
    rest();
  }).catch(() => undefined);
}
