/**
 * ── The app's own PIN (2026-12-24) ──
 *
 * The owner: "face, thumb or PIN, whichever works opens it, and easily". The PIN is the way that always works: in the dark, without internet, with
 * wet hands. It opens this app on this phone and nothing else, so what is kept is salted and slow to try out, and five misses close it until the
 * phone's lock, the face or the DTS password opened the app.
 *
 * Pure: which PIN is taken, what is kept of it, and when it is closed.
 */
export const PIN_LENGTH = 4;
export const PIN_TRIES = 5;
/** So slow that trying all of them takes time, and so quick that nobody notices it once. */
const ROUNDS = 200_000;

export interface KeptPin { salt: string; hash: string; rounds: number; /** Wrong ones since the app was last opened, whatever way. */ misses: number }

export const isPin = (text: string): boolean => new RegExp(`^\\d{${PIN_LENGTH}}$`).test(text);
/** The first ones anybody would try: 0000, 1234, 4321, 1212. */
export function isEasyPin(pin: string): boolean {
  const steps = [...pin].slice(1).map((d, i) => Number(d) - Number(pin[i]));
  return steps.every((s) => s === steps[0] && Math.abs(s) <= 1) || pin.slice(0, 2) === pin.slice(2);
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16));

async function hashOf(pin: string, salt: string, rounds: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(salt), iterations: rounds }, key, 256)));
}
export async function makePin(pin: string, rounds = ROUNDS): Promise<KeptPin> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await hashOf(pin, salt, rounds), rounds, misses: 0 };
}
export const fitsPin = async (known: KeptPin, pin: string): Promise<boolean> => isPin(pin) && (await hashOf(pin, known.salt, known.rounds)) === known.hash;

export function readPin(raw: string | null): KeptPin | null {
  try {
    const had = JSON.parse(raw ?? "null") as Partial<KeptPin> | null;
    if (!had || !/^[0-9a-f]{32}$/.test(had.salt ?? "") || !/^[0-9a-f]{64}$/.test(had.hash ?? "") || !Number.isInteger(had.rounds) || had.rounds! < 1) return null;
    // A count nobody can read is a closed way, not an open one.
    return { salt: had.salt!, hash: had.hash!, rounds: had.rounds!, misses: Number.isInteger(had.misses) && had.misses! >= 0 ? had.misses! : PIN_TRIES };
  } catch { return null; }
}
export const pinTriesLeft = (known: KeptPin | null): number => (known ? Math.max(0, PIN_TRIES - known.misses) : 0);
