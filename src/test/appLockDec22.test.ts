import { describe, expect, it } from "vitest";
import { isLockedAfter, LOCK_AFTER, lockAfterWords, readLockAfter, recognised, toBytes, toText, USUAL_LOCK_AFTER, type Answer, type Asked } from "@/utils/appLock";

/**
 * The lock of the DTS Money app (2026-12-22): when it asks again, and which answer of the phone opens it. The screens around it are in
 * `moneyAppDec22.test.tsx`.
 */
const MIN = 60_000, NOW = 1_797_990_000_000;

describe("when the app asks again", () => {
  it("is locked when it was never open, or the clock of the phone went backwards", () => {
    expect(isLockedAfter(null, NOW, 60)).toBe(true);
    expect(isLockedAfter(Number.NaN, NOW, 60)).toBe(true);
    expect(isLockedAfter(NOW + 1000, NOW, 60)).toBe(true);
  });
  it("stays open within the time that was chosen, and locks at its end", () => {
    expect(isLockedAfter(NOW - 59_000, NOW, 1)).toBe(false);
    expect(isLockedAfter(NOW - MIN, NOW, 1)).toBe(true);
    expect(isLockedAfter(NOW - 14 * MIN, NOW, 15)).toBe(false);
    expect(isLockedAfter(NOW - 15 * MIN, NOW, 15)).toBe(true);
  });
  it("locks at once when that was chosen", () => expect(isLockedAfter(NOW, NOW, 0)).toBe(true));
  it("takes only one of its own choices from what the phone kept", () => {
    for (const m of LOCK_AFTER) expect(readLockAfter(String(m))).toBe(m);
    for (const odd of [null, undefined, "", "3", "abc", "9999", {}]) expect(readLockAfter(odd)).toBe(USUAL_LOCK_AFTER);
  });
  it("says the choices in words", () => expect(LOCK_AFTER.map(lockAfterWords)).toEqual(["At once", "1 minute", "5 minutes", "15 minutes", "1 hour"]));
});

describe("the phone's answer", () => {
  const host = "dtsmoney.vercel.app", origin = `https://${host}`;
  const sha = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const asked = async (type: Asked["type"] = "webauthn.get"): Promise<Asked> => ({ type, origin, challenge: new Uint8Array(32).fill(7), hostHash: await sha(host) });
  const plain = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const TOUCHED = 0x01, KNOWN = 0x04;
  const answer = async (said: object = {}, flags = TOUCHED | KNOWN, at = host): Promise<Answer> => {
    const data = new Uint8Array(37);
    data.set(await sha(at), 0);
    data[32] = flags;
    const clientData = plain(new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge: toText(new Uint8Array(32).fill(7)), origin, ...said })));
    return { clientData, authData: plain(data) };
  };

  it("opens when the phone recognised the person", async () => expect(recognised(await answer(), await asked())).toBe(true));
  it("does not open for a touch alone, or for nothing at all", async () => {
    expect(recognised(await answer({}, TOUCHED), await asked())).toBe(false);
    expect(recognised(await answer({}, KNOWN), await asked())).toBe(false);
    expect(recognised(await answer({}, 0), await asked())).toBe(false);
  });
  it("does not open for an answer to another question, from another page, or of another kind", async () => {
    expect(recognised(await answer({ challenge: toText(new Uint8Array(32).fill(8)) }), await asked())).toBe(false);
    expect(recognised(await answer({ origin: "https://dtsmoney.example" }), await asked())).toBe(false);
    expect(recognised(await answer({ type: "webauthn.create" }), await asked())).toBe(false);
    expect(recognised(await answer({}, TOUCHED | KNOWN, "other.vercel.app"), await asked())).toBe(false);
  });
  it("does not open for something it cannot read", async () => {
    const good = await answer(), q = await asked();
    expect(recognised({ ...good, clientData: plain(new TextEncoder().encode("{")) }, q)).toBe(false);
    expect(recognised({ ...good, authData: new ArrayBuffer(12) }, q)).toBe(false);
    expect(recognised({ ...good, authData: null }, q)).toBe(false);
  });
  it("takes an older phone's word only while the lock is being set up", async () => {
    const said = await answer({ type: "webauthn.create" });
    expect(recognised({ clientData: said.clientData }, await asked("webauthn.create"))).toBe(true);
    expect(recognised(said, await asked("webauthn.create"))).toBe(true);
  });
  it("writes a key's name and reads it back, whatever is in it", () => {
    for (const n of [0, 1, 16, 31, 32, 64]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 251) % 256);
      expect(toText(bytes)).not.toMatch(/[+/=]/);
      expect([...toBytes(toText(bytes))]).toEqual([...bytes]);
    }
  });
});
