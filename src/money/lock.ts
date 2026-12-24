import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { auth } from "@/services/firebase";
import { MONEY_APP_NAME } from "@/utils/moneyApp";
import { readLockAfter, recognised, toBytes, toText, type Asked, type LockAfter } from "@/utils/appLock";
import { kept } from "@/money/device";
import { forgetFace } from "@/money/face";
import { forgetPin } from "@/money/pin";

/**
 * Setting and opening the lock on this device (the rules are in `utils/appLock`). The phone keeps the key and the face; this app keeps only
 * the key's name, per person.
 */

/** `off`: a computer on which the person chose no lock. A phone always has one. */
export type Way = "phone" | "password" | "off";
export interface LockKept { way: Way; /** The name of the key the phone made. */ key?: string }

const KEY = (uid: string) => `dts.money.lock.${uid}`;
const AFTER = "dts.money.lockAfter";

export function readLock(uid: string): LockKept | null {
  try {
    const had = JSON.parse(kept.get(KEY(uid)) ?? "null") as LockKept | null;
    return had?.way === "password" || had?.way === "off" || (had?.way === "phone" && had.key) ? had : null;
  } catch { return null; }
}
/** Without a lock (none chosen, or signed out) the face and the PIN go as well: they open nothing any more. */
export function keepLock(uid: string, lock: LockKept | null): void {
  kept.set(KEY(uid), lock && JSON.stringify(lock));
  if (!lock || lock.way === "off") { forgetFace(uid); forgetPin(uid); }
}
export const lockAfter = (): LockAfter => readLockAfter(kept.get(AFTER));
export const keepLockAfter = (m: LockAfter): void => kept.set(AFTER, String(m));

/** Can this phone recognise its owner for a web app? Not when it has no screen lock at all. */
export async function phoneCanCheck(): Promise<boolean> {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

/** The page's host as the phone signs it. Worked out at the start: an older iPhone asks only inside the tap itself, and waiting for this first would be after it. */
let hostHash: Uint8Array | undefined;
const hashing = (async () => (hostHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(location.hostname)))))();
hashing.catch(() => undefined); // said where it is asked for

const question = (type: Asked["type"], host: Uint8Array): Asked => ({ type, origin: location.origin, challenge: crypto.getRandomValues(new Uint8Array(32)), hostHash: host });

let asking: AbortController | null = null;
export const isAsking = (): boolean => asking !== null;
/** When the phone last said yes, and the question that is still open, for whoever has to wait for its end (`useAppLock`). */
let saidYes = 0, open: Promise<unknown> | null = null;
export const phoneSaidYes = (): number => saidYes;
export const openQuestion = (): Promise<unknown> | null => (asking ? open : null);
/** Another way was chosen: the phone's own window closes, and what it still answers counts for nothing. */
export const stopAsking = (): void => { asking?.abort(); asking = null; };

/** One question to the phone at a time. False = nobody was recognised, the phone could not, or something else was asked since. */
async function put(run: (signal: AbortSignal) => Promise<boolean>): Promise<boolean> {
  stopAsking();
  const mine = asking = new AbortController();
  const end = (async () => {
    try {
      const yes = await run(mine.signal) && !mine.signal.aborted;
      if (yes) saidYes = Date.now();
      return yes;
    } catch { return false; } finally { if (asking === mine) asking = null; }
  })();
  open = end;
  return end;
}

/** Asks the phone to know this person from now on. */
export const setPhoneLock = (who: { uid: string; name: string; email: string }): Promise<boolean> => put(async (signal) => {
  const asked = question("webauthn.create", hostHash ?? await hashing);
  const made = await navigator.credentials.create({
    signal,
    publicKey: {
      rp: { name: MONEY_APP_NAME },
      user: { id: new TextEncoder().encode(who.uid).slice(0, 64), name: who.email || who.name, displayName: who.name },
      challenge: asked.challenge,
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      // A key that lives on this phone alone, asked for by its name: nothing to choose from a list, nothing on other devices.
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      attestation: "none", timeout: 90_000,
    },
  }) as PublicKeyCredential | null;
  if (!made || signal.aborted) return false;
  const answer = made.response as AuthenticatorAttestationResponse;
  if (!recognised({ clientData: answer.clientDataJSON, authData: answer.getAuthenticatorData?.() }, asked)) return false;
  keepLock(who.uid, { way: "phone", key: toText(made.rawId) });
  return true;
});

/** Asks the phone who is holding it. */
export const openWithPhone = (key: string): Promise<boolean> => put(async (signal) => {
  const asked = question("webauthn.get", hostHash ?? await hashing);
  const got = await navigator.credentials.get({
    signal,
    publicKey: { challenge: asked.challenge, allowCredentials: [{ type: "public-key", id: toBytes(key), transports: ["internal"] }], userVerification: "required", timeout: 90_000 },
  }) as PublicKeyCredential | null;
  if (!got || got.id !== key) return false;
  const answer = got.response as AuthenticatorAssertionResponse;
  return recognised({ clientData: answer.clientDataJSON, authData: answer.authenticatorData }, asked);
});

/** Why the DTS password did not open it, or null when it did. Needs the internet. */
export async function openWithPassword(password: string): Promise<string | null> {
  const user = auth.currentUser;
  if (!user?.email) return "Sign out and sign in again.";
  try {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    return null;
  } catch (e) { return authWords(e, "That is not the password."); }
}

const WRONG = ["auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email", "auth/missing-password"];

/** Firebase's codes in plain words. */
export function authWords(e: unknown, wrong: string): string {
  const code = String((e as { code?: unknown } | null)?.code ?? "");
  if (WRONG.includes(code)) return wrong;
  if (code === "auth/too-many-requests") return "Too many tries. Wait a few minutes and try again.";
  if (code === "auth/network-request-failed") return "No internet. Check the connection and try again.";
  if (code === "auth/user-disabled") return "This login is switched off. Ask the main admin.";
  return "That did not work. Try again.";
}
