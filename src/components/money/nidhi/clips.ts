import type { Mood } from "@/services/nidhi/nidhi";
import type { Line } from "@/components/money/nidhi/lines";
import { nidhiVoice } from "@/utils/nidhi";

/**
 * Her moving pictures and her hellos (2026-12-23): short silent films of the same woman, made from one photo, so that one can melt into the next.
 * She is invented; no real person was filmed. New files get a new folder number: phones keep these for ever (`public/money-sw.js`).
 */
const HOME = "/dts-money/nidhi/1";
export const STILL = `${HOME}/still.webp`;
export const FACE = `${HOME}/face.webp`;

export type Clip = "idle" | "listen" | "think" | "calm" | "lively" | "happy" | "caring" | "hello";
const CLIP_OF: Record<Mood, Clip> = { idle: "idle", listen: "listen", think: "think", talk: "calm", lively: "lively", happy: "happy", caring: "caring", hello: "hello" };
export const clipOf = (mood: Mood): Clip => CLIP_OF[mood];
/** Played once, then she goes back to what she was doing. */
export const ONCE: ReadonlySet<Clip> = new Set(["happy", "caring", "hello"]);

const loading = new Map<Clip, Promise<string>>();
const ready = new Map<Clip, string>();
/** The film as something this page holds: an iPhone does not play one that comes out of the app's own store any other way. */
export function filmOf(clip: Clip): Promise<string> {
  let film = loading.get(clip);
  if (!film) {
    film = fetch(`${HOME}/${clip}.mp4`).then(async (r) => {
      if (!r.ok || !/video/.test(r.headers.get("content-type") ?? "video")) throw new Error(`no film ${clip}`);
      const url = URL.createObjectURL(await r.blob());
      ready.set(clip, url);
      return url;
    });
    film.catch(() => { loading.delete(clip); });
    loading.set(clip, film);
  }
  return film;
}
export const filmReady = (clip: Clip): string | undefined => ready.get(clip);

/** A phone that saves data, or somebody who asked for less movement, sees the photo. */
export const wantsStill = (): boolean => {
  const net = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!net?.saveData || /2g/.test(net?.effectiveType ?? "") || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
};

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
