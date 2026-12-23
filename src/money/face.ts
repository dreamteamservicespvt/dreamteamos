import { FACE_NUMBERS, isFaceOpen, isStraight, Look, NEAR_ENOUGH, readKnownFace, sameFace, viewOf, type Face, type Hint, type KnownFace, type LookEnd, type Point, type View } from "@/utils/faceLock";
import { kept } from "@/money/device";

/**
 * The app's own face check on this device (the rules are in `utils/faceLock`): the front camera, and the library that reads a face.
 *
 * Everything stays here: of a face only its numbers are kept, on this device, for this person. No picture is kept and nothing is sent.
 * The library (5 to 7 MB, once; the worker keeps it) comes only when a face is learned or checked, never with the page.
 */
const HOME = "/dts-money/face/1/";
const CHECK_MS = 12_000, BLINK_MS = 3500;
/** Learning: so many good looks, not two out of the same moment. */
const LOOKS = 5, BETWEEN_MS = 700, LEARN_MS = 30_000;

// ── What this device knows ─────────────────────────────────────────────────────────────────────────────────────────

const KEY = (uid: string) => `dts.money.face.${uid}`;
const read = (uid: string): KnownFace | null => readKnownFace(kept.get(KEY(uid)));
const write = (uid: string, known: KnownFace): void => kept.set(KEY(uid), JSON.stringify(known));

export const knowsFace = (uid: string): boolean => !!read(uid);
/** False after five misses, until the phone's lock or the password opened the app once. */
export const faceOpens = (uid: string): boolean => isFaceOpen(read(uid));
export const forgetFace = (uid: string): void => kept.set(KEY(uid), null);
export function faceMissed(uid: string): void { const known = read(uid); if (known) write(uid, { ...known, misses: known.misses + 1 }); }
/** The app was opened, whatever way: the count starts again. */
export function faceTrusted(uid: string): void { const known = read(uid); if (known?.misses) write(uid, { ...known, misses: 0 }); }

export const hasCamera = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
/** Was the camera allowed before? Only then may a check start by itself: else the browser's question would come out of nowhere. */
export async function cameraAllowed(): Promise<boolean> {
  try { return (await navigator.permissions.query({ name: "camera" as PermissionName })).state === "granted"; } catch { return false; }
}

// ── The library ────────────────────────────────────────────────────────────────────────────────────────────────────

interface Found { detection: { box: { x: number; y: number; width: number; height: number }; score: number }; landmarks: { positions: Point[] }; descriptor?: Float32Array }
interface Library {
  tf: { setBackend: (name: string) => Promise<boolean>; ready: () => Promise<void> };
  nets: Record<"tinyFaceDetector" | "faceLandmark68Net" | "faceRecognitionNet", { loadFromUri: (from: string) => Promise<void> }>;
  TinyFaceDetectorOptions: new (o: { inputSize: number; scoreThreshold: number }) => object;
  detectAllFaces: (picture: HTMLCanvasElement, how: object) => { withFaceLandmarks: () => Promise<Found[]> & { withFaceDescriptors: () => Promise<Found[]> } };
}
let library: Promise<Library> | null = null;
/** The whole address: a file of `public` is fetched as it is, never built in. */
const fetchLibrary = (): Promise<Library> => (library ??= (async () => {
  const lib = await import(/* @vite-ignore */ `${location.origin}${HOME}face-api.esm.js`) as Library;
  // Without the graphics chip it is slow, not wrong.
  if (!await lib.tf.setBackend("webgl").catch(() => false)) await lib.tf.setBackend("cpu");
  await lib.tf.ready();
  await Promise.all([lib.nets.tinyFaceDetector, lib.nets.faceLandmark68Net, lib.nets.faceRecognitionNet].map((net) => net.loadFromUri(HOME)));
  return lib;
})().catch((e) => { library = null; throw e; }));

// ── The camera ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** `stopped`: another way was chosen, or the app went out of sight. `camera`: not allowed, or there is none. `load`: the library could not come. */
export type FaceEnd = "yes" | "stopped" | "camera" | "load" | LookEnd;
/** `load`: the library is on its way. `alone`: more than one face. `turn`: no blink was seen for a while (a slow phone can miss one), so the head may turn. */
export type FaceHint = Hint | "load" | "alone" | "turn";
export interface FaceAsk { uid: string; video: HTMLVideoElement; signal: AbortSignal; /** What the person is to do; `part`: how much of it is done, 0–1. */ tell: (hint: FaceHint, part: number) => void }

let looking = 0;
/** The page must not load itself again meanwhile. */
export const isLooking = (): boolean => looking > 0;

interface Frame { view: View | null; face: Face | null; count: number; score: number }
/** `numbers`: are the 128 numbers needed? Asked with what this very frame shows. */
type Take = (numbers: (view: View | null) => boolean) => Promise<Frame>;
class Gone extends Error {}

/** The camera is on only while `work` runs: whatever ends it, also the page going out of sight, turns it off. */
async function withCamera(ask: FaceAsk, work: (take: Take, gone: () => boolean) => Promise<FaceEnd>): Promise<FaceEnd> {
  if (!hasCamera()) return "camera";
  const { video, tell } = ask, stop = new AbortController(), gone = () => stop.signal.aborted;
  const end = () => stop.abort(), out = () => { if (document.visibilityState === "hidden") end(); };
  let stream: MediaStream | null = null;
  const off = () => stream?.getTracks().forEach((track) => track.stop());
  if (ask.signal.aborted) return "stopped";
  ask.signal.addEventListener("abort", end);
  stop.signal.addEventListener("abort", off); // at once, not after the frame that is being read
  document.addEventListener("visibilitychange", out);
  looking += 1;
  try {
    tell("load", 0);
    const coming = fetchLibrary();
    coming.catch(() => undefined); // said below
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } });
      if (gone()) return "stopped";
      video.srcObject = stream;
      await video.play();
    } catch { return gone() ? "stopped" : "camera"; }
    let lib: Library;
    try { lib = await Promise.race([coming, new Promise<never>((_, no) => stop.signal.addEventListener("abort", () => no(new Gone())))]); } catch { return gone() ? "stopped" : "load"; }
    const how = new lib.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }), canvas = document.createElement("canvas"), draw = canvas.getContext("2d", { willReadFrequently: false })!;
    const take: Take = async (numbers) => {
      // One still picture for all three steps: the points and the numbers belong to the same moment. It is painted over by the next one.
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      if (!canvas.width) return { view: null, face: null, count: 0, score: 0 };
      draw.drawImage(video, 0, 0);
      const nearestFirst = (found: Found[]) => found.sort((a, b) => b.detection.box.width - a.detection.box.width), seen = () => lib.detectAllFaces(canvas, how).withFaceLandmarks();
      const viewIn = (f: Found) => viewOf(f.landmarks.positions, f.detection.box, canvas);
      let all: Found[];
      // Known without the frame that they are needed: worked out in one go. Else the frame is read first, and once more, the same picture, when it matters.
      if (numbers(null)) all = nearestFirst(await seen().withFaceDescriptors());
      else {
        all = nearestFirst(await seen());
        if (all[0] && numbers(viewIn(all[0]))) all = nearestFirst(await seen().withFaceDescriptors());
      }
      const first = all[0];
      if (!first) return { view: null, face: null, count: 0, score: 0 };
      const face = first.descriptor?.length === FACE_NUMBERS ? Array.from(first.descriptor, (n) => Math.round(n * 1e4) / 1e4) : null;
      return { view: viewIn(first), face, count: all.filter((f) => f.detection.box.width > first.detection.box.width / 2).length, score: first.detection.score };
    };
    await take(() => true); // the first one is slow everywhere (the graphics chip gets ready): the time counts from here
    return gone() ? "stopped" : await work(take, gone);
  } catch { return gone() ? "stopped" : "load"; } finally {
    looking -= 1;
    ask.signal.removeEventListener("abort", end);
    document.removeEventListener("visibilitychange", out);
    off();
    if (video.srcObject === stream) video.srcObject = null; // not the picture of a check begun since
  }
}

/** The screen draws between two frames, and a slow phone stays usable. */
const breathe = (): Promise<void> => new Promise((next) => setTimeout(next, 16));

/** Five good looks, and this device knows the face from now on. A face it knew before is kept until then. */
export const learnFace = (ask: FaceAsk): Promise<FaceEnd> => withCamera(ask, async (take, gone) => {
  const faces: Face[] = [], until = performance.now() + LEARN_MS;
  let last = 0;
  ask.tell("look", 0);
  while (!gone() && performance.now() < until) {
    const rests = performance.now() - last < BETWEEN_MS, { view, face, count, score } = await take(() => !rests);
    if (gone()) break;
    if (count > 1) ask.tell("alone", faces.length / LOOKS);
    else if (view && view.size < NEAR_ENOUGH) ask.tell("closer", faces.length / LOOKS);
    else if (!rests && view && face && score >= 0.6 && isStraight(view)) {
      // A blurred look, or somebody else now, is far from the ones before: then it begins again with this one.
      if (faces.length && !sameFace(faces, face)) faces.length = 0;
      faces.push(face);
      last = performance.now();
      ask.tell("look", faces.length / LOOKS);
      if (faces.length === LOOKS) { write(ask.uid, { faces, misses: 0 }); return "yes"; }
    } else if (!view) ask.tell("look", faces.length / LOOKS);
    await breathe();
  }
  return gone() ? "stopped" : "nobody";
});

/** Is it the person this device knows, and are they here themselves? */
export const checkFace = (ask: FaceAsk): Promise<FaceEnd> => withCamera(ask, async (take, gone) => {
  const known = read(ask.uid);
  if (!known || !isFaceOpen(known)) return "other";
  const look = new Look(known.faces), begun = performance.now();
  let blinking = 0, counted = false;
  ask.tell("look", 0);
  while (!gone() && performance.now() - begun < CHECK_MS) {
    const { view, face, count } = await take((v) => look.wants(v));
    if (gone()) break;
    // Two people: whose blink it was could not be told.
    if (count > 1) { look.add(null, null); blinking = 0; ask.tell("alone", 0); await breathe(); continue; }
    if (look.add(view, face)) { ask.tell("look", 1); return "yes"; }
    // A try counts from the moment a face was tried, not at its end: whoever leaves in the middle has used it up too. Opened, the count is cleared.
    if (!counted && look.end() !== "nobody") { counted = true; faceMissed(ask.uid); }
    const hint = look.hint(view);
    blinking = hint === "blink" ? blinking || performance.now() : 0;
    ask.tell(blinking && performance.now() - blinking > BLINK_MS ? "turn" : hint, blinking ? 0.5 : 0);
    await breathe();
  }
  return gone() ? "stopped" : look.end();
});
