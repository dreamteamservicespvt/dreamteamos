/**
 * ── The lock of the DTS Money app (2026-12-22) ──
 *
 * The owner: "login with the phone's own ID, face, thumb; all of that security too". The app is locked every time it is opened, and again
 * after it was away for a while. It opens with the phone's own check (WebAuthn: face, finger, or the phone's PIN), else with the DTS password.
 *
 * What it guards against is somebody holding this phone. The book itself is guarded by the login and the Firestore rules, so the phone's
 * answer is checked right here; nothing about a face or a finger ever leaves the phone, not even to this app.
 *
 * Pure: when it locks, and whether the phone's answer is a real one.
 */

/** Minutes away from the app before it asks again; 0 = at once. */
export const LOCK_AFTER = [0, 1, 5, 15, 60] as const;
export type LockAfter = (typeof LOCK_AFTER)[number];
export const USUAL_LOCK_AFTER: LockAfter = 1;
export const readLockAfter = (raw: unknown): LockAfter => LOCK_AFTER.find((m) => String(m) === String(raw)) ?? USUAL_LOCK_AFTER;
export const lockAfterWords = (m: LockAfter): string => (m === 0 ? "At once" : m === 60 ? "1 hour" : `${m} minute${m === 1 ? "" : "s"}`);

/** Left open on a table with nobody touching it, it locks as well. */
export const IDLE_MINUTES = 10;

/** `left`: when the app was last in front of somebody. Unknown, or a clock that went backwards, counts as long ago. */
export const isLockedAfter = (left: number | null, now: number, after: LockAfter): boolean =>
  left === null || !Number.isFinite(left) || now < left || now - left >= after * 60_000;

// ── The phone's answer (WebAuthn) ──────────────────────────────────────────────────────────────────────────────────

export const toText = (bytes: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const toBytes = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export interface Asked { type: "webauthn.create" | "webauthn.get"; challenge: Uint8Array<ArrayBuffer>; origin: string; /** SHA-256 of the page's host. */ hostHash: Uint8Array }
/** What the phone sends back with either question. `authData` is missing on older phones when the lock is being set up. */
export interface Answer { clientData: ArrayBuffer; authData?: ArrayBuffer | null }

const PRESENT = 0x01, RECOGNISED = 0x04;

/**
 * Is this the phone's answer to OUR question, asked on this page a moment ago, and did it recognise the person? "Present" alone is a touch,
 * which any hand can give: that is not enough.
 */
export function recognised(answer: Answer, asked: Asked): boolean {
  let said: { type?: unknown; challenge?: unknown; origin?: unknown };
  try { said = JSON.parse(new TextDecoder().decode(answer.clientData)); } catch { return false; }
  if (said.type !== asked.type || said.challenge !== toText(asked.challenge) || said.origin !== asked.origin) return false;
  if (!answer.authData) return asked.type === "webauthn.create"; // the phone checked the person either way: "required" was asked
  const data = new Uint8Array(answer.authData);
  if (data.length < 37 || asked.hostHash.length !== 32 || !asked.hostHash.every((b, i) => b === data[i])) return false;
  const flags = data[32];
  return (flags & PRESENT) !== 0 && (flags & RECOGNISED) !== 0;
}
