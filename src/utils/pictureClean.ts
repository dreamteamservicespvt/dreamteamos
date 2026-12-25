/**
 * A photo made easy to read, before the reader on the phone gets it: the shadow of a hand and the pattern of a card go, the letters become dark on
 * white, whichever way round they were printed. Pure (numbers in, numbers out), so it can be measured without a browser.
 */

/** Each point against its surroundings: how much darker (or, `light` = light letters on a dark card, lighter) it is than the paper around it. */
export function cleanGray(gray: Uint8Array | Uint8ClampedArray, w: number, h: number, light = false): Uint8Array {
  const sum = new Float64Array((w + 1) * (h + 1)), square = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0, rowSq = 0;
    for (let x = 0; x < w; x++) {
      const v = gray[y * w + x]; row += v; rowSq += v * v;
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
      square[(y + 1) * (w + 1) + x + 1] = square[y * (w + 1) + x + 1] + rowSq;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 45)), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), n = (y1 - y0) * (x1 - x0);
      const at = (t: Float64Array) => t[y1 * (w + 1) + x1] - t[y0 * (w + 1) + x1] - t[y1 * (w + 1) + x0] + t[y0 * (w + 1) + x0];
      const mean = at(sum) / n, spread = Math.sqrt(Math.max(0, at(square) / n - mean * mean));
      const off = (light ? gray[y * w + x] - mean : mean - gray[y * w + x]) / Math.max(12, spread);
      // 0.1 of the spread is still paper; from 1.2 on it is ink.
      out[y * w + x] = Math.round(255 * (1 - Math.min(1, Math.max(0, (off - 0.1) / 1.1))));
    }
  }
  return out;
}
