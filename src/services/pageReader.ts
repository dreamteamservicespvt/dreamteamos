import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { readPage, turnSlab, type Networks, type Raster, type ReadLine, type ReadPage } from "@/utils/textInPicture";

/**
 * Reads the text in a photo, in a thread of its own (2026-12-25), so that the screen stays smooth meanwhile. Two small networks (PP-OCRv5 mobile by PaddleOCR,
 * Apache-2.0): one finds the lines, one reads them. Everything around them is in `utils/textInPicture`. It looks only at what it is handed, keeps nothing and
 * sends nothing: this thread can reach only the app's own files.
 */
export type Asking = { id: number; pic: Raster } | { stop: number };
/** Between the reader and its second pair of eyes: one line, and what stands in it. */
interface Strip { n: number; input: Float32Array; w: number }
interface Seen { n: number; data?: Float32Array; strips: number; kinds: number }
export type Told =
  | { ready: true } | { failed: true }
  /** How much of the reader itself has come, 0–1. */
  | { coming: number }
  /** One more line: its four corners in the photo as it was handed over, 0–1 of its width and height. */
  | { id: number; line: [number, number][]; done: number; of: number }
  | { id: number; page: ReadPage | null };

const fetchHere = self.fetch.bind(self);
self.fetch = (what, how) => (new URL(what instanceof Request ? what.url : String(what), self.location.href).origin === self.location.origin ? fetchHere(what, how) : Promise.reject(new TypeError("only this app's own files")));

const scope = self as unknown as { onmessage: ((e: MessageEvent<Asking>) => void) | null; postMessage: (what: Told) => void };
const HOME = `${self.location.origin}/dts-money/read/2/`, SIZE = 12_674_941;
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.origin).href };
ort.env.logLevel = "error";

let came = 0;
async function file(name: string): Promise<Uint8Array> {
  const answer = await fetch(HOME + name);
  if (!answer.ok || /text\/html/.test(answer.headers.get("content-type") ?? "")) throw new Error(`${name} did not come`);
  if (!answer.body) return new Uint8Array(await answer.arrayBuffer());
  const parts: Uint8Array[] = [], from = answer.body.getReader();
  for (let next = await from.read(); !next.done; next = await from.read()) { parts.push(next.value); came += next.value.length; scope.postMessage({ coming: Math.min(1, came / SIZE) }); }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { all.set(p, at); return at + p.length; }, 0);
  return all;
}

const how = { executionProviders: ["wasm"], graphOptimizationLevel: "all", logSeverityLevel: 3 } as const;
const run = async (net: ort.InferenceSession, input: Float32Array, shape: number[]) => (await net.run({ [net.inputNames[0]]: new ort.Tensor("float32", input, shape) }))[net.outputNames[0]];

/**
 * Most phones have cores to spare, but one thread uses one of them: a second of the same reads every other line, which halves the wait. It is this same file
 * under another name. Without it (an old phone, little memory, it did not start) the first reads everything itself.
 */
const SECOND = "second", isSecond = (self as unknown as { name?: string }).name === SECOND;
function secondEyes(): { free: () => boolean; read: Networks["read"] } | null {
  const { hardwareConcurrency = 2, deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number };
  if (hardwareConcurrency < 4 || deviceMemory < 4 || typeof Worker === "undefined") return null;
  const waits = new Map<number, { yes: (s: Seen) => void; no: (e: Error) => void }>();
  let there = false, n = 0, it: Worker;
  const gone = () => { there = false; it?.terminate(); waits.forEach((w) => w.no(new Error("gone"))); waits.clear(); };
  try { it = new Worker(self.location.href, { type: "module", name: SECOND }); } catch { return null; }
  it.onerror = gone;
  it.onmessage = ({ data }: MessageEvent<Seen | { there: boolean }>) => {
    if ("there" in data) { there = data.there; if (!there) gone(); return; }
    const w = waits.get(data.n);
    waits.delete(data.n);
    if (data.data) w?.yes(data); else w?.no(new Error("not read"));
  };
  return {
    free: () => there && !waits.size,
    read: (input, w) => new Promise((yes, no) => { const id = ++n; waits.set(id, { yes: (s) => yes({ data: s.data!, strips: s.strips, kinds: s.kinds }), no }); it.postMessage({ n: id, input, w } satisfies Strip); }),
  };
}

async function getReady(): Promise<{ nets: Networks; alphabet: string[] }> {
  const [findFile, readFile, letters] = await Promise.all([file("find.onnx"), file("read.onnx"), fetch(`${HOME}letters.json`).then((r) => r.json() as Promise<string[]>)]);
  const find = await ort.InferenceSession.create(findFile, how), read = await ort.InferenceSession.create(readFile, how);
  const second = secondEyes();
  return {
    alphabet: [...letters, " "],
    nets: {
      find: async (input, w, h) => (await run(find, input, [1, 3, h, w])).data as Float32Array,
      lanes: () => (second?.free() ? 2 : 1),
      read: async (input, w) => {
        if (second?.free()) { try { return await second.read(input, w); } catch { /* read here */ } }
        await new Promise((next) => setTimeout(next, 0)); // a "stop" that waits is heard here
        const out = await run(read, input, [1, 3, 48, w]);
        return { data: out.data as Float32Array, strips: out.dims[1], kinds: out.dims[2] };
      },
    },
  };
}

const ready = isSecond ? new Promise<never>(() => undefined) : getReady();
if (!isSecond) ready.then(() => scope.postMessage({ ready: true }), () => scope.postMessage({ failed: true }));

/** Back to the photo as it lay when it was handed over. */
function corners(l: ReadLine, quarters: ReadPage["quarters"], w: number, h: number): [number, number][] {
  const s = quarters ? turnSlab(l, ((4 - quarters) % 4) as 1 | 2 | 3, quarters === 2 ? w : h, quarters === 2 ? h : w) : l;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => [(s.cx + s.ux * a * s.half - s.uy * b * s.tall) / w, (s.cy + s.uy * a * s.half + s.ux * b * s.tall) / h]);
}

if (isSecond) {
  const eyes = self as unknown as { onmessage: ((e: MessageEvent<Strip>) => void) | null; postMessage: (what: Seen | { there: boolean }, move?: Transferable[]) => void };
  const net = fetch(`${HOME}read.onnx`).then((r) => r.arrayBuffer()).then((b) => ort.InferenceSession.create(new Uint8Array(b), how));
  net.then(() => eyes.postMessage({ there: true }), () => eyes.postMessage({ there: false }));
  eyes.onmessage = async ({ data: { n, input, w } }) => {
    try { const out = await run(await net, input, [1, 3, 48, w]), data = new Float32Array(out.data as Float32Array); eyes.postMessage({ n, data, strips: out.dims[1], kinds: out.dims[2] }, [data.buffer]); } catch { eyes.postMessage({ n, strips: 0, kinds: 0 }); }
  };
} else {
  const stopped = new Set<number>();
  let turn: Promise<unknown> = Promise.resolve();
  scope.onmessage = ({ data }) => {
    if ("stop" in data) { stopped.add(data.stop); return; }
    const { id, pic } = data;
    turn = turn.then(async () => {
      try {
        const { nets, alphabet } = await ready;
        const page = await readPage(pic, nets, alphabet, (line, done, of, quarters) => scope.postMessage({ id, line: corners(line, quarters, pic.w, pic.h), done, of }), () => stopped.has(id));
        scope.postMessage({ id, page: stopped.has(id) ? null : page });
      } catch { scope.postMessage({ id, page: null }); }
    });
  };
}
