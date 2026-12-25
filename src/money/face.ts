import { isFaceOpen, knownFace, Lesson, Look, needsNoBlink, readKnownFace, viewOf, type Face, type Hint, type KnownFace, type LessonHint, type LookEnd, type View } from "@/utils/faceLock";
import { kept, passing } from "@/money/device";
import type { Answer, Asking } from "@/money/faceReader";

/**
 * The app's own face check on this device (the rules are in `utils/faceLock`): the front camera, and the reader in a thread of its own
 * (`faceReader.ts`).
 *
 * Everything stays here: of a face only its numbers are kept, on this device, for this person. No picture is kept and nothing is sent.
 * The reader's files (once; the worker keeps them) come only when a face is learned or checked, never with the page.
 */
const CHECK_MS = 12_000, BLINK_MS = 2500;
/** Learning: not two looks out of the same moment. */
const BETWEEN_MS = 350, LEARN_MS = 45_000;

// ── What this device knows ─────────────────────────────────────────────────────────────────────────────────────────

const FACES = "dts.money.face.", KEY = (uid: string) => FACES + uid;
const read = (uid: string): KnownFace | null => readKnownFace(kept.get(KEY(uid)));
const write = (uid: string, known: KnownFace): void => kept.set(KEY(uid), JSON.stringify(known));

export const knowsFace = (uid: string): boolean => !!read(uid);
/** False after five misses, until the phone's lock or the password opened the app once. */
export const faceOpens = (uid: string): boolean => isFaceOpen(read(uid));
export const forgetFace = (uid: string): void => kept.set(KEY(uid), null);
export function faceMissed(uid: string): void { const known = read(uid); if (known) write(uid, { ...known, misses: known.misses + 1 }); }
/** The app was opened, whatever way: the count starts again. `strong`: by the finger, the PIN or the password, and the face needs no blink for a day. */
export function faceTrusted(uid: string, strong: boolean): void {
  const known = read(uid);
  if (known && (known.misses || strong)) write(uid, { ...known, misses: 0, ...(strong ? { strongAt: Date.now() } : {}) });
}

/** A camera, and a browser that can read a face beside the page (an iPhone from iOS 16.4 on). */
export const hasCamera = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof OffscreenCanvas !== "undefined" && typeof Worker !== "undefined";
/** Was the camera allowed before? Only then may a check start by itself: else the browser's question would come out of nowhere. */
export async function cameraAllowed(): Promise<boolean> {
  try { return (await navigator.permissions.query({ name: "camera" as PermissionName })).state === "granted"; } catch { return false; }
}

// ── The reader ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface Reader { ready: Promise<void>; ask: (picture: ImageBitmap | null, numbers: boolean) => Promise<Answer>; stop: () => void }
let reader: Reader | null = null;
/** The first time its files have to come; a frame that is not answered at all means that it is dead. */
const COMES_MS = 45_000, ANSWERS_MS = 10_000, KEPT_MS = 10 * 60_000;
let resting: ReturnType<typeof setTimeout> | undefined;
/** Kept a while after its last use: locked again a minute later, it is there at once. */
const rest = () => { clearTimeout(resting); resting = setTimeout(() => { if (!looking) reader?.stop(); }, KEPT_MS); };

function getReader(): Reader {
  if (reader) return reader;
  const worker = new Worker(new URL("./faceReader.ts", import.meta.url), { type: "module" });
  const open = new Map<number, { yes: (a: Answer) => void; no: (e: Error) => void }>();
  let id = 0, isReady: () => void = () => undefined, failed: (e: Error) => void = () => undefined;
  const ready = new Promise<void>((yes, no) => { isReady = yes; failed = no; });
  ready.catch(() => undefined); // said where it is waited for
  const stop = () => {
    worker.terminate();
    clearTimeout(late);
    if (reader === me) reader = null;
    const gone = new Error("the reader is gone");
    failed(gone);
    open.forEach((one) => one.no(gone));
    open.clear();
  };
  const late = setTimeout(stop, COMES_MS);
  worker.onerror = stop;
  worker.onmessage = ({ data }: MessageEvent<Answer | "ready" | "failed">) => {
    if (data === "failed") { stop(); return; }
    if (data === "ready") { clearTimeout(late); isReady(); return; }
    open.get(data.id)?.yes(data);
    open.delete(data.id);
  };
  const ask: Reader["ask"] = (picture, numbers) => new Promise((yes, no) => {
    const mine = ++id, dead = setTimeout(stop, ANSWERS_MS);
    open.set(mine, { yes: (a) => { clearTimeout(dead); yes(a); }, no: (e) => { clearTimeout(dead); no(e); } });
    worker.postMessage({ id: mine, picture, numbers } satisfies Asking, picture ? [picture] : []);
  });
  const me: Reader = { ready, ask, stop };
  return (reader = me);
}
/** The lock is up and a face is known: the reader gets ready while the person is still lifting the phone. */
export function warmFace(uid: string): void { if (hasCamera() && faceOpens(uid)) { getReader(); rest(); } }
/**
 * The app was just started: the reader begins before anything is drawn or anybody is signed in, about a second before the lock asks for it. Not for a page that loaded itself
 * again and stays open (`useAppLock` keeps when it was last seen).
 */
export function warmAtStart(): void {
  if (passing.get("dts.money.seen")) return;
  try { const uid = Object.keys(localStorage).find((key) => key.startsWith(FACES))?.slice(FACES.length); if (uid) warmFace(uid); } catch { /* nothing is kept here: no face either */ }
}

// ── The camera ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** `stopped`: another way was chosen, or the app went out of sight. `camera`: not allowed, or there is none. `load`: the reader could not come. */
export type FaceEnd = "yes" | "stopped" | "camera" | "load" | LookEnd;
/** `load`: the reader gets ready. `alone`: more than one face. `turn`: no blink was seen for a while (a slow phone can miss one), so the head may turn. */
export type FaceHint = Hint | LessonHint | "load" | "alone" | "turn";
export interface FaceAsk { uid: string; video: HTMLVideoElement; signal: AbortSignal; /** What the person is to do; `part`: how much of it is done, 0–1. */ tell: (hint: FaceHint, part: number) => void }

let looking = 0;
/** The page must not load itself again meanwhile. */
export const isLooking = (): boolean => looking > 0;

interface Frame { view: View | null; face: Face | null; count: number; light: number }
/** `numbers`: are the 128 numbers needed? Asked with what this very frame shows. */
type Take = (numbers: (view: View | null, light: number) => boolean) => Promise<Frame>;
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
    const eyes = getReader();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } });
      if (gone()) return "stopped";
      video.srcObject = stream;
      await video.play();
    } catch { return gone() ? "stopped" : "camera"; }
    try { await Promise.race([eyes.ready, new Promise<never>((_, no) => stop.signal.addEventListener("abort", () => no(new Gone())))]); } catch { return gone() ? "stopped" : "load"; }
    const nothing: Frame = { view: null, face: null, count: 0, light: 0 };
    const take: Take = async (numbers) => {
      if (!video.videoWidth) return nothing;
      const picture = await createImageBitmap(video), size = { width: picture.width, height: picture.height };
      const seen = await eyes.ask(picture, numbers(null, 0));
      if (gone() || !seen.points || !seen.box) return nothing;
      const view = viewOf(seen.points, seen.box, size);
      // This very frame matters after all: the numbers of the face just seen, out of the same picture.
      const face = seen.face ?? (numbers(view, seen.light) ? (await eyes.ask(null, true)).face : null);
      return { view, face, count: seen.count, light: seen.light };
    };
    return gone() ? "stopped" : await work(take, gone);
  } catch { return gone() ? "stopped" : "load"; } finally {
    looking -= 1;
    rest();
    ask.signal.removeEventListener("abort", end);
    document.removeEventListener("visibilitychange", out);
    off();
    if (video.srcObject === stream) video.srcObject = null; // not the picture of a check begun since
  }
}

/** The screen draws between two frames, and a slow phone stays usable. */
const breathe = (): Promise<void> => new Promise((next) => setTimeout(next, 16));

/** Five good looks from three sides, and this device knows the face from now on. A face it knew before is kept until then. */
export const learnFace = (ask: FaceAsk): Promise<FaceEnd> => withCamera(ask, async (take, gone) => {
  const lesson = new Lesson(), until = performance.now() + LEARN_MS;
  let last = 0;
  ask.tell("look", 0);
  while (!gone() && performance.now() < until) {
    const rests = performance.now() - last < BETWEEN_MS, { view, face, count, light } = await take((v, bright) => !rests && !!v && !lesson.hint(v, bright));
    if (gone()) break;
    if (view && face && count < 2 && lesson.add(view, face)) {
      last = performance.now();
      if (lesson.done) { ask.tell("look", 1); write(ask.uid, { ...knownFace(lesson.faces), strongAt: Date.now() }); return "yes"; }
    }
    // Nothing wrong with it, and it was not taken yet: the last word stands.
    const wrong = count > 1 ? "alone" as const : lesson.hint(view, light);
    if (wrong || face) ask.tell(wrong ?? lesson.next, lesson.part);
    await breathe();
  }
  return gone() ? "stopped" : "nobody";
});

let livedAt = 0;
/** When a face last opened something here with a blink or a turn of the head: a photo could not have done it. */
export const faceLivedAt = (): number => livedAt;

/** Is it the person this device knows, and are they here themselves? `alive`: the blink is asked for whatever opened the app before ("My details"). */
const lookAt = (ask: FaceAsk, alive: boolean): Promise<FaceEnd> => withCamera(ask, async (take, gone) => {
  const known = read(ask.uid);
  if (!known || !isFaceOpen(known)) return "other";
  const quick = !alive && needsNoBlink(known, Date.now());
  const look = new Look(known.faces, quick), begun = performance.now();
  let blinking = 0, counted = false;
  ask.tell("look", 0);
  while (!gone() && performance.now() - begun < CHECK_MS) {
    const { view, face, count } = await take((v) => look.wants(v));
    if (gone()) break;
    // Two people: whose blink it was could not be told.
    if (count > 1) { look.add(null, null); blinking = 0; ask.tell("alone", 0); await breathe(); continue; }
    if (look.add(view, face)) { ask.tell("look", 1); if (!quick) livedAt = Date.now(); return "yes"; }
    // A try counts from the moment a face was tried, not at its end: whoever leaves in the middle has used it up too. Opened, the count is cleared.
    if (!counted && look.end() !== "nobody") { counted = true; faceMissed(ask.uid); }
    const hint = look.hint(view);
    blinking = hint === "blink" ? blinking || performance.now() : 0;
    ask.tell(blinking && performance.now() - blinking > BLINK_MS ? "turn" : hint, blinking ? 0.5 : 0);
    await breathe();
  }
  return gone() ? "stopped" : look.end();
});
export const checkFace = (ask: FaceAsk): Promise<FaceEnd> => lookAt(ask, false);
export const checkLivingFace = (ask: FaceAsk): Promise<FaceEnd> => lookAt(ask, true);
