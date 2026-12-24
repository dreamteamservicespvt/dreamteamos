/** `api/late-work` (2026-12-24): the daily check on the in-memory Firestore behind a stand-in for firebase-admin. Nothing leaves this test. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, __all, __read, __reset, __seed } from "./memoryFirestore";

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
import { runLateWork } from "../../api/late-work";

const at = (s: string) => Date.parse(`${s}:00+05:30`);
const stamp = (s: string) => Timestamp.fromMillis(at(s));
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = (p: string) => __read(p) as Row;
const run = (s: string) => runLateWork(admin.firestore() as never, at(s));
const bells = (uid: string) => (Object.values(__all("notifications")) as Row[]).map((n) => ("data" in n && typeof n.data === "object" ? n.data : n) as Row).filter((n) => n.userId === uid).map((n) => String(n.title));

beforeEach(() => {
  __reset(); h.pushed.length = 0;
  __seed("users/a1", { role: "tech_admin", name: "Admin", isActive: true });
  __seed("users/l1", { role: "tech_team_leader", name: "Lead", isActive: true, createdBy: "a1" });
  __seed("users/m1", { role: "tech_member", name: "Ravi", isActive: true, createdBy: "a1" });
  __seed("fcmTokens/t1", { userId: "m1", token: "t1" });
  __seed("app_settings/late_work", { enabled: true, doneDay: "2027-01-10" });
  __seed("work_assignments/j1", {
    status: "in_progress", category: "website", businessName: "Shop", assignedTo: "m1", assignedBy: "l1", assignedAt: stamp("2027-01-06T18:00"),
    promise: { hours: 120, dueAt: stamp("2027-01-11T18:00") },
  });
});

describe("the daily check", () => {
  it("a website five days late: three warnings, then absents; a second run changes nothing", async () => {
    // Mon 11 Jan is the first late day.
    for (const [n, day] of ["12", "13", "14"].entries()) {
      expect(await run(`2027-01-${day}T08:30`)).toMatchObject({ counts: 1 });
      expect(bells("m1")).toContain(`Late work: warning ${n + 1} of 3`);
    }
    expect(__read("attendance/m1_2027-01-13")).toBeUndefined();
    __seed("attendance/m1_2027-01-14", { memberId: "m1", date: "2027-01-14", status: "full" });
    await run("2027-01-15T08:30");
    expect(read("attendance/m1_2027-01-14")).toMatchObject({ status: "penalty_absent", before: "full", month: "2027-01" });
    expect(bells("m1")).toContain("Marked absent: 14 Jan");
    const before = JSON.stringify([bells("m1").length, h.pushed.length, read("attendance/m1_2027-01-14")]);
    expect(await run("2027-01-15T14:30")).toMatchObject({ days: [], counts: 0 });
    expect(JSON.stringify([bells("m1").length, h.pushed.length, read("attendance/m1_2027-01-14")])).toBe(before);
    expect(bells("a1")).toContain("Late work on 14 Jan: 1");
    expect(bells("l1")).toContain("Late work on 14 Jan: 1");
  });
  it("catches up missed days with the same answer, skipping Sunday and a holiday", async () => {
    __seed("holidays/2027-01-14", { name: "Bhogi" });
    expect(await run("2027-01-18T08:30")).toMatchObject({ counts: 5 });
    expect(__read("late_strikes/m1_website_2027-01-17")).toBeUndefined();
    expect(__read("late_strikes/m1_website_2027-01-14")).toBeUndefined();
    expect(read("attendance/m1_2027-01-15").status).toBe("penalty_absent");
  });
  it("forgiven, the absent is lifted by the next run; a leave approved later takes the count away", async () => {
    await run("2027-01-16T08:30");
    const first = read("late_strikes/m1_website_2027-01-11");
    __seed("late_strikes/m1_website_2027-01-11", { ...first, removed: { byUid: "l1", byName: "Lead", at: 1, why: "ok" } });
    __seed("attendance/m1_2027-01-15", { memberId: "m1", date: "2027-01-15", status: "leave" });
    await run("2027-01-16T14:30");
    expect(__read("attendance/m1_2027-01-14")).toBeUndefined();
    expect(read("late_strikes/m1_website_2027-01-15").removed).toMatchObject({ auto: true });
    expect(read("attendance/m1_2027-01-15").status).toBe("leave");
  });
  it("the trial week shows and never marks; nothing before 25 December is counted", async () => {
    __seed("app_settings/late_work", { enabled: true });
    __seed("work_assignments/j1", { ...read("work_assignments/j1"), assignedAt: stamp("2026-12-20T18:00"), promise: { hours: 24, dueAt: stamp("2026-12-25T09:00") } });
    __seed("work_assignments/old", { ...read("work_assignments/j1"), category: "promotional", promise: { hours: 24, dueAt: stamp("2026-12-20T09:00") } });
    await run("2027-01-01T08:30");
    const all = Object.keys(__all("late_strikes")).length;
    expect(all).toBe(6); // 25 to 31 December without Sunday the 27th, the website only
    expect(read("late_strikes/m1_website_2026-12-31").trial).toBe(true);
    expect(Object.keys(__all("attendance"))).toHaveLength(0);
    expect(bells("m1")).toContain("Late work (trial week)");
  });
  it("switched off, days pass uncounted and are not looked back at", async () => {
    __seed("app_settings/late_work", { enabled: false, doneDay: "2027-01-10" });
    expect(await run("2027-01-14T08:30")).toMatchObject({ off: true, counts: 0 });
    __seed("app_settings/late_work", { ...read("app_settings/late_work"), enabled: true });
    expect(await run("2027-01-15T08:30")).toMatchObject({ days: ["2027-01-14"], counts: 1 });
  });
  it("says it before it is late, once, and reminds the leader of clients who hold work", async () => {
    __seed("app_settings/late_work", { enabled: true, doneDay: "2027-01-09" });
    __seed("orders/o1", { status: "assigned", businessName: "Hotel", clientHold: { since: at("2027-01-10T09:00") } });
    expect(await run("2027-01-11T08:30")).toMatchObject({ soon: 1 });
    expect(await run("2027-01-11T14:30")).toMatchObject({ soon: 0 });
    expect(bells("m1")).toEqual(["Deliver before it is late"]);
    expect(bells("l1")).toEqual(["1 client is holding work"]);
  });
  it("waiting for the client: nobody is counted", async () => {
    __seed("work_assignments/j1", { ...read("work_assignments/j1"), clientHold: { since: at("2027-01-11T09:00") } });
    expect(await run("2027-01-14T08:30")).toMatchObject({ counts: 0 });
  });
});
