/**
 * ── What her mouth does while a sound is heard (2026-12-23, owner: "she is talking but no lip-sync") ──
 *
 * Nobody tells us which letter Nidhi is saying: not in a talk (Google sends only sound) and not in her recordings. A mouth can be read out of the sound
 * itself: how far it is open lies in the first formant (450 to 1,000 Hz: "aa" is loud there, "ee", "oo" and "m" are not), how wide it is in the part above
 * 1,800 Hz ("ee" is bright, "oo" and "oh" are dark), and lips that are closed (m, b, p) leave only a hum below 450 Hz. That is enough for lips that open, close,
 * round and spread with every syllable, in any language. Pure: samples in, one shape every 10 ms out.
 */

/** `open` 0 (closed) to 1 (wide open), `wide` -1 (round, "oo") to 1 (spread, "ee"). */
export interface MouthShape { open: number; wide: number }
/** Shapes in a second. */
export const MOUTH_RATE = 100;

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));

/** In place, a power of two long. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const turn = (-2 * Math.PI) / len, wr = Math.cos(turn), wi = Math.sin(turn), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * cr - im[k + half] * ci, xi = re[k + half] * ci + im[k + half] * cr;
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi;
        re[k] += xr; im[k] += xi;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = next;
      }
    }
  }
}

/**
 * One voice, heard piece by piece: a talk arrives in pieces of any length, and a syllable may lie across two of them. What is loud for this voice is
 * learned as it goes, so a soft voice opens her mouth as far as a loud one.
 */
export class MouthReader {
  private tail = new Float32Array(0);
  private rate = 0;
  private peak = -34;

  /** The shapes of this piece, one for each 10 ms of it. */
  read(samples: Float32Array, rate: number): MouthShape[] {
    if (rate !== this.rate) { this.tail = new Float32Array(0); this.rate = rate; }
    const hop = Math.round(rate / MOUTH_RATE), size = Math.round(rate * 0.026), before = size - hop;
    const all = new Float32Array(before + samples.length);
    all.set(this.tail.subarray(Math.max(0, this.tail.length - before)), Math.max(0, before - this.tail.length));
    all.set(samples, before);
    this.tail = all.slice(Math.max(0, all.length - before));
    let n = 256;
    while (n < size) n <<= 1;
    const re = new Float64Array(n), im = new Float64Array(n), bin = rate / n, out: MouthShape[] = [];
    const band = (from: number, to: number) => {
      let sum = 0;
      for (let k = Math.max(1, Math.round(from / bin)), end = Math.min(n / 2 - 1, Math.round(to / bin)); k <= end; k++) sum += re[k] * re[k] + im[k] * im[k];
      return Math.sqrt(sum) / size;
    };
    for (let at = 0; at + size <= all.length; at += hop) {
      re.fill(0); im.fill(0);
      for (let i = 0; i < size; i++) re[i] = all[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
      fft(re, im);
      const hum = band(120, 420), jaw = band(480, 1050), mid = band(1050, 1750), bright = band(1800, 3300), hiss = band(4200, 9000);
      const loud = 20 * Math.log10(Math.hypot(hum, jaw, mid, bright, hiss) + 1e-7);
      this.peak = Math.max(loud, this.peak - 0.03, -46);
      const power = clamp((loud - this.peak + 30) / 20);
      // "aa" and "eh" live in the middle, "ee", "oo" and "m" below it.
      const voiced = hum + jaw + 0.8 * mid, down = voiced > 0 ? (jaw + 0.8 * mid) / voiced : 0;
      let open = power * clamp((down - 0.07) / 0.45);
      let wide = clamp((bright / (bright + jaw + 0.6 * mid + 1e-9) - 0.2) / 0.16, -1, 1) * clamp(power * 1.6);
      // s, sh, ch: teeth together, lips a little apart.
      if (hiss > 1.1 * voiced && power > 0.12) { open = Math.max(open, 0.16); wide = Math.max(wide, 0.35); }
      out.push({ open, wide });
    }
    return out;
  }
  /** Something else is heard next: nothing of the last sound lies before it. */
  fresh(): void { this.tail = new Float32Array(0); }
}

/** The shape at `seconds` into a track: the middle of what lies around it, as lips are never as quick as a sound. */
export function shapeAt(track: readonly MouthShape[], seconds: number, around = 0.025): MouthShape {
  const from = Math.max(0, Math.round((seconds - around) * MOUTH_RATE)), to = Math.min(track.length - 1, Math.round((seconds + around) * MOUTH_RATE));
  let open = 0, wide = 0, n = 0;
  for (let i = from; i <= to; i++) { open += track[i].open; wide += track[i].wide; n++; }
  return n ? { open: open / n, wide: wide / n } : { open: 0, wide: 0 };
}
