import type { Spoken } from "@/services/nidhi/kept";
import { MIC_RATE, PIECE, join, loudness, trimQuiet, wavOf, waveOf } from "@/utils/pcm";

/**
 * ── What an entry is made from (2026-12-23) ──
 *
 * "Keep the voice recording with it" (owner). A recording and a photo belong to the words they came with, and so to the entry those words became;
 * never to Nidhi as a whole. (Kept in one place, the photo of a failed payment went to the next cup of tea, and an entry somebody typed got the
 * recording of a question asked an hour before.) So every draft has its own list of sources; a correction adds one to it.
 *
 * No browser objects: numbers in, a file out.
 */

export interface Picture { data: Uint8Array; type: string; /** To show it here. */ url: string }

/** Something that was said. Google writes it down while she is already answering, so the words may come after the sound: they are filled in here. */
export interface Utter { text: string }

export interface Source { id: number; pcm: Int16Array[]; words: Utter[]; picture: Picture | null }

let ids = 0;
export const sourceOf = (s: Partial<Omit<Source, "id">> = {}): Source => ({ id: ++ids, pcm: [], words: [], picture: null, ...s });

/** Two that belong together: the photo, and what was said about it. Null when neither holds anything. */
export function together(a: Source | null, b: Source | null): Source | null {
  const [x, y] = [a, b].map((s) => (s && (s.pcm.length > 0 || s.picture) ? s : null));
  return x && y ? sourceOf({ pcm: [...x.pcm, ...y.pcm], words: [...x.words, ...y.words], picture: y.picture ?? x.picture }) : x ?? y;
}

/** Louder than this is somebody speaking (`pcm.loudness`). */
export const SPEECH = 0.016;
/** The longest recording, in pieces. More would be too big for our server in one go. */
export const LONGEST = Math.round((75 * MIC_RATE) / PIECE);
/** Shorter than this is a click, not a word. */
const SHORTEST = MIC_RATE * 0.35;
/** So many quiet pieces of a silence are kept; the rest of it is left out. */
const ROOM = 14;

/** The recording of an entry as a file, with its words and its picture for the eye. Null: nobody said anything. */
export function recordingOf(from: Source[]): { data: Uint8Array; spoken: Spoken } | null {
  // An entry put right in the same breath has the same recording a second time.
  const pcm = trimQuiet(join([...new Set(from.flatMap((s) => s.pcm))].slice(-LONGEST)));
  if (!pcm || pcm.length < SHORTEST) return null;
  const text = [...new Set(from.flatMap((s) => s.words))].map((w) => w.text).filter(Boolean).join(" ").trim().slice(0, 600);
  return { data: wavOf(pcm), spoken: { seconds: Math.round((pcm.length / MIC_RATE) * 10) / 10, ...(text ? { text } : {}), wave: waveOf(pcm) } };
}

/** The photo of an entry: the last one that was shown for it. */
export const pictureOf = (from: Source[]): Picture | null => from.reduce<Picture | null>((p, s) => s.picture ?? p, null);

/**
 * What the microphone heard and she has not answered yet: only the person, without her voice and without long silences. When she has answered, it is
 * handed over (`take` for an entry, `over` for the rest) and the next begins.
 */
export class Recorder {
  private pcm: Int16Array[] = [];
  /** What is being said now; also in `words`, until those are handed over. */
  private now: Utter = { text: "" };
  private words: Utter[] = [this.now];
  /** Here she began to answer: what was said after it belongs to the next. −1: not yet. */
  private answered = -1;
  private before: Int16Array[] = [];
  private quiet = 0;
  private loud = 0;
  private since = 0;

  /** Somebody has said something she has not answered. */
  get spoke(): boolean { return this.loud > 2; }
  /** So many pieces ago somebody spoke. */
  get still(): number { return this.since; }
  /** As long as a recording may be. */
  get full(): boolean { return this.pcm.length >= LONGEST; }

  hear(piece: Int16Array): void {
    const level = loudness(piece);
    if (level > SPEECH) { this.loud++; this.since = 0; } else this.since++;
    this.quiet = level < SPEECH * 0.6 ? this.quiet + 1 : 0;
    if (this.quiet > ROOM) { this.before = [...this.before.slice(-4), piece]; return; }
    this.pcm.push(...this.before, piece);
    this.before = [];
    const more = this.pcm.length - LONGEST;
    if (more > 0) { this.pcm.splice(0, more); if (this.answered > 0) this.answered = Math.max(0, this.answered - more); }
  }
  /** The words of what is being said, as far as they are written down. */
  said(text: string): void { this.now.text = text; }
  /** What is said next is something else, still before the same answer. */
  next(): void { this.now = { text: "" }; this.words.push(this.now); }
  /** She begins to answer. */
  answers(): void { if (this.answered < 0) this.answered = this.pcm.length; }

  /** All of it, now: it becomes an entry, or goes to her as a recording. Its last words may still be filled in, and are not the next one's. */
  take(): Source {
    const s = sourceOf({ pcm: this.pcm, words: this.words });
    this.pcm = []; this.words = []; this.answered = -1; this.loud = 0;
    return s;
  }
  /** She has answered: what she answered to. What was said since then stays. */
  over(): Source {
    const s = sourceOf({ pcm: this.pcm.splice(0, this.answered < 0 ? this.pcm.length : this.answered), words: this.words });
    this.words = []; this.answered = -1; this.next();
    this.loud = this.pcm.filter((p) => loudness(p) > SPEECH).length;
    return s;
  }
  /** She did not hear it, the line was gone: the last of it, to be played to her once more. */
  unheard(most: number): Int16Array[] { this.answered = -1; return this.pcm.slice(-most); }
  /** The microphone goes off: what she did not answer any more is no part of anything. */
  cut(): void { this.pcm = []; this.words = []; this.before = []; this.answered = -1; this.quiet = 0; this.loud = 0; this.since = 0; this.next(); }
}
