import type { Clip } from "@/components/money/nidhi/clips";
import type { MouthShape } from "@/utils/mouthShape";

/**
 * ── Her lips (2026-12-23, owner: "no lip-sync, that is the biggest problem") ──
 *
 * Her films are silent and know nothing of what she will say. So her mouth is drawn over them, live, out of 21 pictures of her own mouth (seven steps
 * from closed to wide open, each round, relaxed and spread), cut out of those same films: `lips.webp`, one box beside the other, and `lips.json` with
 * 115 points of each and where her face is in every frame of every film. Between two pictures the mouth is bent, not faded: the points move and the
 * picture with them. What it does is read out of her voice (`utils/mouthShape`).
 */
const HOME = "/dts-money/nidhi/1", CELL = 7, SHEET = { w: 1470, h: 576 };
const FILM = { w: 720, h: 1088, rate: 24 };
/** The part of the film that is drawn over: her mouth and chin, wherever her head goes. */
const PART = { x: 190, y: 300, w: 354, h: 300 };
export const PART_STYLE = {
  inset: "auto", left: `${(PART.x / FILM.w) * 100}%`, top: `${(PART.y / FILM.h) * 100}%`, width: `${(PART.w / FILM.w) * 100}%`, height: `${(PART.h / FILM.h) * 100}%`,
} as const;
/** Drawn sharper than the film itself: phones have three dots to a pixel. */
const SCALE = 1.5;

interface Shapes { box: [number, number, number, number]; open: number[]; wide: number[]; points: [number, number][][]; tri: number[]; films: Record<Clip, [number, number, number, number][]> }

const VERTEX = "attribute vec2 p,a,b,c,d,m;varying vec2 A,B,C,D,M;void main(){gl_Position=vec4(p,0.,1.);A=a;B=b;C=c;D=d;M=m;}";
const COLOUR = "precision mediump float;varying vec2 A,B,C,D,M;uniform sampler2D s;uniform vec4 w;uniform float f;void main(){" +
  "vec3 k=w.x*texture2D(s,A).rgb+w.y*texture2D(s,B).rgb+w.z*texture2D(s,C).rgb+w.w*texture2D(s,D).rgb;float o=texture2D(s,M).r*f;gl_FragColor=vec4(k*o,o);}";

export interface Lips { /** `frame`: of this film; `shown` 0 to 1. */ draw(clip: Clip, frame: number, shape: MouthShape, shown: number): void; close(): void }

let parts: Promise<[Shapes, ImageBitmap | HTMLImageElement]> | null = null;
/** Once for the page; what did not come is asked for again the next time. */
function fetched(): Promise<[Shapes, ImageBitmap | HTMLImageElement]> {
  parts ??= Promise.all([
    fetch(`${HOME}/lips.json`).then((r) => { if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "")) throw new Error("no lips"); return r.json() as Promise<Shapes>; }),
    new Promise<HTMLImageElement>((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = () => no(new Error("no lips")); i.src = `${HOME}/lips.webp`; }),
  ]);
  parts.catch(() => { parts = null; });
  return parts;
}

/** Where `v` lies between the steps, a little drawn to the nearer one: two half mouths laid over each other are soft. */
function between(steps: number[], v: number): [number, number] {
  let i = 0;
  while (i < steps.length - 2 && v >= steps[i + 1]) i++;
  const t = Math.min(1, Math.max(0, (v - steps[i]) / (steps[i + 1] - steps[i])));
  return [i, t];
}

/** Null where this cannot be drawn (no WebGL, the pictures did not come): she is seen as before, without lips of her own. */
export async function lipsOn(canvas: HTMLCanvasElement): Promise<Lips | null> {
  if (typeof WebGLRenderingContext === "undefined") return null;
  try {
    const [shapes, sheet] = await fetched();
    canvas.width = Math.round(PART.w * SCALE); canvas.height = Math.round(PART.h * SCALE);
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return null;
    const program = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, COLOUR]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, sheet);
    for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    const many = shapes.points[0].length, data = new Float32Array(many * 12), [bx, by, bw, bh] = shapes.box;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    ["p", "a", "b", "c", "d", "m"].forEach((name, i) => {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 48, i * 8);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shapes.tri), gl.STATIC_DRAW);
    const weights = gl.getUniformLocation(program, "w"), full = gl.getUniformLocation(program, "f");
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let lost = false, clear = true;
    const gone = () => { lost = true; canvas.style.visibility = "hidden"; };
    canvas.addEventListener("webglcontextlost", gone);
    return {
      draw(clip, frame, shape, shown) {
        if (lost) return;
        if (shown <= 0.01) { if (!clear) { clear = true; gl.clear(gl.COLOR_BUFFER_BIT); } return; }
        clear = false;
        const [col, x] = between(shapes.open, shape.open * WIDEST), [row, y] = between(shapes.wide, WIDTH + shape.wide * SPREAD);
        const cells = [row * CELL + col, row * CELL + col + 1, (row + 1) * CELL + col, (row + 1) * CELL + col + 1], w = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y];
        const edge = clip === "hello" ? 1.35 : 1, place = shapes.films[clip], [a, b, tx, ty] = place[Math.min(place.length - 1, Math.max(0, frame))];
        for (let i = 0, o = 0; i < many; i++, o += 12) {
          let px = 0, py = 0;
          for (let k = 0; k < 4; k++) {
            const [qx, qy] = shapes.points[cells[k]][i];
            px += w[k] * qx; py += w[k] * qy;
            data[o + 2 + k * 2] = ((cells[k] % CELL) * bw + qx) / SHEET.w; data[o + 3 + k * 2] = (Math.floor(cells[k] / CELL) * bh + qy) / SHEET.h;
          }
          // The soft edge stands still while the mouth moves inside it; it is drawn in where she bows her head and her jaw looks narrower than in the pictures.
          const ex = Math.min(bw - 1, Math.max(1, MIDDLE.x + (px - MIDDLE.x) * edge)), ey = Math.min(bh - 1, Math.max(1, MIDDLE.y + (py - MIDDLE.y) * edge));
          data[o + 10] = ex / SHEET.w; data[o + 11] = (3 * bh + ey) / SHEET.h;
          const fx = bx + px, fy = by + py;
          data[o] = ((a * fx - b * fy + tx - PART.x) / PART.w) * 2 - 1; data[o + 1] = 1 - ((b * fx + a * fy + ty - PART.y) / PART.h) * 2;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
        gl.uniform4f(weights, w[0], w[1], w[2], w[3]); gl.uniform1f(full, Math.min(1, shown));
        gl.drawElements(gl.TRIANGLES, shapes.tri.length, gl.UNSIGNED_SHORT, 0);
      },
      close() { canvas.removeEventListener("webglcontextlost", gone); if (!lost) gl.getExtension("WEBGL_lose_context")?.loseContext(); },
    };
  } catch { return null; }
}
/** How far a loud "aa" opens (of the distance between her eyes), a relaxed mouth's width, and how far "oo" and "ee" go from it. */
const WIDEST = 0.19, WIDTH = 0.6, SPREAD = 0.075;
/** The middle of her mouth in a box. */
const MIDDLE = { x: 105, y: 42 };
export const frameAt = (seconds: number): number => Math.floor(seconds * FILM.rate + 0.01);
