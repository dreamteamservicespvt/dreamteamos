import type { Point } from "@/utils/faceLock";

/**
 * Reads a face, in a thread of its own (2026-12-24): the lock's number pad answers every tap meanwhile. Two readers, both without the graphics chip,
 * which needed 5 to 20 seconds to get ready at every opening of the app:
 *   MediaPipe's face mesh: where the face is, its eyes and its nose (fast enough to see a blink);
 *   the recognition net of face-api: the 128 numbers of the face, only for the frames that need them.
 * It only looks at what it is handed, keeps nothing and sends nothing.
 */
/** `picture` null: the numbers of the face seen last, out of the same picture. */
export interface Asking { id: number; picture: ImageBitmap | null; numbers: boolean }
/** `points`: of the nearest face, in the usual 68 of `faceLock.viewOf` (only those the rules read). `light`: 0–255, how bright the face is. */
export interface Answer { id: number; count: number; points: Point[] | null; box: { x: number; y: number; width: number; height: number } | null; face: number[] | null; light: number }

interface Mark { x: number; y: number }
interface Mesh { detectForVideo: (picture: ImageBitmap, at: number) => { faceLandmarks: Mark[][] } }
interface Vision { FilesetResolver: { forVisionTasks: (from: string, asModule: boolean) => Promise<object> }; FaceLandmarker: { createFromOptions: (files: object, how: object) => Promise<Mesh> } }
interface Tensor { dispose: () => void }
interface FaceApi {
  env: { setEnv: (env: object) => void };
  tf: { setWasmPaths: (from: string) => void; setBackend: (name: string) => Promise<boolean>; ready: () => Promise<void>; browser: { fromPixels: (pixels: ImageData) => Tensor & { expandDims: (at: number) => Tensor } } };
  nets: { faceRecognitionNet: { loadFromUri: (from: string) => Promise<void>; computeFaceDescriptor: (input: Tensor) => Promise<Float32Array> } };
}

/** Google's library would report how it is used. Nothing about a look at somebody's face leaves the phone: this thread can reach only the app's own files. */
const fetchHere = self.fetch.bind(self);
self.fetch = (what, how) => (new URL(what instanceof Request ? what.url : String(what), self.location.href).origin === self.location.origin ? fetchHere(what, how) : Promise.reject(new TypeError("only this app's own files")));

const scope = self as unknown as { onmessage: ((e: MessageEvent<Asking>) => void) | null; postMessage: (what: unknown) => void };
const HOME = `${self.location.origin}/dts-money/face/2/`;
/** The recognition net looks at a square of this size. */
const SIDE = 150;
/** Mesh point → place among the 68: jaw 0 and 16, nose 27 and 30, the eyes 36–47. */
const PLACES: [number, number][] = [[234, 0], [454, 16], [168, 27], [4, 30], [33, 36], [160, 37], [158, 38], [133, 39], [153, 40], [144, 41], [362, 42], [385, 43], [387, 44], [263, 45], [373, 46], [380, 47]];
const RIGHT_EYE = [33, 160, 158, 133, 153, 144], LEFT_EYE = [362, 385, 387, 263, 373, 380], MOUTH = [61, 291, 0, 17, 13, 14];

const square = new OffscreenCanvas(SIDE, SIDE), brush = square.getContext("2d", { willReadFrequently: true })!;

async function getMesh(): Promise<Mesh> {
  const vision = await import(/* @vite-ignore */ `${HOME}vision_bundle.mjs`) as Vision;
  const files = await vision.FilesetResolver.forVisionTasks(HOME.slice(0, -1), true);
  return vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${HOME}face_landmarker.task`, delegate: "CPU" }, runningMode: "VIDEO", numFaces: 2 });
}
async function getNet(): Promise<FaceApi> {
  const lib = await import(/* @vite-ignore */ `${HOME}face-api.esm.js`) as FaceApi;
  const none = class {};
  lib.env.setEnv({ Canvas: OffscreenCanvas, CanvasRenderingContext2D: OffscreenCanvasRenderingContext2D, Image: none, ImageData, Video: none, createCanvasElement: () => new OffscreenCanvas(1, 1), createImageElement: () => new none(), createVideoElement: () => new none(), fetch: self.fetch.bind(self), readFile: () => Promise.reject(new Error("no files here")) });
  lib.tf.setWasmPaths(HOME);
  if (!await lib.tf.setBackend("wasm")) throw new Error("no wasm");
  await lib.tf.ready();
  await lib.nets.faceRecognitionNet.loadFromUri(HOME);
  await numbersOf(lib); // the first one is the slow one
  return lib;
}

async function numbersOf(lib: FaceApi): Promise<number[]> {
  const flat = lib.tf.browser.fromPixels(brush.getImageData(0, 0, SIDE, SIDE)), one = flat.expandDims(0);
  try { return Array.from(await lib.nets.faceRecognitionNet.computeFaceDescriptor(one), (n) => Math.round(n * 1e4) / 1e4); } finally { one.dispose(); flat.dispose(); }
}

const middle = (marks: Mark[], which: number[]): Mark => ({ x: which.reduce((s, i) => s + marks[i].x, 0) / which.length, y: which.reduce((s, i) => s + marks[i].y, 0) / which.length });

/** The face, upright and as large as the net was taught it: eyes and mouth always at the same place. */
function cutOut(picture: ImageBitmap, marks: Mark[]): void {
  const a = middle(marks, RIGHT_EYE), b = middle(marks, LEFT_EYE), m = middle(marks, MOUTH);
  const size = (Math.hypot(m.x - a.x, m.y - a.y) + Math.hypot(m.x - b.x, m.y - b.y)) / 2 / 0.45;
  const lean = Math.atan2(b.y - a.y, b.x - a.x), cx = (a.x + b.x + m.x) / 3, cy = (a.y + b.y + m.y) / 3, scale = SIDE / size;
  brush.setTransform(1, 0, 0, 1, 0, 0);
  brush.clearRect(0, 0, SIDE, SIDE);
  brush.translate(SIDE * 0.5, SIDE * 0.43);
  brush.rotate(-lean);
  brush.scale(scale, scale);
  brush.drawImage(picture, -cx, -cy);
  brush.setTransform(1, 0, 0, 1, 0, 0);
}
function lightOf(): number {
  const { data } = brush.getImageData(30, 30, 90, 90);
  let sum = 0;
  for (let i = 0; i < data.length; i += 16) sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  return sum / (data.length / 16);
}

const mesh = getMesh(), net = mesh.catch(() => null).then(getNet);
net.catch(() => undefined);
Promise.all([mesh, net]).then(() => scope.postMessage("ready"), () => scope.postMessage("failed"));

let clock = 0;
scope.onmessage = async ({ data: { id, picture, numbers } }) => {
  const nothing: Answer = { id, count: 0, points: null, box: null, face: null, light: 0 };
  try {
    if (!picture) { scope.postMessage({ ...nothing, face: await numbersOf(await net) }); return; }
    const { width, height } = picture, reader = await mesh;
    clock = Math.max(clock + 1, performance.now());
    const all = reader.detectForVideo(picture, clock).faceLandmarks.map((f) => f.map((p) => ({ x: p.x * width, y: p.y * height }))).map((marks) => {
      const xs = marks.map((p) => p.x), ys = marks.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
      return { marks, box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y } };
    }).sort((a, b) => b.box.width - a.box.width);
    if (!all.length) { scope.postMessage(nothing); return; }
    const { marks, box } = all[0], points: Point[] = Array.from({ length: 68 }, () => ({ x: 0, y: 0 }));
    for (const [from, to] of PLACES) points[to] = marks[from];
    cutOut(picture, marks);
    const light = lightOf(), face = numbers ? await numbersOf(await net) : null;
    scope.postMessage({ id, count: all.filter((f) => f.box.width > box.width / 2).length, points, box, face, light } satisfies Answer);
  } catch { scope.postMessage(nothing); } finally { picture?.close(); }
};
