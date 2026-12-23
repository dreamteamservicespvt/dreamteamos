import { MIC_RATE, PIECE, join, loudness } from "@/utils/pcm";

/**
 * ── "Hey Nidhi": is this what the phone was taught? (2026-12-23, rewritten 2026-12-24) ──
 *
 * The owner: "as we say Hey Siri, let me give her a name of my own, and when I say Hey and that name she must wake up." Any name, in any language, so there
 * is no list of words to know: the person says it three times, the phone keeps numbers of it (never the sound), and compares what it hears with them.
 * All of it happens on the phone; nothing is sent anywhere. Pure: numbers in, numbers out, so all of it is tested.
 *
 * The first way compared the bare sound (MFCC), and only from the beginning of what was said. Measured with 36 real voices it refused to learn 20 of them,
 * heard nobody beside a fan, and hardly anybody who had said another word just before ("Hey nidhi is not working well"). So what is compared now
 * is what a small open network of Google's hears in speech (`EarModel`: trained on a great many voices, it knows a word from the room around it), and it is
 * compared at every moment, wherever the word begins:
 *
 *   `Listener` turns the microphone into one row of 96 numbers every 80 ms, each about the last 0.78 seconds;
 *   `Matcher`  lays the taught rows over the last ones, stretched where it was said slower: 0 = the same, about 0.75 = another word;
 *   `learn`    three takes, each also with noise laid under it, and how near ordinary speech ever comes to this name: the limit is this person's own.
 */

// ── Somebody said something (for the three takes) ─────────────────────────────────────────────────────────────────

/** Kept from before the first loud piece: the first row of numbers needs what was there before the word. In pieces of 40 ms. */
const BEFORE = 14;
/** So long quiet: it is over. "Hey … Nidhi" may take a breath in the middle. */
const OVER = 9, TAIL = 4;

export interface Take { pcm: Int16Array; /** Where in it the word is, in seconds. */ from: number; to: number }

export class Speech {
  private floor = 0.004;
  private before: Int16Array[] = [];
  private said: Int16Array[] = [];
  private lead = 0;
  private loud = 0;
  private quiet = 0;
  private on = false;
  /** Given out already, and still going on: nothing more until it is quiet. */
  private spent = false;
  /** `most`: seconds after which it is given out though somebody goes on speaking. */
  constructor(private readonly most: number) {}

  /** The next 40 ms. What was said, once it is over or long enough; null meanwhile. */
  push(piece: Int16Array): Take | null {
    const level = loudness(piece), begins = level > Math.max(0.009, this.floor * 3), goesOn = level > Math.max(0.006, this.floor * 1.9);
    // The room's own noise: learned at once when it gets quieter, slowly when it gets louder, and hardly from somebody who is speaking.
    this.floor += (level - this.floor) * (level < this.floor ? 0.25 : this.on && !this.spent ? 0.002 : begins && !this.spent ? 0.008 : 0.04);
    if (!this.on) {
      this.before.push(piece);
      // One bang is no word: two pieces in a row are.
      this.loud = begins ? this.loud + 1 : 0;
      if (this.loud < 2) { if (this.before.length > BEFORE + 1) this.before.shift(); return null; }
      this.said = this.before;
      this.lead = this.said.length - 2;
      this.before = [];
      Object.assign(this, { on: true, quiet: 0, loud: 0 });
      return null;
    }
    this.quiet = goesOn ? 0 : this.quiet + 1;
    if (this.spent) { if (this.quiet >= OVER) this.reset(); return null; }
    this.said.push(piece);
    if (this.quiet >= OVER) { const take = this.take(this.said.length - this.quiet); this.reset(); return take; }
    if ((this.said.length - this.lead) * PIECE < this.most * MIC_RATE) return null;
    const take = this.take(this.said.length);
    this.said = [];
    this.spent = true;
    return take;
  }
  /** `end`: the piece after the last one with a voice in it. */
  private take(end: number): Take {
    return { pcm: join(this.said.slice(0, end + TAIL)), from: this.lead * 0.04, to: end * 0.04 };
  }
  private reset(): void { this.said = []; this.before = []; this.on = this.spent = false; this.loud = this.quiet = 0; }
}

// ── The network ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Numbers in a row, and how far apart two rows are: 8 windows of 10 ms. */
export const WIDE = 96, STEP = 0.08;
const HOP = 160, SIZE = 512, BANDS = 32;
/** The first row is there after 76 windows, and tells about all of them. */
export const FIRST = (75 * HOP + SIZE) / MIC_RATE;

/** `n`: how many numbers go into one that comes out, made up to a multiple of eight. `at`: where its weights begin in the memory of `Sums`. */
interface Conv { k: "conv"; out: number; inn: number; kt: number; kf: number; n: number; at: number; bias: Float32Array; last: boolean }
interface Pool { k: "pool"; t: number; f: number }

/**
 * Nearly all the work is one thing: seventy million times a second, multiply and add. In JavaScript that is a third of a slow computer's time, and a phone would get
 * warm; four at a time (WebAssembly SIMD, in every phone's browser since 2023) it is a few hundredths. `KERNEL` is that one loop:
 *   for every band, for every number that comes out: y = sum of x[i] * w[i]
 * Its source is in `public/dts-money/hey/1/README.txt`. Where a browser has no SIMD the same loop runs in JavaScript.
 */
const KERNEL = "AGFzbQEAAAABCgFgBn9/f39/fwADAgEABQMBAAEHCQIBbQIAAWYAAAriAQHfAQIEfwJ7A0AgASEIIAQhCQNAIAAhBiAAIANqIQf9DAAAAAAAAAAAAAAAAAAAAAAhCv0MAAAAAAAAAAAAAAAAAAAAACELA0AgCiAG/QAEACAI/QAEAP3mAf3kASEKIAsgBv0ABBAgCP0ABBD95gH95AEhCyAIQSBqIQggBkEgaiIGIAdJDQALIAogC/3kASEKIAogCiAK/Q0ICQoLDA0ODwABAgMEBQYH/eQBIQogAiAK/R8AIAr9HwGSOAIAIAJBBGohAiAJQQFrIgkNAAsgACADaiEAIAVBAWsiBQ0ACws=";
class Sums {
  memory: Float32Array;
  private readonly fast: ((x: number, w: number, y: number, n: number, out: number, bands: number) => void) | null = null;
  /** `size` numbers; the first `ROOM` are for what goes in and what comes out. */
  constructor(size: number, plain = false) {
    try {
      if (plain) throw new Error("asked for");
      const { m, f } = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(KERNEL), (c) => c.charCodeAt(0)))).exports as { m: WebAssembly.Memory; f: (...n: number[]) => void };
      m.grow(Math.ceil((size * 4) / 65_536));
      this.memory = new Float32Array(m.buffer);
      this.fast = f;
    } catch { this.memory = new Float32Array(size); }
  }
  /** Goes in at 0, comes out at `OUT`. */
  run(w: number, n: number, out: number, bands: number): void {
    if (this.fast) { this.fast(0, w * 4, OUT * 4, n * 4, out, bands); return; }
    const m = this.memory;
    for (let b = 0, y = OUT; b < bands; b++) for (let o = 0; o < out; o++) m[y++] = dot(m, b * n, m, w + o * n, n);
  }
}
/** The widest that goes in is 16 bands of 144 numbers. */
const OUT = 4096, ROOM = 8192;
export interface EarModel { sums: Sums; layers: (Conv | Pool)[]; floor: number; window: Float32Array; bands: { from: number; weights: Float32Array }[]; mean: Float32Array }

/** `ear.bin` (made by the script in `public/dts-money/hey/1/README.txt`): the length of its table, the table, the numbers. Throws when it is not that. */
export function readEar(file: ArrayBuffer, plain = false): EarModel {
  const long = new DataView(file).getUint32(0, true);
  if (long > 20_000 || long + 4 > file.byteLength) throw new Error("not an ear");
  type Raw = { k: "pool"; t: number; f: number } | { k: "conv"; out: number; inn: number; kt: number; kf: number; scale: number; w: number; b?: number };
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, long))) as { floor: number; layers: Raw[]; window: number; mel: number; mean: number }, base = 4 + long;
  const floats = (at: number, n: number) => new Float32Array(file, base + at, n);
  const wide = (l: { inn: number; kt: number; kf: number }) => Math.ceil((l.inn * l.kt * l.kf) / 8) * 8;
  const sums = new Sums(head.layers.reduce((n, l) => n + (l.k === "conv" ? l.out * wide(l) : 0), ROOM), plain);
  let at = ROOM;
  const layers = head.layers.map((l, i): Conv | Pool => {
    if (l.k === "pool") return l;
    const { out, inn, kt, kf } = l, raw = new Int16Array(file, base + l.w, out * inn * kt * kf), n = wide(l), begin = at;
    // As they are needed: for every number that comes out, moment by moment, band by band, all the numbers that go in.
    for (let o = 0; o < out; o++, at += n) for (let t = 0, to = at; t < kt; t++) for (let f = 0; f < kf; f++) for (let c = 0; c < inn; c++) sums.memory[to++] = raw[((o * inn + c) * kt + t) * kf + f] * l.scale;
    return { k: "conv", out, inn, kt, kf, n, at: begin, bias: l.b === undefined ? new Float32Array(out) : floats(l.b, out), last: i === head.layers.length - 1 };
  });
  const mel = floats(head.mel, (SIZE / 2 + 1) * BANDS);
  const bands = Array.from({ length: BANDS }, (_, b) => {
    const all = Array.from({ length: SIZE / 2 + 1 }, (_, k) => mel[k * BANDS + b]), from = Math.max(0, all.findIndex((v) => v > 0));
    let to = all.length - 1;
    while (to > from && all[to] <= 0) to--;
    return { from, weights: Float32Array.from(all.slice(from, to + 1)) };
  });
  return { sums, layers, floor: head.floor, window: floats(head.window, SIZE), bands, mean: floats(head.mean, WIDE) };
}

const COS = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / SIZE)), SIN = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / SIZE));
/** Fast Fourier transform of 512 numbers, in place. */
function fourier(re: Float64Array, im: Float64Array): void {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const half = len >> 1, step = SIZE / len;
    for (let i = 0; i < SIZE; i += len) for (let k = 0; k < half; k++) {
      const a = i + k, b = a + half, c = COS[k * step], s = SIN[k * step], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

function dot(a: Float32Array, at: number, b: Float32Array, bt: number, n: number): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  for (let i = 0; i < n; i += 4) { s0 += a[at + i] * b[bt + i]; s1 += a[at + i + 1] * b[bt + i + 1]; s2 += a[at + i + 2] * b[bt + i + 2]; s3 += a[at + i + 3] * b[bt + i + 3]; }
  return s0 + s1 + s2 + s3;
}

/**
 * The microphone in, a row of `WIDE` numbers of length 1 out, every 80 ms. The network looks at 0.78 seconds each time, and nine tenths of them it has seen
 * before: every layer remembers its last moments, so only the new ones are worked out (a tenth of the work, which a phone does beside everything else).
 */
export class Listener {
  private readonly held: { rows: Float32Array[] }[];
  private readonly pcm = new Float32Array(SIZE);
  private filled = 0;
  /** The loudest band so far, slowly forgotten: 80 dB under it is silence. */
  private top = -100;
  private readonly re = new Float64Array(SIZE); private readonly im = new Float64Array(SIZE);
  private out: Float32Array[] = [];
  constructor(private readonly model: EarModel) { this.held = model.layers.map(() => ({ rows: [] })); }

  push(piece: Int16Array): Float32Array[] {
    this.out = [];
    for (let i = 0; i < piece.length;) {
      const n = Math.min(piece.length - i, SIZE - this.filled);
      for (let k = 0; k < n; k++) this.pcm[this.filled + k] = piece[i + k];
      this.filled += n; i += n;
      if (this.filled < SIZE) break;
      this.moment();
      this.pcm.copyWithin(0, HOP);
      this.filled = SIZE - HOP;
    }
    return this.out;
  }

  private moment(): void {
    const { re, im, pcm } = this, { window, bands } = this.model, row = new Float32Array(BANDS);
    for (let i = 0; i < SIZE; i++) { re[i] = pcm[i] * window[i]; im[i] = 0; }
    fourier(re, im);
    this.top -= 0.02;
    for (let b = 0; b < BANDS; b++) {
      const { from, weights } = bands[b];
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += weights[i] * (re[from + i] ** 2 + im[from + i] ** 2);
      row[b] = 10 * Math.log10(Math.max(1e-10, sum));
      if (row[b] > this.top) this.top = row[b];
    }
    for (let b = 0; b < BANDS; b++) row[b] = Math.max(row[b], this.top - 80) / 10 + 2;
    this.through(0, row, BANDS);
  }

  /** One moment of `bands` places, each with its numbers, into layer `at` and on through those behind it. */
  private through(at: number, row: Float32Array, bands: number): void {
    const layer = this.model.layers[at], held = this.held[at];
    if (!layer) {
      const { mean } = this.model;
      let long = 0;
      const said = new Float32Array(WIDE);
      for (let i = 0; i < WIDE; i++) { said[i] = row[i] - mean[i]; long += said[i] ** 2; }
      long = Math.sqrt(long) || 1;
      for (let i = 0; i < WIDE; i++) said[i] /= long;
      this.out.push(said);
      return;
    }
    if (layer.k === "pool") {
      const deep = row.length / bands, less = Math.floor(bands / layer.f), next = new Float32Array(less * deep);
      for (let f = 0; f < less; f++) for (let c = 0; c < deep; c++) {
        let most = -Infinity;
        for (let k = 0; k < layer.f; k++) most = Math.max(most, row[(f * layer.f + k) * deep + c]);
        next[f * deep + c] = most;
      }
      if (layer.t === 1) { this.through(at + 1, next, less); return; }
      held.rows.push(next);
      if (held.rows.length < layer.t) return;
      const [a, b] = held.rows;
      for (let i = 0; i < a.length; i++) if (b[i] > a[i]) a[i] = b[i];
      held.rows = [];
      this.through(at + 1, a, less);
      return;
    }
    const { out, inn, kt, kf, n, at: weights, bias, last } = layer, { floor, sums } = this.model, side = (kf - 1) / 2, span = kf * inn;
    let wide = row;
    // Beyond the lowest and the highest band there is nothing.
    if (side > 0) { wide = new Float32Array(row.length + 2 * side * inn); wide.set(row, side * inn); }
    held.rows.push(wide);
    if (held.rows.length < kt) return;
    const { rows } = held, { memory } = sums, next = new Float32Array(bands * out);
    for (let f = 0; f < bands; f++) {
      for (let t = 0; t < kt; t++) for (let k = 0, to = f * n + t * span, from = f * inn; k < span; k++) memory[to + k] = rows[t][from + k];
      for (let k = kt * span; k < n; k++) memory[f * n + k] = 0;
    }
    sums.run(weights, n, out, bands);
    for (let i = 0; i < next.length; i++) { const sum = memory[OUT + i] + bias[i % out]; next[i] = last ? sum : Math.max(floor, sum < 0 ? sum * 0.2 : sum); }
    rows.shift();
    this.through(at + 1, next, bands);
  }
}

// ── The same, or not ──────────────────────────────────────────────────────────────────────────────────────────────

/** A template: `rows` rows of `WIDE` numbers. */
export interface Sound { rows: number; data: Float32Array }
/** One time it was said: as it was, and with noise laid under it. The nearer of the two counts. */
export type Taught = Sound[];
export interface WakeModel { takes: Taught[]; /** So near it is the word. */ limit: number }

/** How far the last moments are from one template: every row of it counts once, one row may take up to two moments, and two rows may share one. */
class Follow {
  private one: Float64Array; private two: Float64Array; private next: Float64Array;
  constructor(private readonly t: Sound) { this.one = new Float64Array(t.rows).fill(9); this.two = new Float64Array(t.rows).fill(9); this.next = new Float64Array(t.rows); }
  push(row: Float32Array): number {
    const { t, one, two, next } = this;
    for (let i = 0; i < t.rows; i++) next[i] = 1 - dot(t.data, i * WIDE, row, 0, WIDE) + (i === 0 ? 0 : Math.min(one[i - 1], two[i - 1], next[i - 1]));
    this.two = one; this.one = next; this.next = two;
    return next[t.rows - 1] / t.rows;
  }
}

/** How near the last moments came: the mean of the two takes they are nearest to, so that one odd take does not open the door by itself. */
export class Matcher {
  private readonly takes: Follow[][];
  constructor(takes: Taught[]) { this.takes = takes.map((t) => t.map((s) => new Follow(s))); }
  push(row: Float32Array): number {
    const all = this.takes.map((t) => Math.min(...t.map((f) => f.push(row)))).sort((a, b) => a - b);
    return all.length > 1 ? (all[0] + all[1]) / 2 : all[0];
  }
}

// ── Learning it ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A row says "the word has begun" so long after its beginning, and its end is heard a little after it. */
const BEGUN = 0.35, ENDED = 0.12;
const SHORTEST = 0.35, LONGEST = 2.2;
/** Two takes of one word lie nearer than this; two different words about 0.75 apart. */
export const UNLIKE = 0.5;
/** The limit is this part of how near ordinary speech comes to the name (the fourth nearest place in eleven minutes of it). Measured: `docs/DEVELOPMENT-HISTORY.md`, 2026-12-24. */
export const PART = 0.78;
const NEAREST = 3, APART = 19;

/** The same few numbers every time. */
const dice = (seed: number) => () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 1_073_741_824 - 1; };

/** The rows of a take that tell of the word. */
function rowsOf(ear: EarModel, { pcm, from, to }: Take, noise: boolean): Sound {
  // What the first row needs from before the word, though it was said right after another one.
  const lead = Math.max(0, Math.ceil((FIRST + STEP - BEGUN - from) * MIC_RATE)), all = new Int16Array(lead + pcm.length + 0.12 * MIC_RATE), roll = dice(11);
  let loud = 0, n = 0;
  for (let i = Math.floor(from * MIC_RATE); i < Math.min(pcm.length, to * MIC_RATE); i++) { loud += pcm[i] ** 2; n++; }
  const under = noise ? Math.sqrt(loud / Math.max(1, n)) * 0.25 : 12;
  let near = 0;
  for (let i = 0; i < all.length; i++) {
    // A soft hiss, 12 dB under the voice: the sum of two throws, and a part of the last one.
    near = near * 0.6 + (roll() + roll()) * 0.98;
    all[i] = Math.max(-32768, Math.min(32767, Math.round((i >= lead && i - lead < pcm.length ? pcm[i - lead] : 0) + near * under)));
  }
  const rows = new Listener(ear).push(all).filter((_, i) => { const at = FIRST + i * STEP - lead / MIC_RATE; return at >= from + BEGUN && at <= to + ENDED; });
  const data = new Float32Array(rows.length * WIDE);
  rows.forEach((r, i) => data.set(r, i * WIDE));
  return { rows: rows.length, data };
}
export const taughtBy = (ear: EarModel, take: Take): Taught => [rowsOf(ear, take, false), rowsOf(ear, take, true)];

function nearest(t: Taught, u: Sound): number {
  const m = new Matcher([t]);
  let best = Infinity;
  for (let r = 0; r < u.rows; r++) best = Math.min(best, m.push(u.data.subarray(r * WIDE, (r + 1) * WIDE)));
  return best;
}

/** Can this one be kept beside those that were said before? */
export function fits(before: Taught[], next: Taught, take: Take): "yes" | "short" | "long" | "unlike" {
  const s = take.to - take.from;
  if (s < SHORTEST || next[0].rows < 2) return "short";
  if (s > LONGEST) return "long";
  return before.every((b) => (nearest(b, next[0]) + nearest(next, b[0])) / 2 <= UNLIKE) ? "yes" : "unlike";
}

/** `ordinary`: `ordinary.bin`, people reading aloud, as rows of whole numbers. How near they ever come to this name is where the limit begins. */
export function learn(takes: Taught[], ordinary: Int8Array): WakeModel {
  const m = new Matcher(takes), row = new Float32Array(WIDE), near: number[] = [];
  for (let r = 0, best = Infinity; (r + 1) * WIDE <= ordinary.length; r++) {
    for (let i = 0; i < WIDE; i++) row[i] = ordinary[r * WIDE + i] / 230;
    best = Math.min(best, m.push(row));
    if (r % APART === APART - 1) { near.push(best); best = Infinity; }
  }
  near.sort((a, b) => a - b);
  return { takes, limit: PART * (near[NEAREST] ?? 0.55) };
}

// ── Listening for it ──────────────────────────────────────────────────────────────────────────────────────────────

/** Before the first sound, and after the last one, in pieces of 40 ms. */
const HELD = 13, STAYS = 16;

/** The microphone's pieces in, "that was the name" out. In a quiet room nothing is worked out at all: a phone lying on the table stays cool. */
export class Wake {
  private floor = 0.004;
  private quiet = STAYS;
  private held: Int16Array[] = [];
  private listener: Listener | null = null;
  private matcher: Matcher | null = null;
  constructor(private readonly ear: EarModel, private readonly model: WakeModel) {}

  push(piece: Int16Array): boolean {
    const level = loudness(piece);
    this.quiet = level > Math.max(0.0022, this.floor * 1.4) ? 0 : this.quiet + 1;
    // A fan becomes the room's own quiet within some seconds; somebody who goes on speaking does not.
    this.floor += (level - this.floor) * (level < this.floor ? 0.25 : 0.005);
    if (this.quiet >= STAYS) {
      this.listener = this.matcher = null;
      this.held.push(piece);
      if (this.held.length > HELD) this.held.shift();
      return false;
    }
    let heard = false;
    if (!this.listener) { this.listener = new Listener(this.ear); this.matcher = new Matcher(this.model.takes); }
    for (const p of [...this.held, piece]) for (const row of this.listener.push(p)) if (this.matcher!.push(row) <= this.model.limit) heard = true;
    this.held = [];
    return heard;
  }
}

// ── Kept on the phone ─────────────────────────────────────────────────────────────────────────────────────────────

const ONE = 230;
/** Whole numbers of one byte are exact enough, and a name takes some 10 KB. */
export const packed = (m: WakeModel): string => JSON.stringify({ v: 2, limit: m.limit, takes: m.takes.map((t) => t.map((s) => btoa(String.fromCharCode(...Uint8Array.from(s.data, (v) => Math.max(0, Math.min(255, Math.round(v * ONE) + 128))))))) });
export function unpacked(text: string): WakeModel | null {
  try {
    const { v, limit, takes } = JSON.parse(text) as { v: unknown; limit: unknown; takes: unknown };
    if (v !== 2 || typeof limit !== "number" || !(limit > 0 && limit < 0.8) || !Array.isArray(takes) || takes.length < 3) return null;
    const all = takes.map((t: string[]) => t.map((s): Sound => { const raw = atob(s); return { rows: raw.length / WIDE, data: Float32Array.from(raw, (c) => (c.charCodeAt(0) - 128) / ONE) }; }));
    return all.every((t) => t.length > 0 && t.every((s) => Number.isInteger(s.rows) && s.rows > 1 && s.rows < 60)) ? { takes: all, limit } : null;
  } catch { return null; }
}
