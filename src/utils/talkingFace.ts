import type { MouthShape } from "@/utils/mouthShape";

/**
 * ── A face that speaks (2026-12-24, owner: "the lip-sync is not natural") ──
 *
 * Until now only her mouth was drawn over a quiet film: the lips moved in a face that stood still. People speak with all of it: jaw, cheeks, eyes, head.
 * So while she speaks she is made of real pictures of herself speaking. For what her voice needs (how far the mouth is open, how wide) the frames are chosen,
 * a stretch at a time, whose mouth does just that and whose head, eyes and lids go on from where they were; what is still missing, the mesh of her
 * face makes up (`talk.ts`). The sound of the footage itself is of no use: the films are not in time with it (measured: r = 0.4).
 *
 * Pure: shapes in, frames out.
 */

/** What is known of each picture. Lengths are in distances between her eyes. */
export interface Footage { n: number; film: ArrayLike<number>; open: Float32Array; wide: Float32Array; lid: Float32Array; /** Nose, eyes and brow: x, y one after the other, in pixels. */ pose: Float32Array; poses: number }

export const FACE_RATE = 24;
/** A mouth's rest, and how far a loud "aa", "ee" and "oo" go from it. */
export const REST = { open: 0.004, wide: 0.625 }, REACH = { open: 0.2, wide: 0.085 };
export const mouthOf = (s: MouthShape) => ({ open: REST.open + s.open * REACH.open, wide: REST.wide + s.wide * REACH.wide });

/** What each change costs. Weighed by looking at her in motion and by measuring (history 2026-12-24). */
export const WEIGH = { open: 1.3, wide: 0.45, shut: 6, cut: 5, pose: 0.16, mouth: 1.1, lid: 5, skip: 0.5, hold: 1.4, blink: 0.7, again: 5 };
const OPEN = 0.05, WIDE = 0.05, LID = 0.04;
/** Lids lower than this are a blink. Her footage has many of them: nobody blinks twice within so many pictures. */
export const SHUT = 0.07, AWAKE = 66;

/** What it costs to show picture `b` after picture `a`: nothing where she really went from one to the other. */
export function changes(f: Footage, w = WEIGH): Float32Array {
  const { n } = f, cost = new Float32Array(n * n);
  for (let a = 0; a < n; a++) {
    // Compared is what would have come next.
    const x = a + 1 < n && f.film[a + 1] === f.film[a] ? a + 1 : a;
    for (let b = 0; b < n; b++) {
      let far = 0;
      for (let k = 0; k < f.poses; k++) far += (f.pose[x * f.poses + k] - f.pose[b * f.poses + k]) ** 2;
      let c = w.cut + w.pose * Math.sqrt((2 * far) / f.poses) + w.mouth * (((f.open[x] - f.open[b]) / OPEN) ** 2 + 0.5 * ((f.wide[x] - f.wide[b]) / WIDE) ** 2) + w.lid * ((f.lid[x] - f.lid[b]) / LID) ** 2;
      if (f.film[a] === f.film[b]) c = b === a + 1 ? 0 : b === a + 2 ? Math.min(c, w.skip) : b === a ? Math.min(c, w.hold) : c;
      cost[a * n + b] = c;
    }
  }
  return cost;
}

/** How little picture `i` is what the voice asks for. */
function misfit(f: Footage, i: number, open: number, wide: number, w: typeof WEIGH, tired: boolean): number {
  const o = (f.open[i] - open) / OPEN, d = (f.wide[i] - wide) / WIDE;
  // Teeth and tongue cannot be drawn out of closed lips, and open ones that should be pressed together (m, b, p) are what everybody sees.
  const wrong = (open > 0.035 && f.open[i] < 0.02) || (open < 0.02 && f.open[i] > 0.045) ? w.shut : 0;
  return w.open * o * o + w.wide * d * d + wrong + (f.lid[i] < SHUT ? (tired ? w.again : w.blink) : 0);
}

/** The best way through her pictures for these shapes. `from`: the picture that is on now; `tired`: she has blinked a moment ago. */
export function way(f: Footage, cost: Float32Array, asked: readonly { open: number; wide: number }[], from: number | null, tired = false, w = WEIGH): number[] {
  const { n } = f, T = asked.length;
  if (!T) return [];
  let now = new Float32Array(n), next = new Float32Array(n);
  const back = new Int16Array(T * n);
  for (let i = 0; i < n; i++) now[i] = misfit(f, i, asked[0].open, asked[0].wide, w, tired) + (from === null ? 0 : cost[from * n + i]);
  for (let t = 1; t < T; t++) {
    next.fill(Infinity);
    const b = back.subarray(t * n, (t + 1) * n);
    for (let a = 0; a < n; a++) {
      const base = now[a], row = a * n;
      for (let i = 0; i < n; i++) { const c = base + cost[row + i]; if (c < next[i]) { next[i] = c; b[i] = a; } }
    }
    for (let i = 0; i < n; i++) next[i] += misfit(f, i, asked[t].open, asked[t].wide, w, tired);
    [now, next] = [next, now];
  }
  let at = 0;
  for (let i = 1; i < n; i++) if (now[i] < now[at]) at = i;
  const out = new Array<number>(T);
  for (let t = T - 1; t >= 0; t--) { out[t] = at; at = back[t * n + at]; }
  return out;
}

/** She really went from `a` to `b` (one picture may be left out, or stand twice). */
export const runsOn = (f: Footage, a: number, b: number): boolean => f.film[a] === f.film[b] && b >= a && b - a <= 2;
