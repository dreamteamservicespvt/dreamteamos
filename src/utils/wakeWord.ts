import { MIC_RATE, PIECE, join, loudness } from "@/utils/pcm";

/**
 * ── "Hey Nidhi": is this what the phone was taught? (2026-12-23) ──
 *
 * The owner: "as we say Hey Siri, let me give her a name of my own, and when I say Hey and that name she must wake up." Any name, in any language, so there
 * is no list of words to know: the person says it three times, the phone keeps numbers of it (never the sound), and compares what it hears with them.
 * All of it happens on the phone; nothing is sent anywhere. Pure: numbers in, numbers out, so all of it is tested.
 *
 *   `Speech`   cuts what the microphone gives into "somebody said something": from a little before it until a little after it;
 *   `soundOf`  turns that into 100 rows a second of how it sounds, not of how loud it is (MFCC: 26 bands of the ear, 13 numbers, and how they move);
 *   `apart`    lays one over the other, stretched where one was said slower (dynamic time warping): 0 = the same, about 1 = nothing in common.
 */

// ── Somebody said something ───────────────────────────────────────────────────────────────────────────────────────

/** Kept from before the first loud piece: an "h" is quieter than what comes after it. In pieces of 40 ms, and in rows of 10 ms. */
const BEFORE = 4, LEAD = BEFORE * 4 - 1;
/** So long quiet: it is over. "Hey … Nidhi" may take a breath in the middle. */
const OVER = 9;

export class Speech {
  private floor = 0.004;
  private before: Int16Array[] = [];
  private said: Int16Array[] = [];
  private loud = 0;
  private quiet = 0;
  private on = false;
  /** Given out already, and still going on: nothing more until it is quiet. */
  private spent = false;
  /** `most`: seconds after which it is given out though somebody goes on speaking ("Hey Nidhi, petrol ki 500"). */
  constructor(private readonly most: number) {}

  /** The next 40 ms. What was said, once it is over or long enough; null meanwhile. */
  push(piece: Int16Array): Int16Array | null {
    const level = loudness(piece), begins = level > Math.max(0.009, this.floor * 3), goesOn = level > Math.max(0.006, this.floor * 1.9);
    // The room's own noise: learned at once when it gets quieter, slowly when it gets louder, and hardly from somebody who is speaking.
    this.floor += (level - this.floor) * (level < this.floor ? 0.25 : this.on && !this.spent ? 0.002 : begins && !this.spent ? 0.008 : 0.04);
    if (!this.on) {
      this.before.push(piece);
      // One bang is no word: two pieces in a row are.
      this.loud = begins ? this.loud + 1 : 0;
      if (this.loud < 2) { if (this.before.length > BEFORE + 1) this.before.shift(); return null; }
      this.said = this.before;
      this.before = [];
      Object.assign(this, { on: true, quiet: 0, loud: 0 });
      return null;
    }
    this.quiet = goesOn ? 0 : this.quiet + 1;
    if (this.spent) { if (this.quiet >= OVER) this.reset(); return null; }
    this.said.push(piece);
    if (this.quiet >= OVER) {
      // A little of the quiet stays: a last "i" fades.
      const all = join(this.said.slice(0, this.said.length - this.quiet + 2));
      this.reset();
      return all;
    }
    if (this.said.length * PIECE < (this.most + BEFORE * 0.04) * MIC_RATE) return null;
    const all = join(this.said);
    this.said = [];
    this.spent = true;
    return all;
  }
  private reset(): void { this.said = []; this.before = []; this.on = this.spent = false; this.loud = this.quiet = 0; }
}

// ── How it sounds ─────────────────────────────────────────────────────────────────────────────────────────────────

const WINDOW = MIC_RATE * 0.025, HOP = MIC_RATE * 0.01, SIZE = 512, BANDS = 26, KEPT = 13, WIDE = KEPT * 2;
const mel = (hz: number): number => 1127 * Math.log(1 + hz / 700), hzOf = (m: number): number => 700 * (Math.exp(m / 1127) - 1);

/** What every window needs, worked out once, with the first one. */
interface Tables { cos: Float64Array; sin: Float64Array; ham: Float64Array; bands: { from: number; weights: Float64Array }[]; dct: Float64Array[] }
let tables: Tables | null = null;
function made(): Tables {
  if (tables) return tables;
  const cos = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / SIZE)), sin = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / SIZE));
  const ham = Float64Array.from({ length: WINDOW }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)));
  const low = mel(120), high = mel(6800), edge = Array.from({ length: BANDS + 2 }, (_, i) => (hzOf(low + ((high - low) * i) / (BANDS + 1)) * SIZE) / MIC_RATE);
  const bands = Array.from({ length: BANDS }, (_, b) => {
    const from = Math.ceil(edge[b]), to = Math.floor(edge[b + 2]);
    return { from, weights: Float64Array.from({ length: Math.max(1, to - from + 1) }, (_, i) => { const k = from + i; return Math.max(1e-3, k < edge[b + 1] ? (k - edge[b]) / (edge[b + 1] - edge[b]) : (edge[b + 2] - k) / (edge[b + 2] - edge[b + 1])); }) };
  });
  // The first number would be the loudness and is left out; the later ones are small and get more weight.
  const dct = Array.from({ length: KEPT }, (_, n) => Float64Array.from({ length: BANDS }, (_, b) => (1 + 11 * Math.sin((Math.PI * (n + 1)) / 22)) * Math.cos((Math.PI * (n + 1) * (b + 0.5)) / BANDS)));
  return (tables = { cos, sin, ham, bands, dct });
}

/** Fast Fourier transform of 512 numbers, in place. */
function fourier(re: Float64Array, im: Float64Array, { cos, sin }: Tables): void {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const half = len >> 1, step = SIZE / len;
    for (let i = 0; i < SIZE; i += len) for (let k = 0; k < half; k++) {
      const a = i + k, b = a + half, c = cos[k * step], s = sin[k * step], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

/** Rows of `WIDE` numbers, one after the other. */
export interface Sound { rows: number; data: Float32Array }

export function soundOf(pcm: Int16Array): Sound {
  const rows = Math.max(0, Math.floor((pcm.length - WINDOW) / HOP) + 1), data = new Float32Array(rows * WIDE), t = made();
  const energy = new Float64Array(rows * BANDS), re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  let most = 0;
  for (let r = 0; r < rows; r++) {
    re.fill(0); im.fill(0);
    for (let i = 0, at = r * HOP; i < WINDOW; i++) re[i] = ((pcm[at + i] - 0.97 * (at + i > 0 ? pcm[at + i - 1] : 0)) / 32768) * t.ham[i];
    fourier(re, im, t);
    for (let b = 0; b < BANDS; b++) {
      const { from, weights } = t.bands[b];
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += weights[i] * (re[from + i] ** 2 + im[from + i] ** 2);
      energy[r * BANDS + b] = sum;
      if (sum > most) most = sum;
    }
  }
  // What is 45 dB below the loudest is the room, not the voice: the same nothing every time, however near the phone was.
  const least = most * 3e-5 + 1e-12;
  for (let r = 0; r < rows; r++) for (let n = 0; n < KEPT; n++) {
    let sum = 0;
    for (let b = 0; b < BANDS; b++) sum += t.dct[n][b] * Math.log(energy[r * BANDS + b] + least);
    data[r * WIDE + n] = sum;
  }
  const at = (r: number, n: number) => data[Math.max(0, Math.min(rows - 1, r)) * WIDE + n];
  // How it moves tells an "Hey" from an "ay" that stands still.
  for (let r = 0; r < rows; r++) for (let n = 0; n < KEPT; n++) data[r * WIDE + KEPT + n] = 0.24 * (at(r + 1, n) - at(r - 1, n) + 2 * (at(r + 2, n) - at(r - 2, n)));
  return { rows, data };
}

/** From row `from` on, without what this phone, this room and this voice add to every sound (the mean of `over` rows from `mean` on); each row of length 1. */
function level({ rows, data }: Sound, from: number, mean: number, over: number): Sound {
  const first = Math.min(mean, Math.max(0, rows - 1)), last = Math.min(rows, first + Math.max(1, over)), sums = new Float64Array(KEPT);
  for (let r = first; r < last; r++) for (let n = 0; n < KEPT; n++) sums[n] += data[r * WIDE + n] / (last - first);
  const out = new Float32Array(Math.max(0, rows - from) * WIDE);
  for (let r = from; r < rows; r++) {
    let long = 0;
    for (let n = 0; n < WIDE; n++) { const v = data[r * WIDE + n] - (n < KEPT ? sums[n] : 0); out[(r - from) * WIDE + n] = v; long += v * v; }
    long = Math.sqrt(long) || 1;
    for (let n = 0; n < WIDE; n++) out[(r - from) * WIDE + n] /= long;
  }
  return { rows: Math.max(0, rows - from), data: out };
}

// ── The same, or not ──────────────────────────────────────────────────────────────────────────────────────────────

/** Said faster or slower than it was taught, in parts of its length. */
const FASTEST = 0.6, SLOWEST = 1.7;
/** Rows at the beginning that may be somebody's breath. */
const BREATH = LEAD + 10;

/**
 * How far `u` is from the template `t`. Every row of the template counts once, so what comes after the word in `u` costs nothing; one row of `t` may take two
 * of `u`, and two of `t` one of `u`, never more: nothing is stretched into something else.
 */
function warp(t: Sound, u: Sound): number {
  const n = t.rows, m = Math.min(u.rows, BREATH + Math.ceil(n * SLOWEST));
  if (n < 4 || m < Math.floor(n * FASTEST)) return Infinity;
  let one = new Float64Array(m).fill(Infinity), two = new Float64Array(m).fill(Infinity), row = new Float64Array(m), cost = new Float64Array(m), was = new Float64Array(m).fill(Infinity);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      let dot = 0;
      for (let k = 0, a = i * WIDE, b = j * WIDE; k < WIDE; k++) dot += t.data[a + k] * u.data[b + k];
      const c = cost[j] = 1 - dot;
      if (i === 0) { row[j] = j <= BREATH ? c : Infinity; continue; }
      const even = j > 0 ? one[j - 1] + c : Infinity, slow = j > 1 ? one[j - 2] + (cost[j - 1] + c) / 2 : Infinity, fast = j > 0 && i > 1 ? two[j - 1] + was[j] + c : Infinity;
      row[j] = Math.min(even, slow, fast);
    }
    [two, one, row] = [one, row, two];
    [was, cost] = [cost, was];
  }
  let best = Infinity;
  for (let j = Math.floor(n * FASTEST); j < m; j++) if (one[j] < best) best = one[j];
  return best / n;
}

/** 0 = the same, about 1 = nothing in common. */
export function distance(template: Sound, said: Sound): number {
  // Which part of what was said is the word is not known yet, and the mean has to be the word's own: three guesses, the best one counts.
  let best = Infinity;
  for (const part of [0.75, 1, 1.3]) best = Math.min(best, warp(template, level(said, 0, LEAD, Math.round(template.rows * part))));
  return best;
}

/** One time it was said, as it is kept: from just before the first loud piece to its end. */
const templateOf = (s: Sound): Sound => level(s, LEAD - 3, LEAD, s.rows);

export interface WakeModel { templates: Sound[]; /** So far from one of them it is still the word. */ limit: number }

/** Two times the same word by the same voice are nearer to each other than `UNLIKE`; the limit lies between what every voice needs and what lets others in. */
export const UNLIKE = 0.4, LEAST = 0.28, MOST = 0.36;
const SHORTEST = 0.35, LONGEST = 2.2;
const secondsOf = (pcm: Int16Array): number => pcm.length / MIC_RATE - BEFORE * 0.04 - 0.08;

/** Can this one be kept beside those that were said before? */
export function fits(before: Int16Array[], next: Int16Array): "yes" | "short" | "long" | "unlike" {
  const s = secondsOf(next);
  if (s < SHORTEST) return "short";
  if (s > LONGEST) return "long";
  const mine = soundOf(next);
  return before.every((b) => between(soundOf(b), mine) <= UNLIKE) ? "yes" : "unlike";
}
/** Both ways: the shorter one may lie well inside the longer one, and not the other way round. */
const between = (a: Sound, b: Sound): number => (distance(templateOf(a), b) + distance(templateOf(b), a)) / 2;

/** Three times the same word; null: they are too short or too unlike each other, it has to be said once more. */
export function learn(takes: Int16Array[]): WakeModel | null {
  if (takes.length < 3 || takes.some((t, i) => fits(takes.slice(0, i), t) !== "yes")) return null;
  const sounds = takes.map(soundOf);
  let most = 0;
  sounds.forEach((a, i) => sounds.slice(i + 1).forEach((b) => { most = Math.max(most, between(a, b)); }));
  return { templates: sounds.map(templateOf), limit: Math.min(MOST, Math.max(LEAST, most * 1.2)) };
}

/** How near it came: the mean of the two templates it is nearest to, so that one odd take does not open the door by itself. */
export function nearness(model: WakeModel, said: Int16Array): number {
  const s = soundOf(said), [a, b = a] = model.templates.map((t) => distance(t, s)).sort((x, y) => x - y);
  return (a + b) / 2;
}
export const hears = (model: WakeModel, said: Int16Array): boolean => secondsOf(said) >= SHORTEST * 0.7 && nearness(model, said) <= model.limit;
/** So many seconds are enough to know, though somebody goes on speaking. */
export const enoughFor = (model: WakeModel): number => (Math.max(...model.templates.map((t) => t.rows)) / 100) * 1.35 + 0.1;

// ── Kept on the phone ─────────────────────────────────────────────────────────────────────────────────────────────

/** Whole numbers of one byte are exact enough, and a word takes 3 KB. */
export const packed = (m: WakeModel): string => JSON.stringify({ limit: m.limit, templates: m.templates.map((t) => btoa(String.fromCharCode(...Uint8Array.from(t.data, (v) => Math.round(v * 127) + 128)))) });
export function unpacked(text: string): WakeModel | null {
  try {
    const { limit, templates } = JSON.parse(text) as { limit: unknown; templates: unknown };
    if (typeof limit !== "number" || !(limit > 0 && limit <= MOST) || !Array.isArray(templates) || templates.length < 3) return null;
    const all = templates.map((s: string): Sound => { const raw = atob(s); return { rows: raw.length / WIDE, data: Float32Array.from(raw, (c) => (c.charCodeAt(0) - 128) / 127) }; });
    return all.every((t) => Number.isInteger(t.rows) && t.rows > 9 && t.rows < 400) ? { templates: all, limit } : null;
  } catch { return null; }
}
