/**
 * ── Sound as numbers, for talking with Nidhi (2026-12-23) ──
 *
 * The microphone gives 44,100 or 48,000 numbers a second between −1 and 1; the voice service takes 16,000 whole ones, and sends 24,000 back. What is
 * here turns one into the other, measures how loud a piece is, writes a recording as a file every phone plays (WAV), and keeps her own voice,
 * coming out of the loudspeaker into the microphone, from being taken for the person's. Pure: no audio objects, so all of it is tested.
 */

/** What goes to the service, and what is kept as the recording. */
export const MIC_RATE = 16_000;
export const VOICE_RATE = 24_000;
/** 40 ms: small enough not to be waited for, big enough not to flood the line. */
export const PIECE = MIC_RATE / 25;

/** One low-pass step; two in a row take away what 16,000 numbers a second cannot hold (it would come back as a hiss). */
class LowPass {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  private readonly b0: number; private readonly b1: number; private readonly a1: number; private readonly a2: number;
  constructor(rate: number, cut: number, q: number) {
    const w = (2 * Math.PI * cut) / rate, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
    this.b1 = (1 - Math.cos(w)) / a0; this.b0 = this.b1 / 2;
    this.a1 = (-2 * Math.cos(w)) / a0; this.a2 = (1 - alpha) / a0;
  }
  next(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b0 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

/** The microphone's numbers → 16,000 a second, in pieces of 40 ms. One for each recording: it remembers where the last block ended. */
export class MicStream {
  private readonly step: number;
  private readonly filters: LowPass[];
  private at = 0;
  private last = 0;
  private piece = new Int16Array(PIECE);
  private filled = 0;
  constructor(rate: number) {
    this.step = rate / MIC_RATE;
    this.filters = rate > MIC_RATE * 1.05 ? [new LowPass(rate, 7200, 0.541), new LowPass(rate, 7200, 1.307)] : [];
  }
  push(block: Float32Array): Int16Array[] {
    const out: Int16Array[] = [];
    // `at`: where the next number is taken, counted from the last one of the block before (which is −1).
    for (let i = 0; i < block.length; i++) {
      let x = block[i];
      for (const f of this.filters) x = f.next(x);
      while (this.at <= i) {
        const part = this.at - (i - 1);
        const v = this.last + (x - this.last) * part;
        this.piece[this.filled++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
        if (this.filled === PIECE) { out.push(this.piece); this.piece = new Int16Array(PIECE); this.filled = 0; }
        this.at += this.step;
      }
      this.last = x;
    }
    this.at -= block.length;
    return out;
  }
}

/** How loud a piece is, 0 to 1 (root mean square). Speech into a phone is about 0.03 to 0.2; a quiet room under 0.005. */
export function loudness(piece: Int16Array): number {
  let sum = 0;
  for (let i = 0; i < piece.length; i++) sum += (piece[i] / 32768) ** 2;
  return piece.length ? Math.sqrt(sum / piece.length) : 0;
}

export function join(pieces: Int16Array[]): Int16Array {
  const all = new Int16Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) { all.set(p, at); at += p.length; }
  return all;
}

const bytesOf = (pcm: Int16Array): Uint8Array => new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);

export function toBase64(data: Int16Array | Uint8Array): string {
  const bytes = data instanceof Int16Array ? bytesOf(data) : data;
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export function fromBase64(text: string): Int16Array {
  const raw = atob(text), bytes = new Uint8Array(raw.length & ~1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** A recording as a file: plain WAV, the one kind that both an iPhone and an Android play and Google reads. */
export function wavOf(pcm: Int16Array, rate = MIC_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.byteLength), view = new DataView(out.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text(0, "RIFF"); view.setUint32(4, 36 + pcm.byteLength, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, pcm.byteLength, true);
  out.set(bytesOf(pcm), 44);
  return out;
}

/** The quiet before and after what was said is cut off (a little of it stays). Null: nobody said anything. */
export function trimQuiet(pcm: Int16Array, room = 6): Int16Array | null {
  const count = Math.floor(pcm.length / PIECE);
  const levels = Array.from({ length: count }, (_, i) => loudness(pcm.subarray(i * PIECE, (i + 1) * PIECE)));
  // Never higher than quiet speech: one bang (the phone put down, a horn) must not make the words before it count as silence.
  const loud = Math.min(0.02, Math.max(0.012, Math.max(0, ...levels) * 0.12));
  const first = levels.findIndex((l) => l >= loud);
  if (first < 0) return null;
  let last = count - 1;
  while (last > first && levels[last] < loud) last--;
  return pcm.slice(Math.max(0, first - room) * PIECE, Math.min(count, last + 1 + room) * PIECE);
}

const SILENCE = new Int16Array(PIECE);

/**
 * While she is speaking, what the microphone hears is mostly she herself. The phone takes most of that away (echo cancellation), and what is left is
 * quieter than a person who speaks up. So while her voice sounds, silence is sent, until somebody is clearly louder than what is left of her for
 * three pieces in a row (120 ms); then what they said from its beginning goes out, and she can be interrupted in the middle of a word.
 */
export class EchoGate {
  private floor = 0.006;
  private loud = 0;
  private open = false;
  private quiet = 0;
  private held: Int16Array[] = [];
  /** `hers`: her voice is sounding now (or did a moment ago). Returns the pieces to send, in order; as many come out as go in, on average. */
  push(piece: Int16Array, hers: boolean): { send: Int16Array[]; spoke: boolean } {
    if (!hers) { this.held = []; this.loud = 0; this.open = false; return { send: [piece], spoke: false }; }
    const level = loudness(piece);
    if (this.open) {
      this.quiet = level < Math.max(0.012, this.floor * 1.5) ? this.quiet + 1 : 0;
      if (this.quiet > 15) this.open = false;
      return { send: [piece], spoke: true };
    }
    const enough = Math.max(0.022, this.floor * 3);
    this.held.push(piece);
    if (this.held.length > 7) this.held.shift();
    if (level > enough) {
      if (++this.loud >= 3) {
        const send = this.held;
        this.held = []; this.loud = 0; this.quiet = 0; this.open = true;
        return { send, spoke: true };
      }
    } else {
      this.loud = 0;
      // What is left of her voice on this phone, in this room: learned as she speaks.
      this.floor += (level - this.floor) * (level > this.floor ? 0.12 : 0.03);
    }
    return { send: [SILENCE], spoke: false };
  }
}

/** A recording as a line of bars for the eye: one letter each, "a" (quiet) to "z" (loud). */
export function waveOf(pcm: Int16Array, bars = 40): string {
  const size = pcm.length / bars, tops: number[] = [];
  for (let b = 0; b < bars; b++) {
    let sum = 0, n = 0;
    for (let i = Math.floor(b * size); i < Math.floor((b + 1) * size); i += 4) { sum += Math.abs(pcm[i]); n++; }
    tops.push(n ? sum / n : 0);
  }
  const most = Math.max(1, ...tops);
  return tops.map((t) => String.fromCharCode(97 + Math.round(Math.sqrt(t / most) * 25))).join("");
}
