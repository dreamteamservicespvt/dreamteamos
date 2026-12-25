import type { Line } from "@/components/money/nidhi/lines";
import { nidhiVoice } from "@/utils/nidhi";

/**
 * Her photo and her recorded lines (2026-12-23); her expressions are in `films.ts`. New files get a new folder number: phones keep these for ever
 * (`public/money-sw.js`).
 */
const HOME = "/dts-money/nidhi/1";
export const STILL = `${HOME}/still.webp`;
export const FACE = `${HOME}/face.webp`;

// ── Her voice ──
const VOICE = "dts.money.nidhi.voice";
let chosen = "";
export const voiceNow = (): string => {
  let kept = "";
  try { kept = localStorage.getItem(VOICE) ?? ""; } catch { /* private mode */ }
  return nidhiVoice(chosen || kept);
};
export const chooseVoice = (id: string): void => {
  chosen = nidhiVoice(id);
  try { localStorage.setItem(VOICE, chosen); } catch { /* until the page is closed */ }
};
/** One of her recorded lines in this voice. */
export const lineOf = (voice: string, line: Line | number): string => `${HOME}/${nidhiVoice(voice)}-${line}.mp3`;
/** On this device: the microphone was allowed once, and she has said who she is. */
export const MIC_KNOWN = "dts.money.nidhi.mic", MET = "dts.money.nidhi.met";

const HELLOS = 4;
let last = -1;
/** One of her hellos in this voice; the very first time she says who she is. */
export async function helloOf(voice: string, first: boolean): Promise<ArrayBuffer | null> {
  let n = Math.floor(Math.random() * HELLOS);
  if (n === last) n = (n + 1) % HELLOS;
  last = n;
  try {
    const r = await fetch(lineOf(voice, first ? "first" : n + 1));
    return r.ok && /audio/.test(r.headers.get("content-type") ?? "") ? await r.arrayBuffer() : null;
  } catch { return null; }
}
