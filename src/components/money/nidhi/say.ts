import { lineOf, voiceNow } from "@/components/money/nidhi/clips";
import type { Line } from "@/components/money/nidhi/lines";
import { Voice, wakeSound, type Levels } from "@/services/nidhi/sound";

/** "Without her voice" is chosen once and stays (in an office, in a bus). */
const QUIET = "dts.money.nidhi.quiet";
const wasQuiet = (): boolean => { try { return localStorage.getItem(QUIET) === "1"; } catch { return false; } };

/**
 * Her recorded lines (`lines.ts`), one at a time: the next one stops the last. Where there is no sound (nobody has touched the page yet, the phone has
 * none to give, she was asked to be quiet) nothing happens: whatever she says is also there to be read.
 */

let voice: Voice | null = null, heardBy: AudioContext | null = null;
let turn = 0, line: Line | null = null, quiet = wasQuiet();
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());
const now = (next: Line | null) => { if (line !== next) { line = next; tell(); } };

/** The line that is heard this moment. */
export const lineNow = (): Line | null => line;
export const isQuiet = (): boolean => quiet;
export const watchSay = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
export const sayLevels = (): Levels => ({ me: 0, her: voice?.level() ?? 0, mouth: voice?.mouth?.(), voice: voice?.at ? voice : undefined });

/** The loudspeaker wakes a moment after the tap. A phone call, or the phone's own lock, can have taken it since. */
async function speaker(): Promise<AudioContext | null> {
  const ctx = wakeSound();
  for (let i = 0; ctx && ctx.state !== "running" && i < 12; i++) await new Promise((r) => setTimeout(r, 40));
  return ctx?.state === "running" ? ctx : null;
}
const recording = (next: Line): Promise<ArrayBuffer | null> =>
  fetch(lineOf(voiceNow(), next)).then((r) => (r.ok && /audio/.test(r.headers.get("content-type") ?? "") ? r.arrayBuffer() : null)).catch(() => null);

/** `asked`: a finger wants to hear it (a voice being chosen), whatever is switched off. */
export async function say(next: Line, { asked = false }: { asked?: boolean } = {}): Promise<void> {
  const mine = ++turn, wanted = () => mine === turn && (asked || !quiet) && document.visibilityState !== "hidden";
  voice?.stop();
  if (quiet && !asked) return;
  const [ctx, data] = await Promise.all([speaker(), recording(next)]);
  if (!ctx || !data || !wanted()) return;
  if (!voice || heardBy !== ctx) { voice?.close(); voice = new Voice(ctx, (on) => { if (!on) now(null); }); heardBy = ctx; }
  try {
    await voice.file(data, () => wanted() && (now(next), true));
  } catch { now(null); }
}
export function hush(): void { turn++; voice?.stop(); now(null); }
export function setQuiet(on: boolean): void {
  quiet = on;
  try { if (on) localStorage.setItem(QUIET, "1"); else localStorage.removeItem(QUIET); } catch { /* until the page is closed */ }
  if (on) hush();
  tell();
}

/** `then` as soon as this line is over: a greeting is not cut short by somebody quick. */
export function after(said: Line, then: () => void): () => void {
  if (line !== said) { then(); return () => undefined; }
  const stop = watchSay(() => { if (line !== said) { stop(); then(); } });
  return stop;
}

if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") hush(); });
