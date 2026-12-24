/**
 * ── The app's own face check (2026-12-23) ──
 *
 * The owner: "face unlock is on in my phone already, let me unlock the app with my face too." Most Android phones let only the finger or the
 * PIN speak for their owner to an app, never the face. So DTS Money looks itself, with the front camera (`src/money/face.ts`), as one more way
 * beside the phone's lock and the DTS password. It is the weaker way (a film of the face may pass), which is why it is strict, asks for a sign
 * of life, and closes after five misses until one of the other two has opened the app.
 *
 * Pure: is it the same face, is it a living one, and when is the face way closed.
 */

/** A face as the library writes it down: 128 numbers. No picture can be made out of them again. */
export type Face = number[];
export const FACE_NUMBERS = 128;

/** The library's own line between two people is 0.6. Here a stranger let in is worse than one more try. */
export const SAME_FACE = 0.45;
/** Opened without a sign of life (`needsNoBlink`), it has to be this near, in two frames. */
export const SURELY_THEM = 0.42;
/** Eyes shut or the head turned change the numbers of one's own face too: in such a frame it is still the same person up to the library's own line. */
export const STILL_THEM = 0.6;

export function faceDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || !a.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Number.isFinite(sum) ? Math.sqrt(sum) : Infinity;
}
export const nearest = (known: readonly Face[], seen: ArrayLike<number>): number => known.reduce((best, one) => Math.min(best, faceDistance(one, seen)), Infinity);
export const sameFace = (known: readonly Face[], seen: ArrayLike<number>): boolean => nearest(known, seen) <= SAME_FACE;

// ── One frame ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Point { x: number; y: number }
/** What one frame says about the face in it. Every measure is a part of the face itself, so coming nearer or tilting the head changes little. */
export interface View {
  /** How open the eyes are, against their own width. */
  eye: number;
  /** The same against the nose: a photo that is tilted gets lower eyes, but a lower nose with them. */
  lid: number;
  /** Where the tip of the nose stands between the two sides of the face: 0.5 = straight ahead. On a flat photo it stays, however it is turned. */
  turn: number;
  /** Where the face is in the picture and how wide, as parts of the picture's shorter side. */
  x: number; y: number; size: number;
}

const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** From the library's 68 points of a face (the usual numbering: 0–16 the jaw, 27–30 the nose, 36–47 the eyes). */
export function viewOf(p: readonly Point[], box: { x: number; y: number; width: number; height: number }, picture: { width: number; height: number }): View | null {
  if (p.length !== 68) return null;
  const gap = (apart(p[37], p[41]) + apart(p[38], p[40]) + apart(p[43], p[47]) + apart(p[44], p[46])) / 4;
  const width = (apart(p[36], p[39]) + apart(p[42], p[45])) / 2, nose = apart(p[27], p[30]), side = { x: p[16].x - p[0].x, y: p[16].y - p[0].y };
  const across = side.x ** 2 + side.y ** 2, short = Math.min(picture.width, picture.height);
  if (!(width > 0 && nose > 0 && across > 0 && short > 0)) return null;
  return {
    eye: gap / width, lid: gap / nose, turn: ((p[30].x - p[0].x) * side.x + (p[30].y - p[0].y) * side.y) / across,
    x: (box.x + box.width / 2) / short, y: (box.y + box.height / 2) / short, size: box.width / short,
  };
}

/** Far away, the numbers of a face are worth little. */
export const NEAR_ENOUGH = 0.26;
/** Learned are only faces that look at the phone, a little to a side at most. */
export const isStraight = (v: View): boolean => Math.abs(v.turn - 0.5) <= 0.17;

/** Is it the face of the frame before, moved a little? A photo held up and then one's own face is two. */
export const isStillThere = (before: View, now: View): boolean =>
  Math.hypot(now.x - before.x, now.y - before.y) <= 0.35 * before.size && now.size <= before.size * 1.3 && now.size >= before.size / 1.3;

// ── Alive ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const SHUT = 0.74, OPEN = 0.88, TURNED = 0.14;
/** So far from where the head stood first, a frame may become a part of a turn. */
const TURNING = 0.05;
const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** The eyes closed and opened again: both measures fall together and come back. */
export function hasBlinked(views: readonly View[]): boolean {
  for (let i = 2; i < views.length - 1; i++) {
    const eye = middle(views.slice(0, i).map((v) => v.eye)), lid = middle(views.slice(0, i).map((v) => v.lid));
    if (views[i].eye > eye * SHUT || views[i].lid > lid * SHUT) continue;
    if (views.slice(i + 1).some((v) => v.eye >= eye * OPEN && v.lid >= lid * OPEN)) return true;
  }
  return false;
}
/** The head turned clearly from one side towards the other: seen twice, so one badly read frame is not a turn. */
export function hasTurned(views: readonly View[]): boolean {
  if (views.length < 4) return false;
  const turns = views.map((v) => v.turn).sort((a, b) => a - b);
  return turns[turns.length - 2] - turns[1] >= TURNED;
}
export const isAlive = (views: readonly View[]): boolean => hasTurned(views) || hasBlinked(views);

// ── A whole look at the camera ─────────────────────────────────────────────────────────────────────────────────────

/** What the person is told meanwhile. */
export type Hint = "look" | "closer" | "blink";
/** `nobody`: no face came near enough, which is no miss. `other`: not the known face. `still`: the known face, and no sign of life. */
export type LookEnd = "nobody" | "other" | "still";

/** The last frames are enough, and the sums stay small. */
const REMEMBERED = 60;
/** Between two frames that prove something, whose face it is is asked again after so many. */
const ASKED_EVERY = 10;

/** The quick look works out the numbers of so many frames in a row; not opened by then, it is the slow way with its blink. */
const QUICK_FRAMES = 8;

/**
 * Frame after frame: first the known face, then a sign of life of that same face without a break, then the known face once more. The frames that show
 * the sign of life have to be the known face themselves: a photo and somebody's own blinking eyes, one after the other, do not add up to a person.
 * `quick` (owner, 2026-12-24: "as fast as the phone's own"): the known face twice, nearer than usual, opens it at once.
 */
export class Look {
  private views: View[] = [];
  private sure = false;
  private alive = false;
  private strangers = 0;
  private wasSure = false;
  private unasked = 0;
  private near = 0;
  private tried = 0;
  constructor(private readonly known: readonly Face[], private readonly quick = false) {}

  /** Working out the 128 numbers is the slow part: only for the frames that need them. `view` null: already needed whatever the frame shows. */
  wants(view: View | null): boolean { return !this.sure || this.alive || this.isQuick || this.unasked + 1 >= ASKED_EVERY || (!!view && this.proves(view)); }

  /** Eyes shut, open again after that, or the head on its way to a side: what `isAlive` is made of. */
  private proves(view: View): boolean {
    const eye = middle(this.views.map((v) => v.eye)), lid = middle(this.views.map((v) => v.lid)), shut = (v: View) => v.eye <= eye * SHUT && v.lid <= lid * SHUT;
    return shut(view) || shut(this.views[this.views.length - 1]) || Math.abs(view.turn - this.views[0].turn) >= TURNING;
  }

  /** `view` null = no face in this frame. True = open. */
  add(view: View | null, face: ArrayLike<number> | null): boolean {
    if (!view || view.size < NEAR_ENOUGH || (this.views.length && !isStillThere(this.views[this.views.length - 1], view))) this.again();
    if (!view || view.size < NEAR_ENOUGH) return false;
    const same = face ? sameFace(this.known, face) : false;
    // Asked before it is counted: after these few frames nothing but the blink opens it, however near the face comes.
    if (face && this.isQuick) {
      this.tried += 1;
      this.near = nearest(this.known, face) <= SURELY_THEM ? this.near + 1 : 0;
      if (this.near >= 2) return true;
    }
    if (!this.sure) {
      if (!face) return false;
      if (!same) { this.strangers += 1; return false; }
      this.sure = this.wasSure = true;
      this.views = [view];
      this.unasked = 0;
      return false;
    }
    if (this.alive && same) return true;
    if (face && nearest(this.known, face) > STILL_THEM) { this.strangers += 1; this.again(); return false; }
    // It would prove something, and nobody knows whose face it is: it counts for nothing.
    if (!face && this.proves(view)) return false;
    this.unasked = face ? 0 : this.unasked + 1;
    this.views = [...this.views, view].slice(-REMEMBERED);
    this.alive ||= isAlive(this.views);
    return false;
  }
  /** Nobody is told to blink while it may open without. */
  private get isQuick(): boolean { return this.quick && this.tried < QUICK_FRAMES; }
  hint(view: View | null): Hint { return this.sure && !this.isQuick ? "blink" : view && view.size < NEAR_ENOUGH ? "closer" : "look"; }
  end(): LookEnd { return this.wasSure ? "still" : this.strangers > 2 ? "other" : "nobody"; }

  private again(): void { this.views = []; this.sure = this.alive = false; this.near = 0; }
}

// ── Learning a face ────────────────────────────────────────────────────────────────────────────────────────────────

/** What the person is to do for the next look. */
export type LessonHint = "look" | "closer" | "light" | "side" | "other";
type Pose = "look" | "side" | "other";
/** Straight ahead, a little to a side, a little to the other one, and straight again: so it is known later however the phone is held. */
const LESSON: readonly Pose[] = ["look", "look", "side", "other", "look"];
const AHEAD = 0.07, ASIDE = 0.08, TOO_FAR = 0.26, DARK = 38;
/** All looks have to be of one person; a turned head is further from the straight one than two straight ones are. */
const ONE_PERSON = 0.52;

export class Lesson {
  readonly faces: Face[] = [];
  private way = 0;
  private eyes: number[] = [];
  get part(): number { return this.faces.length / LESSON.length; }
  /** What the next look is. */
  get next(): LessonHint { return LESSON[Math.min(this.faces.length, LESSON.length - 1)]; }
  get done(): boolean { return this.faces.length === LESSON.length; }

  /** What is wrong with this frame, or null: it can be learned from. */
  hint(view: View | null, light: number): LessonHint | null {
    const pose = LESSON[Math.min(this.faces.length, LESSON.length - 1)];
    if (!view) return "look";
    if (view.size < NEAR_ENOUGH) return "closer";
    if (light < DARK) return "light";
    const aside = view.turn - 0.5;
    if (pose === "look") return Math.abs(aside) <= AHEAD ? null : "look";
    if (Math.abs(aside) < ASIDE || Math.abs(aside) > TOO_FAR) return pose;
    return pose === "other" && Math.sign(aside) === this.way ? pose : null;
  }
  /** Shut eyes are no good look. Known from the frames before, since eyes are narrower with some than with others. */
  private isAwake(view: View): boolean {
    this.eyes = [...this.eyes, view.eye].slice(-15);
    return view.eye >= middle(this.eyes) * 0.8;
  }
  /** True = this look was taken. Somebody else now: it begins again with them. */
  add(view: View, face: Face): boolean {
    if (this.done || !this.isAwake(view)) return false;
    if (this.faces.length && nearest(this.faces, face) > ONE_PERSON) { this.faces.length = 0; this.way = 0; return false; }
    if (LESSON[this.faces.length] === "side") this.way = Math.sign(view.turn - 0.5);
    this.faces.push(face);
    return true;
  }
}

// ── What is kept, and when the face way is closed ──────────────────────────────────────────────────────────────────

/** So many misses in a row, and the face opens nothing until the phone's lock or the password did. */
export const FACE_TRIES = 5;
/** The way the numbers are worked out changed on 2026-12-24: a face learned before is learned once more. */
const WRITTEN = 2;
export interface KnownFace { v: typeof WRITTEN; faces: Face[]; /** Misses since the app was last opened, whatever way. */ misses: number; /** When the finger, the PIN or the password last opened the app on this phone. */ strongAt?: number }

export function readKnownFace(raw: string | null): KnownFace | null {
  try {
    const had = JSON.parse(raw ?? "null") as Partial<KnownFace> | null;
    if (had?.v !== WRITTEN) return null;
    const faces = Array.isArray(had?.faces) ? had.faces.filter((f) => Array.isArray(f) && f.length === FACE_NUMBERS && f.every(Number.isFinite)) : [];
    // A count nobody can read is a closed way, not an open one.
    return faces.length ? { v: WRITTEN, faces, misses: Number.isInteger(had?.misses) && had!.misses! >= 0 ? had!.misses! : FACE_TRIES, ...(Number.isFinite(had?.strongAt) ? { strongAt: had!.strongAt } : {}) } : null;
  } catch { return null; }
}
export const knownFace = (faces: Face[]): KnownFace => ({ v: WRITTEN, faces, misses: 0 });
/**
 * No blink is asked for a day after a stronger way opened the app, as phones do it with a face seen by the camera alone. A miss since then, a day gone by, or a clock that was put back:
 * the blink again. The price: in that time a good photo of the face could open it, so the phone's own lock stands before it.
 */
export const STRONG_FOR_MS = 24 * 3600_000;
export const needsNoBlink = (known: KnownFace, now: number): boolean => known.misses === 0 && known.strongAt !== undefined && now >= known.strongAt && now - known.strongAt < STRONG_FOR_MS;
export const isFaceOpen = (known: KnownFace | null): boolean => !!known && known.misses < FACE_TRIES;
