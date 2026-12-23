import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));
vi.mock("firebase/auth", () => ({ signOut: async () => undefined }));
vi.mock("firebase/firestore", () => ({ waitForPendingWrites: async () => undefined, terminate: async () => undefined, clearIndexedDbPersistence: async () => undefined }));
vi.mock("@/money/push", () => ({ unlistPhone: async () => undefined }));
vi.mock("@/money/lock", () => ({ keepLock: vi.fn() }));
const kept = vi.hoisted(() => ({ talk: null as string | null }));
vi.mock("@/services/nidhi/kept", () => ({ anyWaiting: async () => false, forgetNidhi: async () => undefined, sendKept: async () => undefined, talkOf: () => kept.talk }));
import { leave } from "@/money/leave";
import type { Question } from "@/components/money/screen";

/** Signing out of DTS Money: what was told to Nidhi and saved by nobody is only on this phone (2026-12-23). */
describe("signing out", () => {
  const asked = async () => { const ask = vi.fn(async (_q: Question) => false); await leave("boss", ask); return ask.mock.calls[0][0]; };
  beforeEach(() => { kept.talk = null; });
  it("nothing waits: the plain question", async () => { expect(await asked()).toMatchObject({ title: "Sign out?", calm: true }); kept.talk = "{broken"; expect((await asked()).title).toBe("Sign out?"); });
  it("entries nobody saved are named first", async () => {
    kept.talk = JSON.stringify({ drafts: [{}] }); expect((await asked()).title).toBe("An entry is not saved yet");
    kept.talk = JSON.stringify({ drafts: [{}, {}] }); const two = await asked(); expect(two.title).toBe("2 entries are not saved yet"); expect(two.calm).toBeUndefined();
  });
});
