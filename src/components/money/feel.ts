import agrees from "./sounds/agrees.mp3?url";
import came from "./sounds/came.mp3?url";
import moved from "./sounds/moved.mp3?url";
import open from "./sounds/open.mp3?url";
import paid from "./sounds/paid.mp3?url";
import undone from "./sounds/undone.mp3?url";
import wrong from "./sounds/wrong.mp3?url";

/**
 * ── What a thing done sounds and feels like (2026-12-25, owner: "sound effects, satisfying") ──
 *
 * Short, quiet takes of real recordings (public domain, made with earshot; free for any use, no credit): a rubber stamp for an expense, coins for an income, paper sliding
 * over a desk for a transfer, a desk bell when the bank agrees. Each comes with a tremble of its own (Android; an iPhone has none for web apps).
 * Only the DTS Money app sounds (`soundsHere`); the page inside DTS-OS, open in an office, stays silent. Never over Nidhi's talk or an open microphone.
 */
export type Feel = "paid" | "came" | "moved" | "undone" | "agrees" | "wrong" | "open";
const FILES: Record<Feel, string> = { agrees, came, moved, open, paid, undone, wrong };
const TREMBLE: Record<Feel, number[]> = { paid: [14], came: [10, 45, 18], moved: [10, 35, 10], undone: [8], agrees: [12, 60, 12, 60, 36], wrong: [28, 60, 28], open: [12] };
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
  if (hasSense("trembles")) try { navigator.vibrate?.(TREMBLE[f]); } catch { /* not allowed here */ }
  if (!here || !hasSense("sounds") || document.documentElement.dataset.talk !== undefined || document.hidden) return;
  readyFeel(f);
  const made = context, at = performance.now();
  if (!made) return;
  void Promise.all([load(made, f), made.state === "running" ? undefined : made.resume()]).then(([sound]) => {
    if (!sound || made.state !== "running" || performance.now() - at > 700) return;
    const source = made.createBufferSource(), level = made.createGain();
    source.buffer = sound; level.gain.value = LOUD;
    source.connect(level).connect(made.destination);
    source.start();
    rest();
  }).catch(() => undefined);
}
