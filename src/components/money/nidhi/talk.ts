import { AWAKE, FACE_RATE, SHUT, changes, mouthOf, runsOn, way, type Footage } from "@/utils/talkingFace";
import type { MouthShape } from "@/utils/mouthShape";

/**
 * Nidhi while she speaks (`utils/talkingFace` says why and chooses the pictures). Here they are fetched, unpacked a moment before they are needed, and drawn.
 * Where one stretch of her footage ends and another begins, one face is bent into the other over four pictures: every point of it moves while the picture
 * changes, so nothing is seen twice. `talk.bin` holds the pictures, `talk.json` the 478 points of each and how her cheeks and jaw go with her mouth.
 */
/** Kept for ever by phones, in a place of its own (`money-sw.js`): a changed pack gets folder `2`. */
const HOME = "/dts-money/talk/1";
/** Pictures that are settled ahead of the one that is seen, and how far beyond them the way is looked for. */
const SETTLED = 5, SIGHT = 13, KEPT = 26;

interface Numbers { s: number; d: string }
interface Known { n: number; size: [number, number]; film: number[]; length: number[]; points: number; comps: number; mean: Numbers; base: Numbers; at: Numbers; go: Numbers; mouth: Numbers; lid: Numbers; hair: number[]; hairAt: Numbers; edge: Numbers; tri: string }
interface Pack { known: Known; pictures: Blob; starts: number[]; footage: Footage; cost: Float32Array; mean: Float32Array; base: Float32Array; at: Float32Array; go: Float32Array; hair: Float32Array; edge: Float32Array; tri: Uint16Array }

const bytes = (text: string): ArrayBuffer => { const s = atob(text), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };
const numbers = (n: Numbers): Float32Array => Float32Array.from(new Int16Array(bytes(n.d)), (v) => v / n.s);
/** Nose, the outer corners of the eyes, the root of the nose. */
const HEAD = [1, 33, 263, 168];

let pack: Promise<Pack> | null = null;
/** Once for the page; what did not come is asked for again the next time. */
export function talkPack(): Promise<Pack> {
  pack ??= (async () => {
    const [known, pictures] = await Promise.all([
      fetch(`${HOME}/talk.json`).then((r) => { if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "")) throw new Error("no talk"); return r.json() as Promise<Known>; }),
      fetch(`${HOME}/talk.bin`).then((r) => { if (!r.ok || /html/.test(r.headers.get("content-type") ?? "")) throw new Error("no talk"); return r.blob(); }),
    ]);
    const starts: number[] = [];
    let sum = 0;
    for (const l of known.length) { starts.push(sum); sum += l; }
    if (pictures.size !== sum) throw new Error("no talk");
    const mean = numbers(known.mean), base = numbers(known.base), at = numbers(known.at), mouth = numbers(known.mouth), n = known.n, wide = known.points * 2;
    const pose = new Float32Array(n * HEAD.length * 2);
    for (let f = 0; f < n; f++) HEAD.forEach((p, j) => { for (const c of [0, 1]) { let v = mean[p * 2 + c]; for (let k = 0; k < known.comps; k++) v += at[f * known.comps + k] * base[k * wide + p * 2 + c]; pose[(f * HEAD.length + j) * 2 + c] = v; } });
    const footage: Footage = { n, film: known.film, open: mouth.filter((_, i) => i % 2 === 0), wide: mouth.filter((_, i) => i % 2 === 1), lid: numbers(known.lid), pose, poses: HEAD.length * 2 };
    return { known, pictures, starts, footage, cost: changes(footage), mean, base, at, go: numbers(known.go), hair: numbers(known.hairAt), edge: numbers(known.edge), tri: new Uint16Array(bytes(known.tri)) };
  })();
  pack.catch(() => { pack = null; });
  return pack;
}

const VERTEX = "attribute vec2 p,a,b;varying vec2 A,B;void main(){gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);A=a;B=b;}";
const COLOUR = "precision mediump float;varying vec2 A,B;uniform sampler2D s,t;uniform float w;void main(){gl_FragColor=vec4(mix(texture2D(s,A).rgb,texture2D(t,B).rgb,w),1.);}";
const FILM = { w: 720, h: 1088 };
const smooth = (v: number) => v * v * (3 - 2 * v);

export interface Talker {
  /** `clock`: seconds of the sound as it is heard; `shape`: her mouth at any second of it, also of what is still to come. `leave`: 0 while she speaks, to 1 as she comes to rest. */
  draw(clock: number, shape: (at: number) => MouthShape, leave: number): boolean;
  /** She begins anew: from the pose in which all her films begin. */
  begin(): void;
  /** The phone took the drawing away (it was in the back for long): a new one is needed. */
  lost(): boolean;
  close(): void;
}

/** Null where this cannot be drawn (no WebGL, the pictures did not come). */
export async function talkOn(canvas: HTMLCanvasElement): Promise<Talker | null> {
  if (typeof WebGLRenderingContext === "undefined" || typeof createImageBitmap === "undefined") return null;
  try {
    const { known, pictures, starts, footage, cost, mean, base, at, go, hair, edge, tri } = await talkPack();
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return null;
    const program = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, COLOUR]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    /** Which picture each of the two holds. */
    const holds = [-1, -1], textures = [0, 1].map((unit) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      return texture;
    });
    gl.uniform1i(gl.getUniformLocation(program, "s"), 0); gl.uniform1i(gl.getUniformLocation(program, "t"), 1);
    const share = gl.getUniformLocation(program, "w");
    const face = known.points, all = face + hair.length / 2 + edge.length / 2, data = new Float32Array(all * 6);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    ["p", "a", "b"].forEach((name, i) => { const a = gl.getAttribLocation(program, name); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 24, i * 8); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tri, gl.STATIC_DRAW);

    let lost = false, closed = false;
    const gone = () => { lost = true; canvas.style.visibility = "hidden"; };
    canvas.addEventListener("webglcontextlost", gone);

    // ── The pictures: unpacked by the browser beside the page, a moment before they are seen ──
    const have = new Map<number, ImageBitmap>(), coming = new Set<number>();
    const fetchPicture = (i: number) => {
      const was = have.get(i);
      if (was) { have.delete(i); have.set(i, was); return; }
      if (coming.has(i) || closed) return;
      coming.add(i);
      void createImageBitmap(pictures.slice(starts[i], starts[i] + known.length[i], "image/webp"), { colorSpaceConversion: "none" }).catch(() => createImageBitmap(pictures.slice(starts[i], starts[i] + known.length[i], "image/webp"))).then((b) => {
        if (closed) { b.close(); return; }
        have.set(i, b);
        for (const [k, old] of have) { if (have.size <= KEPT) break; have.delete(k); old.close(); }
      }).catch(() => undefined).finally(() => coming.delete(i));
    };
    const put = (unit: number, i: number): boolean => {
      if (holds[unit] === i) return true;
      const b = have.get(i);
      if (!b) return false;
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, b);
      holds[unit] = i;
      return true;
    };

    // ── The points of a picture ──
    const points = [new Float32Array(all * 2), new Float32Array(all * 2)], of = [-1, -1];
    const place = (unit: number, i: number) => {
      if (of[unit] === i) return;
      of[unit] = i;
      const p = points[unit], wide = face * 2;
      p.set(mean, 0);
      for (let k = 0; k < known.comps; k++) { const v = at[i * known.comps + k]; for (let j = 0, o = k * wide; j < wide; j++) p[j] += v * base[o + j]; }
      // Her hair goes along with her face, the edge of the picture stands still.
      known.hair.forEach((h, j) => { for (const c of [0, 1]) p[(face + j) * 2 + c] = hair[j * 2 + c] + 0.6 * (p[h * 2 + c] - mean[h * 2 + c]); });
      p.set(edge, wide + hair.length);
    };

    /** Which picture is seen in which twenty-fourth of a second of the sound. */
    let path = new Map<number, number>(), settled = -1, seen = -1, blinked = -AWAKE;
    const plan = (now: number, shape: (at: number) => MouthShape) => {
      if (settled < now - 1 || settled > now + 4 * SIGHT) { const last = path.get(settled); path = new Map(last === undefined ? [] : [[now - 1, last]]); settled = now - 1; }
      if (settled >= now + SETTLED - 2) return;
      const upTo = now + SETTLED, asked = [];
      for (let k = settled + 1; k <= upTo + SIGHT; k++) asked.push(mouthOf(shape((k + 0.5) / FACE_RATE)));
      const last = path.get(settled) ?? 0;
      // A blink that has begun is finished.
      const found = way(footage, cost, asked, last, settled - blinked < AWAKE && footage.lid[last] >= SHUT);
      for (let k = settled + 1, j = 0; k <= upTo; k++, j++) { path.set(k, found[j]); if (footage.lid[found[j]] < SHUT) blinked = k; }
      settled = upTo;
      for (const k of path.keys()) if (k < now - 6) path.delete(k);
      for (let k = now; k <= upTo; k++) { const [a, b] = layers(k); fetchPicture(a); fetchPicture(b); }
    };
    /** As far as her footage goes on from there. */
    const on = (i: number, by: number) => { const j = Math.min(known.n - 1, Math.max(0, i + by)); return known.film[j] === known.film[i] ? j : i; };
    /** The two pictures of this moment and how far one has become the other. */
    const layers = (k: number): [number, number, number] => {
      const mine = path.get(k) ?? 0;
      let best = 9, cut = 0;
      for (let c = k - 1; c <= k + 2; c++) { const a = path.get(c - 1), b = path.get(c); if (a === undefined || b === undefined || runsOn(footage, a, b)) continue; const far = Math.abs(k - c + 0.1); if (far < best) { best = far; cut = c; } }
      if (best > 2) return [mine, mine, 0];
      return [k < cut ? mine : on(path.get(cut - 1)!, k - cut + 1), k >= cut ? mine : on(path.get(cut)!, k - cut), smooth((k - cut + 2) / 4)];
    };

    return {
      lost: () => lost,
      begin() { path = new Map(); settled = -1; seen = -1; blinked = -AWAKE; },
      draw(clock, shape, leave) {
        if (lost) return false;
        const k = Math.floor(clock * FACE_RATE);
        plan(k, shape);
        if (k === seen && !leave) return true;
        const [a, b, w] = layers(k);
        if (!put(0, a) || !put(1, b)) return seen >= 0;
        seen = k;
        place(0, a); place(1, b);
        const [pa, pb] = points, want = mouthOf(shape((k + 0.5) / FACE_RATE));
        // What the pictures are short of: at most so much, or teeth would be stretched.
        const open = footage.open[a] * (1 - w) + footage.open[b] * w, wide = footage.wide[a] * (1 - w) + footage.wide[b] * w;
        const more = Math.max(-open, Math.min(0.05, Math.max(-0.06, want.open - open))) * 100, across = Math.min(0.05, Math.max(-0.05, want.wide - wide)) * 80;
        // On the way to rest her head goes back to where her films begin.
        let hx = 0, hy = 0;
        if (leave) for (let j = 0; j < HEAD.length; j++) { const h = HEAD[j] * 2; hx += (footage.pose[j * 2] - pa[h] * (1 - w) - pb[h] * w) / HEAD.length; hy += (footage.pose[j * 2 + 1] - pa[h + 1] * (1 - w) - pb[h + 1] * w) / HEAD.length; }
        for (let i = 0, o = 0; i < all; i++, o += 6) {
          const ax = pa[i * 2], ay = pa[i * 2 + 1], bx = pb[i * 2], by = pb[i * 2 + 1];
          let x = ax + (bx - ax) * w, y = ay + (by - ay) * w;
          if (i < face) { x += more * go[i * 2] + across * go[(face + i) * 2]; y += more * go[i * 2 + 1] + across * go[(face + i) * 2 + 1]; }
          if (leave && i < face + hair.length / 2) { x += hx * leave; y += hy * leave; }
          data[o] = x / FILM.w; data[o + 1] = y / FILM.h; data[o + 2] = ax / FILM.w; data[o + 3] = ay / FILM.h; data[o + 4] = bx / FILM.w; data[o + 5] = by / FILM.h;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
        gl.uniform1f(share, w);
        gl.drawElements(gl.TRIANGLES, tri.length, gl.UNSIGNED_SHORT, 0);
        return true;
      },
      close() {
        closed = true;
        for (const b of have.values()) b.close();
        have.clear();
        canvas.removeEventListener("webglcontextlost", gone);
        if (!lost) gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  } catch { return null; }
}
