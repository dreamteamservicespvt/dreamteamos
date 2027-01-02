/** The upload reminder (2027-01-02): who is told, when, and when it ends. In-memory Firestore; nothing leaves this test. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, __all, __reset, __seed } from "./memoryFirestore";

const h = vi.hoisted(() => ({ pushed: [] as { data: { title: string } }[] }));
vi.mock("firebase-admin", async () => {
  const mem = await import("./memoryFirestore");
  const wrap = (d: { id: string; exists: () => boolean; data: () => unknown }) => ({ id: d.id, exists: d.exists(), data: () => d.data() });
  const noBlanks = (v: unknown, at = ""): void => {
    if (v === undefined) throw new Error(`undefined in ${at}`);
    if (Array.isArray(v)) v.forEach((x, i) => noBlanks(x, `${at}.${i}`));
    else if (v && Object.getPrototypeOf(v) === Object.prototype) Object.entries(v as object).forEach(([k, x]) => noBlanks(x, `${at}.${k}`));
  };
  const docRef = (path: string) => {
    const ref = mem.doc(null, path);
    return {
      get: async () => wrap(await mem.getDoc(ref)),
      set: async (d: Record<string, unknown>, o?: { merge?: boolean }) => { noBlanks(d, path); await mem.setDoc(ref, d, o); },
      create: async (d: Record<string, unknown>) => {
        noBlanks(d, path);
        if ((await mem.getDoc(ref)).exists()) throw Object.assign(new Error("6 ALREADY_EXISTS"), { code: 6 });
        await mem.setDoc(ref, d);
      },
      update: async (d: Record<string, unknown>) => { noBlanks(d, path); await mem.updateDoc(ref, d); },
      delete: async () => mem.deleteDoc(ref),
    };
  };
  const col = (path: string, filters: ReturnType<typeof mem.where>[] = []) => ({
    where: (f: string, op: string, v: unknown) => col(path, [...filters, mem.where(f, op, v)]),
    doc: (id: string) => docRef(`${path}/${id}`),
    get: async () => ({ docs: (await mem.getDocs(mem.query(mem.collection(null, path), ...filters))).docs.map(wrap) }),
  });
  const db = { collection: (p: string) => col(p), getAll: async (...refs: ReturnType<typeof docRef>[]) => Promise.all(refs.map((r) => r.get())) };
  return { default: {
    apps: [{}], initializeApp: () => undefined, credential: { cert: () => ({}) },
    firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: mem.serverTimestamp }, Timestamp: { fromMillis: (ms: number) => mem.Timestamp.fromMillis(ms) } }),
    messaging: () => ({ sendEachForMulticast: async (m: (typeof h.pushed)[number] & { tokens: string[] }) => { h.pushed.push(m); return { responses: m.tokens.map(() => ({ success: true })) }; } }),
  } };
});

import admin from "firebase-admin";
import { remindUploads } from "../../api/_uploadReminder";
import { missingInDrive } from "@/utils/driveReminder";
import { needsDriveUpload } from "@/utils/driveUpload";
import { SERVICE_CATALOG } from "@/utils/serviceCatalog";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const run = (s: string) => remindUploads(admin.firestore() as never, Date.parse(`${s}:00+05:30`));
const bells = () => (Object.values(__all("notifications")) as Row[]).map((n) => ("data" in n && typeof n.data === "object" ? n.data : n) as Row);
const job = (id: string, o: Row = {}) => __seed(`work_assignments/${id}`, { status: "completed", category: "promotional", businessName: `Shop ${id}`, uniqueId: `P${id}`, assignedTo: "m1", completedDate: "2026-12-31", ...o });

beforeEach(() => {
  __reset(); h.pushed.length = 0;
  __seed("users/m1", { role: "tech_member", name: "Ravi", isActive: true });
  __seed("users/gone", { role: "tech_member", name: "Left", isActive: false });
  __seed("users/out", { role: "tech_member", name: "Outside", isActive: true, externalCreator: true });
  __seed("fcmTokens/t1", { userId: "m1", token: "t1" });
});

describe("the upload reminder", () => {
  it("morning and evening, once each, one line with the oldest first, until the file is uploaded", async () => {
    job("2"); job("1", { completedDate: "2026-12-20", status: "verified" });
    expect(await run("2027-01-02T08:30")).toBe(1);
    expect(bells()).toMatchObject([{ userId: "m1", type: "drive_upload", link: "/tech/my-work", read: false, title: "2 files are not in Drive yet", message: 'P1 Shop 1, P2 Shop 2. Open My Work, upload and tap "It\'s uploaded".' }]);
    expect(await run("2027-01-02T08:45")).toBe(0);
    expect(await run("2027-01-02T14:30")).toBe(0);
    expect(await run("2027-01-02T18:30")).toBe(1);
    expect(h.pushed).toHaveLength(2);
    job("1", { completedDate: "2026-12-20", driveUploadedAt: Timestamp.fromMillis(1) });
    expect(await run("2027-01-03T08:30")).toBe(1);
    expect(bells().at(-1)?.title).toBe("Upload your video to Drive");
    job("2", { driveUploadedAt: Timestamp.fromMillis(1) });
    expect(await run("2027-01-03T18:30")).toBe(0);
  });
  it("nobody else: work in hand, a service, somebody who left, an outside creator, very old work", async () => {
    job("a", { status: "in_progress" }); job("b", { category: "website" }); job("c", { assignedTo: "gone" }); job("d", { assignedTo: "out" }); job("e", { completedDate: "2026-11-01" });
    expect(await run("2027-01-02T08:30")).toBe(0);
  });
  it("means the same jobs as the upload card in My Work", () => {
    for (const category of ["wishes", ...SERVICE_CATALOG.map((c) => c.key)])
      for (const status of ["assigned", "editing", "completed", "verified"])
        for (const more of [{}, { driveUploadedAt: 1 }, { completedDate: "2026-10-01" }, { completedDate: undefined }, { tracks: ["ad_creation"] }]) {
          const j = { id: "x", category, status, completedDate: "2026-12-01", ...more } as never;
          expect([category, status, more, missingInDrive(j)]).toEqual([category, status, more, needsDriveUpload(j)]);
        }
  });
});
