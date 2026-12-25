/**
 * The seal of "My details": AES-GCM with a key of 256 bits, done on the device, before anything goes to the database (owner's order, 2026-12-25).
 *
 * WHERE THE KEY IS (decided before it was built):
 * - One key for the company's details and one for each person's own. The server makes it at the first call and keeps it in `money_vault_keys`, a
 *   collection no browser can read or write (no rule lets it, and the catch-all names it). `api/money` hands it only to somebody signed in who may
 *   open that part: `company` to the four money admins, their own to each person.
 * - On the device it is a CryptoKey that cannot be taken out again (`extractable: false`), kept in the browser's own store, so the details open at a
 *   bank's counter without internet. Signing out throws it away.
 * - A second phone: sign in, and the server hands over the same key. A phone is lost: change the DTS password. Nothing to remember, so nothing to lose.
 * - What it guards: copies of the database on phones and elsewhere, a rule that is wrong one day, other staff. What it does NOT guard: somebody with the
 *   server's own access has both. That is said in `money.md`.
 */

const bytesOf = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const textOf = (bytes: Uint8Array): string => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };

export interface Sealed { v: 1; iv: string; data: string }

/** The 32 bytes from the server → a key that can seal and open, and cannot be read out of the browser again. */
export async function toKey(b64: string): Promise<CryptoKey> {
  const raw = bytesOf(b64);
  if (raw.length !== 32) throw new Error("Not a key");
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Its place is sealed in with it: moved to another record or another owner, it does not open. */
const place = (owner: string, id: string): BufferSource => new TextEncoder().encode(`dts.money.details/1/${owner}/${id}`) as BufferSource;

export async function sealBytes(key: CryptoKey, owner: string, id: string, what: Uint8Array): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: place(owner, id) }, key, what as BufferSource);
  return { v: 1, iv: textOf(iv), data: textOf(new Uint8Array(data)) };
}

export const seal = (key: CryptoKey, owner: string, id: string, what: unknown): Promise<Sealed> => sealBytes(key, owner, id, new TextEncoder().encode(JSON.stringify(what)));

/** Null: another key, another place, or changed on the way. */
export async function unsealBytes(key: CryptoKey, owner: string, id: string, sealed: Pick<Sealed, "iv" | "data">): Promise<Uint8Array | null> {
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytesOf(sealed.iv) as BufferSource, additionalData: place(owner, id) }, key, bytesOf(sealed.data) as BufferSource)); } catch { return null; }
}
export async function unseal(key: CryptoKey, owner: string, id: string, sealed: Pick<Sealed, "iv" | "data">): Promise<unknown> {
  const plain = await unsealBytes(key, owner, id, sealed);
  try { return plain && JSON.parse(new TextDecoder().decode(plain)); } catch { return null; }
}
