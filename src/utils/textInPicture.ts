/**
 * Where the lines of text stand in a photo, and what they say: the arithmetic around the two small networks of PP-OCRv5 (PaddleOCR, Apache-2.0) that
 * run on the phone (`services/textReader.worker`). One network marks where there is writing, the other reads one straightened line. Pure (numbers in,
 * numbers out), so it is measured and tested without a browser.
 */

/** Four numbers a point: red, green, blue, and one that is not looked at. */
export interface Raster { data: Uint8ClampedArray | Uint8Array; w: number; h: number }
/** A leaning rectangle: its middle, the way its long side goes (unit), half its length and half its height. */
export interface Slab { cx: number; cy: number; ux: number; uy: number; half: number; tall: number }
export interface ReadLine extends Slab {
  text: string;
  /** How certain the least certain letter is, and all of them together: 0 to 1. */
  least: number; sure: number;
  /** For each letter of `text`: how far along the line it stands, 0 to 1, and how certain it is. */
  at: number[]; each: number[];
}

// ── The photo turned and made small ───────────────────────────────────────────────

export function quarterTurn({ data, w, h }: Raster, quarters: 0 | 1 | 2 | 3): Raster {
  if (!quarters) return { data, w, h };
  const from = new Uint32Array(data.buffer, data.byteOffset, w * h), W = quarters === 2 ? w : h, H = quarters === 2 ? h : w, to = new Uint32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = quarters === 1 ? h - 1 - y : quarters === 2 ? w - 1 - x : y, Y = quarters === 1 ? x : quarters === 2 ? h - 1 - y : w - 1 - x;
    to[Y * W + X] = from[y * w + x];
  }
  return { data: new Uint8ClampedArray(to.buffer), w: W, h: H };
}

const MEAN = [0.485, 0.456, 0.406], SPREAD = [0.229, 0.224, 0.225];
/** What the finder wants: the long side at most `side`, both sides a multiple of 32, blue first. Each point is the mean of those it stands for. */
export function forFinder({ data, w, h }: Raster, side: number): { input: Float32Array; w: number; h: number } {
  const by = Math.min(1, side / Math.max(w, h)), W = Math.max(32, Math.round((w * by) / 32) * 32), H = Math.max(32, Math.round((h * by) / 32) * 32);
  const input = new Float32Array(3 * W * H), fx = w / W, fy = h / H;
  for (let Y = 0; Y < H; Y++) {
    const y0 = Math.min(h - 1, Math.floor(Y * fy)), y1 = Math.min(h, Math.max(y0 + 1, Math.round((Y + 1) * fy)));
    for (let X = 0; X < W; X++) {
      const x0 = Math.min(w - 1, Math.floor(X * fx)), x1 = Math.min(w, Math.max(x0 + 1, Math.round((X + 1) * fx)));
      let r = 0, g = 0, b = 0;
      for (let y = y0; y < y1; y++) for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      const n = (y1 - y0) * (x1 - x0) * 255, at = Y * W + X;
      input[at] = (b / n - MEAN[0]) / SPREAD[0]; input[at + W * H] = (g / n - MEAN[1]) / SPREAD[1]; input[at + 2 * W * H] = (r / n - MEAN[2]) / SPREAD[2];
    }
  }
  return { input, w: W, h: H };
}

// ── Where there is writing ────────────────────────────────────────────────────────

type P = [number, number];
function hullOf(points: P[]): P[] {
  const p = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P[]) => { const out: P[] = []; for (const q of list) { while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
  return [...half(p), ...half([...p].reverse())];
}
/** The smallest rectangle around them, lying as they lie. */
function slabOf(hull: P[]): Slab {
  let best: Slab | null = null, area = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!long) continue;
    const ux = (b[0] - a[0]) / long, uy = (b[1] - a[1]) / long;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const [x, y] of hull) { const s = x * ux + y * uy, t = y * ux - x * uy; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    if ((s1 - s0) * (t1 - t0) < area) {
      area = (s1 - s0) * (t1 - t0);
      const s = (s0 + s1) / 2, t = (t0 + t1) / 2;
      best = { cx: s * ux - t * uy, cy: s * uy + t * ux, ux, uy, half: (s1 - s0) / 2, tall: (t1 - t0) / 2 };
    }
  }
  return best ?? { cx: hull[0][0], cy: hull[0][1], ux: 1, uy: 0, half: 0, tall: 0 };
}
/** The way it is read goes to the right (or, in a photo held sideways, down). */
function upright(s: Slab): Slab {
  let { ux, uy, half, tall } = s;
  if (Math.abs(ux) < Math.SQRT1_2) { [ux, uy] = [uy, -ux]; [half, tall] = [tall, half]; }
  if (ux < 0) { ux = -ux; uy = -uy; }
  return { ...s, ux, uy, half, tall };
}

/** The finder's answer (how likely each point is writing) → a slab for each line, in the points of the photo itself. */
export function slabsIn(map: ArrayLike<number>, w: number, h: number, photo: { w: number; h: number }): Slab[] {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out: Slab[] = [], fx = photo.w / w, fy = photo.h / h;
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || map[start] <= 0.3) continue;
    let top = 0, count = 0, sum = 0;
    const edge: P[] = [];
    stack[top++] = start; seen[start] = 1;
    while (top) {
      const at = stack[--top], x = at % w, y = (at - x) / w;
      count++; sum += map[at];
      let inner = 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (map[n] <= 0.3) continue;
        inner++;
        if (!seen[n]) { seen[n] = 1; stack[top++] = n; }
      }
      // The corners of the point, not its middle: one row of points has a height too.
      if (inner < 4) edge.push([x * fx, y * fy], [(x + 1) * fx, y * fy], [x * fx, (y + 1) * fy], [(x + 1) * fx, (y + 1) * fy]);
    }
    if (count < 12 || sum / count < 0.55) continue;
    const s = upright(slabOf(hullOf(edge)));
    if (Math.min(s.half, s.tall) * 2 < 3) continue;
    // The network marks the inside of a line only; it is let out by what it was drawn in when it learned.
    const more = (s.half * 2 * s.tall * 2 * 1.6) / (4 * (s.half + s.tall));
    out.push({ ...s, half: s.half + more, tall: s.tall + more });
  }
  return out;
}

// ── One line, straightened ────────────────────────────────────────────────────────

export const LINE_TALL = 48;
/** The line lying flat, 48 points high, for the reader. `room`: a little more or less of what is around it, for a second look. */
export function forReader({ data, w, h }: Raster, s: Slab, room = 1): { input: Float32Array; w: number; used: number } {
  // Letters standing on their side: read downwards.
  const side = s.tall > s.half * 1.5, ux = side ? -s.uy : s.ux, uy = side ? s.ux : s.uy, half = (side ? s.tall : s.half) + (room - 1) * s.tall, tall = (side ? s.half : s.tall) * room;
  const used = Math.max(8, Math.min(2400, Math.round((LINE_TALL * half) / Math.max(1, tall)))), W = Math.max(320, used), size = LINE_TALL * W, input = new Float32Array(3 * size);
  const step = (tall * 2) / LINE_TALL, along = (half * 2) / used, n = Math.max(1, Math.min(4, Math.round(step)));
  for (let Y = 0; Y < LINE_TALL; Y++) for (let X = 0; X < used; X++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = (X + (i + 0.5) / n) * along - half, c = (Y + (j + 0.5) / n) * step - tall;
      const x = Math.min(w - 1.001, Math.max(0, s.cx + a * ux - c * uy - 0.5)), y = Math.min(h - 1.001, Math.max(0, s.cy + a * uy + c * ux - 0.5));
      const x0 = x | 0, y0 = y | 0, px = x - x0, py = y - y0, at = (y0 * w + x0) * 4, below = at + (y0 + 1 < h ? w * 4 : 0), next = x0 + 1 < w ? 4 : 0;
      const a0 = (1 - px) * (1 - py), a1 = px * (1 - py), a2 = (1 - px) * py, a3 = px * py;
      r += data[at] * a0 + data[at + next] * a1 + data[below] * a2 + data[below + next] * a3;
      g += data[at + 1] * a0 + data[at + next + 1] * a1 + data[below + 1] * a2 + data[below + next + 1] * a3;
      b += data[at + 2] * a0 + data[at + next + 2] * a1 + data[below + 2] * a2 + data[below + next + 2] * a3;
    }
    const at = Y * W + X, d = n * n * 127.5;
    input[at] = b / d - 1; input[at + size] = g / d - 1; input[at + 2 * size] = r / d - 1;
  }
  return { input, w: W, used };
}

/** The reader's answer: for each narrow strip of the line, how likely each letter is. The same letter in neighbouring strips is one; "nothing" parts two. */
export function lettersIn(out: ArrayLike<number>, strips: number, kinds: number, alphabet: string[], shown: number): Pick<ReadLine, "text" | "least" | "sure" | "at" | "each"> {
  let text = "", last = 0;
  const at: number[] = [], each: number[] = [];
  for (let t = 0; t < strips; t++) {
    let best = 0, p = -Infinity;
    for (let k = 0, i = t * kinds; k < kinds; k++, i++) if (out[i] > p) { p = out[i]; best = k; }
    if (best && best !== last) { const c = alphabet[best - 1] ?? " "; text += c; for (let i = 0; i < c.length; i++) { at.push(Math.min(1, (t + 0.5) / strips / shown)); each.push(p); } } else if (best && p > each[each.length - 1]) each[each.length - 1] = p;
    last = best;
  }
  return { text, at, each, least: each.length ? Math.min(...each) : 0, sure: each.length ? each.reduce((a, b) => a + b, 0) / each.length : 0 };
}

// ── The whole page ────────────────────────────────────────────────────────────────

/** The two networks, wherever they run. */
export interface Networks {
  find: (input: Float32Array, w: number, h: number) => Promise<ArrayLike<number>>;
  read: (input: Float32Array, w: number) => Promise<{ data: ArrayLike<number>; strips: number; kinds: number }>;
  /** How many lines can be read side by side just now. */
  lanes?: () => number;
}
export interface ReadPage { lines: ReadLine[]; /** Quarters to the right by which the photo was turned to stand upright. */ quarters: 0 | 1 | 2 | 3 }

const FINDS = 960;
/** The slab where it is after the photo was turned. */
export function turnSlab(s: Slab, quarters: 0 | 1 | 2 | 3, w: number, h: number): Slab {
  if (!quarters) return s;
  const [cx, cy, ux, uy] = quarters === 1 ? [h - s.cy, s.cx, -s.uy, s.ux] : quarters === 2 ? [w - s.cx, h - s.cy, -s.ux, -s.uy] : [s.cy, w - s.cx, s.uy, -s.ux];
  return upright({ ...s, cx, cy, ux, uy });
}
const plain = (t: string): string => t.replace(/\s/g, "");
/** Read twice, and not the same: the letters between what both have at the start and what both have at the end count as not read. */
function doubted<T extends { text: string; each: number[]; least: number }>(got: T, other: string): T {
  const a = got.text, most = Math.min(a.length, other.length);
  let from = 0, to = 0;
  while (from < most && a[from] === other[from]) from++;
  while (to < most - from && a[a.length - 1 - to] === other[other.length - 1 - to]) to++;
  // One letter more or less in the other reading: the two beside the gap are in doubt.
  const x = Math.min(from, a.length - 1), y = Math.max(x, a.length - 1 - to), gap = a.length - to <= from;
  return { ...got, least: 0, each: got.each.map((e, i) => (i >= (gap ? x - 1 : x) && i <= y ? 0 : e)) };
}

/**
 * Finds the lines, sees which way up the photo is, and reads them. What has a number in it is read twice, cut out a little differently: only a number that
 * reads the same both times counts as read (`least` is 0 where it did not). `tell`: how far it is, and what was read.
 */
export async function readPage(pic: Raster, nets: Networks, alphabet: string[], tell?: (line: ReadLine, done: number, of: number, quarters: ReadPage["quarters"]) => void, gone?: () => boolean): Promise<ReadPage> {
  const find = async (p: Raster) => { const f = forFinder(p, FINDS); return slabsIn(await nets.find(f.input, f.w, f.h), f.w, f.h, p); };
  const read = async (p: Raster, s: Slab, room = 1) => { const c = forReader(p, s, room), o = await nets.read(c.input, c.w); return lettersIn(o.data, o.strips, o.kinds, alphabet, c.used / c.w); };
  let slabs = await find(pic), page = pic, quarters: 0 | 1 | 2 | 3 = 0;
  if (!slabs.length || gone?.()) return { lines: [], quarters };

  // Which way up? A few long lines are read both ways round; the right way they are words.
  const long = (s: Slab) => Math.max(s.half, s.tall), on = slabs.reduce((n, s) => n + (s.tall > s.half * 1.5 ? long(s) : s.half > s.tall * 1.5 ? -long(s) : 0), 0) > 0;
  const probes = slabs.filter((s) => (s.tall > s.half) === on && long(s) > Math.min(s.half, s.tall) * 3).sort((a, b) => long(b) * Math.min(b.half, b.tall) - long(a) * Math.min(a.half, a.tall)).slice(0, 4);
  const score = async (flip: boolean) => { let n = 0; for (const s of probes) { const r = await read(pic, flip ? { ...s, ux: -s.ux, uy: -s.uy } : s); n += r.sure * r.sure * (r.text.length > 2 ? 1 : 0.5); } return n / Math.max(1, probes.length); };
  const first = await score(false);
  const flipped = first < 0.93 && (await score(true)) > first;
  quarters = on ? (flipped ? 1 : 3) : flipped ? 2 : 0;
  if (quarters) { page = quarterTurn(pic, quarters); slabs = slabs.map((s) => turnSlab(s, quarters, pic.w, pic.h)); }

  // A small card on a big table: looked at again from near.
  const x0 = Math.max(0, Math.min(...slabs.map((s) => s.cx - s.half)) - 30), x1 = Math.min(page.w, Math.max(...slabs.map((s) => s.cx + s.half)) + 30), y0 = Math.max(0, Math.min(...slabs.map((s) => s.cy - s.tall)) - 30), y1 = Math.min(page.h, Math.max(...slabs.map((s) => s.cy + s.tall)) + 30);
  const near = Math.max(page.w, page.h) / Math.max(x1 - x0, y1 - y0, FINDS);
  if (near > 1.25 && slabs.length > 2 && !gone?.()) {
    const X = Math.floor(x0), Y = Math.floor(y0), w = Math.floor(x1) - X, h = Math.floor(y1) - Y, data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) data.set(page.data.subarray(((Y + y) * page.w + X) * 4, ((Y + y) * page.w + X + w) * 4), y * w * 4);
    const again = (await find({ data, w, h })).map((s) => ({ ...s, cx: s.cx + X, cy: s.cy + Y }));
    if (again.length >= slabs.length) slabs = again;
  }

  slabs = slabs.filter((s) => s.half > s.tall * 0.4).sort((a, b) => a.cy - b.cy).slice(0, 90);
  const found: (ReadLine | null)[] = slabs.map(() => null);
  let next = 0, done = 0;
  const lane = async () => { for (let i = next++; i < slabs.length && !gone?.(); i = next++) {
    const s = slabs[i];
    let got = await read(page, s);
    if (/\d{3}/.test(got.text) || got.least < 0.6) {
      const once = got, twice = await read(page, s, 1.14), same = plain(twice.text) === plain(got.text);
      if (twice.sure > got.sure + (same ? 0 : 0.01)) got = twice;
      if (!same) got = doubted(got, got === twice ? once.text : twice.text);
    }
    done++;
    if (!got.text.trim()) continue;
    const line = found[i] = { ...s, ...got };
    tell?.(line, done, slabs.length, quarters);
  } };
  await Promise.all(Array.from({ length: Math.max(1, nets.lanes?.() ?? 1) }, lane));
  return { lines: found.filter((l): l is ReadLine => !!l), quarters };
}
