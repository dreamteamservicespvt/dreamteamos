/** The daily streak (2026-12-30): the rules, and `api/daily-streak` on the in-memory Firestore. Nothing leaves this test. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, __all, __read, __reset, __seed } from "./memoryFirestore";

vi.mock("firebase-admin", async () => {
  const mem = await import("./memoryFirestore");
  const wrap = (d: { id: string; exists: () => boolean; data: () => unknown }) => ({ id: d.id, exists: d.exists(), data: () => d.data() });
  const docRef = (path: string) => {
    const ref = mem.doc(null, path);
    return {
      get: async () => wrap(await mem.getDoc(ref)),
      set: async (d: Record<string, unknown>, o?: { merge?: boolean }) => mem.setDoc(ref, d, o),
      create: async (d: Record<string, unknown>) => {
        if ((await mem.getDoc(ref)).exists()) throw Object.assign(new Error("6 ALREADY_EXISTS"), { code: 6 });
        await mem.setDoc(ref, d);
      },
      delete: async () => mem.deleteDoc(ref),
    };
  };
  const col = (path: string, filters: ReturnType<typeof mem.where>[] = []) => ({
    where: (f: string, op: string, v: unknown) => col(path, [...filters, mem.where(f, op, v)]),
    doc: (id: string) => docRef(`${path}/${id}`),
    get: async () => ({ docs: (await mem.getDocs(mem.query(mem.collection(null, path), ...filters))).docs.map(wrap) }),
  });
  type Ref = ReturnType<typeof docRef>;
  const db = {
    collection: (p: string) => col(p),
    runTransaction: async (fn: (t: unknown) => Promise<unknown>) => {
      const writes: (() => Promise<unknown>)[] = [];
      await fn({ get: (r: Ref) => r.get(), set: (r: Ref, d: Record<string, unknown>, o?: { merge?: boolean }) => { writes.push(() => r.set(d, o)); } });
      for (const w of writes) await w();
    },
  };
  return { default: {
    apps: [{}], initializeApp: () => undefined, credential: { cert: () => ({}) },
    firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: mem.serverTimestamp } }),
    messaging: () => ({ sendEachForMulticast: async () => ({ responses: [] }) }),
  } };
});

import admin from "firebase-admin";
import { close, remind, settleAll, update } from "../../api/daily-streak";
import {
  certificateNumber, currentStreak, dayPercent, judgeDay, mondayOf, rankBoard, readProgress, reminderFor, weekEarned, type ReminderFacts, type StreakRow,
} from "@/utils/dailyStreak";
import { weekWords } from "@/utils/certificateArt";

const at = (s: string) => Date.parse(`${s}:00+05:30`);
const stamp = (s: string) => Timestamp.fromMillis(at(s));
const db = () => admin.firestore() as never;
const none = new Set<string>();
const book = (...days: string[]) => ({ days: Object.fromEntries(days.map((d) => [d, 3])), off: [] as string[] });
// Mon 4 – Sat 9 January 2027.
const WEEK = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];

describe("the rules", () => {
  const day = (over = {}) => ({ date: "2027-01-04", items: [{ id: "a", text: "Reel", status: "done" }], plannedMs: at("2027-01-04T10:00"), reportedMs: at("2027-01-04T18:30"), ...over });
  it("a day is kept only with a morning plan, all works and the same day's report", () => {
    expect(judgeDay(day())).toBe("kept");
    expect(judgeDay(day({ plannedMs: at("2027-01-04T13:00") }))).toBe("kept");
    expect(judgeDay(day({ plannedMs: at("2027-01-04T13:01") }))).toBe("late_plan");
    expect(judgeDay(day({ plannedMs: at("2027-01-05T10:00") }))).toBe("no_plan");
    expect(judgeDay(day({ items: [] }))).toBe("no_plan");
    expect(judgeDay(day({ items: [{ id: "a", text: "Reel", status: "done" }, { id: "b", text: "Poster", status: "not_done" }] }))).toBe("not_all_done");
    expect(judgeDay(day({ reportedMs: null }))).toBe("no_report");
    expect(judgeDay(day({ reportedMs: at("2027-01-05T00:05") }))).toBe("no_report");
  });
  it("counts over Sunday, holidays and leave; a missed day starts it again; today still open breaks nothing", () => {
    expect(currentStreak(book("2027-01-08", "2027-01-09", "2027-01-11"), "2027-01-11", none)).toBe(3);
    expect(currentStreak(book("2027-01-08", "2027-01-09"), "2027-01-11", none)).toBe(2);
    expect(currentStreak(book("2027-01-08", "2027-01-09"), "2027-01-12", none)).toBe(0);
    expect(currentStreak(book("2027-01-05", "2027-01-07"), "2027-01-07", new Set(["2027-01-06"]))).toBe(2);
    expect(currentStreak({ ...book("2027-01-05", "2027-01-07"), off: ["2027-01-06"] }, "2027-01-07", none)).toBe(2);
    expect(currentStreak(book("2027-01-05", "2027-01-07"), "2027-01-07", none)).toBe(1);
  });
  it("a week is earned on its last working day, never with a gap or mostly on leave", () => {
    expect(mondayOf("2027-01-10")).toBe("2027-01-04");
    expect(weekEarned(book(...WEEK), WEEK[0], WEEK[5], none)).toEqual({ from: WEEK[0], to: WEEK[5], days: 6, tasks: 18 });
    expect(weekEarned(book(...WEEK.slice(0, 5)), WEEK[0], WEEK[4], none)).toBeNull();
    expect(weekEarned(book(...WEEK.slice(0, 5)), WEEK[0], "2027-01-10", none)).toBeNull();
    expect(weekEarned(book(...WEEK.slice(0, 5)), WEEK[0], WEEK[4], new Set([WEEK[5]]))?.days).toBe(5);
    expect(weekEarned({ ...book(...WEEK.slice(0, 5)), off: [WEEK[5]] }, WEEK[0], WEEK[5], none)?.days).toBe(5);
    expect(weekEarned({ ...book(...WEEK.slice(0, 3)), off: WEEK.slice(3) }, WEEK[0], WEEK[5], none)).toBeNull();
  });
  it("the bar: completed = 100, the AI's reading below that; an odd answer is refused or kept in bounds", () => {
    const items = [{ id: "a", text: "Reel", status: "done" }, { id: "b", text: "Poster" }];
    expect(dayPercent(items, null)).toBe(50);
    const p = readProgress({ items: [{ n: 2, percent: 250 }], line: "Good", next: "Poster" }, items, null, 5);
    expect(p?.items).toEqual({ a: { percent: 100 }, b: { percent: 100 } });
    expect(dayPercent(items, p)).toBe(98);
    expect(readProgress({ items: "x" }, items, null, 5)).toBeNull();
    expect(readProgress({ items: [] }, items, { at: 1, line: "", next: "", items: { b: { percent: 40 } } }, 5)?.items.b.percent).toBe(40);
  });
  it("reminders follow the progress, and leave people on pace alone", () => {
    const f = (o: Partial<ReminderFacts>): ReminderFacts => ({ name: "Ravi Kumar", minute: 14 * 60, planned: true, percent: 0, done: 0, total: 4, reported: false, streak: 5, open: ["Silks reel"], ...o });
    expect(reminderFor(f({ planned: false, total: 0, minute: 11 * 60 }))?.kind).toBe("plan");
    expect(reminderFor(f({ planned: false, total: 0 }))).toBeNull();
    expect(reminderFor(f({}))?.kind).toBe("start");
    expect(reminderFor(f({ percent: 10 }))?.kind).toBe("behind");
    expect(reminderFor(f({ percent: 45 }))).toBeNull();
    expect(reminderFor(f({ minute: 18 * 60, percent: 75, done: 3 }))?.message).toContain("5-day streak");
    expect(reminderFor(f({ minute: 18 * 60, percent: 100, done: 4, open: [] }))?.kind).toBe("send_report");
    expect(reminderFor(f({ minute: 18 * 60, percent: 100, done: 4, reported: true, open: [] }))).toBeNull();
    expect(reminderFor(f({ minute: 23 * 60 }))).toBeNull();
  });
  it("the board shares a place between equals; the certificate's words and number", () => {
    const r = (name: string, current: number, best = current) => ({ name, current, best, total: best });
    expect(rankBoard([r("B", 2), r("A", 2), r("C", 5), r("D", 0)]).map((x) => [x.name, x.place])).toEqual([["C", 1], ["A", 2], ["B", 2], ["D", 4]]);
    expect(weekWords("2026-12-28", "2027-01-02")).toBe("28 December 2026 to 2 January 2027");
    expect(weekWords("2027-01-04", "2027-01-09")).toBe("4 to 9 January 2027");
    expect(certificateNumber("m1", WEEK[0])).toMatch(/^DTS-DC-20270104-[0-9A-F]{4}$/);
  });
});

describe("the server", () => {
  const user = { id: "m1", role: "tech_member", name: "Ravi Kumar", createdBy: "a1", isActive: true };
  const row = (uid = "m1") => __read(`discipline_streaks/${uid}`) as unknown as StreakRow;
  const works = (status: string | null) => [{ id: "a", text: "Silks reel", status }, { id: "b", text: "Poster", status }];
  const kept = (uid: string, d: string) => __seed(`daily_ops/${uid}_${d}`, { uid, date: d, items: works("done"), plannedAt: stamp(`${d}T10:00`), planSubmittedAt: stamp(`${d}T15:00`), reportSubmittedAt: stamp(`${d}T18:30`) });
  const bells = (uid: string) => JSON.stringify(__all("notifications")).split(`"userId":"${uid}"`).length - 1;
  const silent = async () => null;
  beforeEach(() => {
    __reset();
    const { id: _id, ...m1 } = user;
    __seed("users/m1", m1);
    __seed("users/m2", { role: "tech_member", name: "Asha", createdBy: "a1", isActive: true });
    __seed("users/l1", { role: "tech_team_leader", name: "Asha Lead", createdBy: "a1", isActive: true, personalUid: "m2" });
    __seed("users/p1", { role: "tech_member", name: "Part", createdBy: "a1", isActive: true, employmentType: "part_time" });
    __seed("users/r1", { role: "tech_member", name: "Remote", createdBy: "a1", isActive: true });
    __seed("employee_profiles/r1", { workArrangement: "remote" });
    __seed("users/s1", { role: "sales_member", name: "Sales", createdBy: "a2", isActive: true });
  });

  it("settles the last days once a day: every member has a row, one per person, and only the tech team", async () => {
    WEEK.slice(0, 2).forEach((d) => kept("m1", d));
    expect(await settleAll(db(), at("2027-01-06T00:40"))).toEqual({ people: 2, certificates: 0 });
    expect(row()).toMatchObject({ current: 2, best: 2, total: 2, active: true, teamAdminUid: "a1" });
    expect(row("m2")).toMatchObject({ current: 0, name: "Asha" });
    expect(["l1", "p1", "r1", "s1"].map((u) => __read(`discipline_streaks/${u}`))).toEqual([undefined, undefined, undefined, undefined]);
    expect(await settleAll(db(), at("2027-01-06T09:00"))).toBeNull();
    // Nothing on the 6th: the streak ends, the best stays. Somebody who left goes off the board.
    __seed("users/m2", { role: "tech_member", name: "Asha", createdBy: "a1", isActive: false });
    await settleAll(db(), at("2027-01-07T00:40"));
    expect(row()).toMatchObject({ current: 0, best: 2, total: 2 });
    expect(row("m2").active).toBe(false);
  });
  it("Saturday's report makes the certificate, once", async () => {
    WEEK.slice(0, 5).forEach((d) => kept("m1", d));
    await settleAll(db(), at("2027-01-09T00:40"));
    kept("m1", WEEK[5]);
    const done = await close(db(), user as never, at("2027-01-09T18:31"));
    expect(done).toEqual({ verdict: "kept", current: 6, best: 6, certificate: "m1_2027-01-04" });
    expect(__read("discipline_certificates/m1_2027-01-04")).toMatchObject({ name: "Ravi Kumar", days: 6, tasks: 12, streak: 6, from: WEEK[0], to: WEEK[5] });
    expect(row().certificates).toBe(1);
    expect((await close(db(), user as never, at("2027-01-09T18:40"))).certificate).toBeNull();
    await settleAll(db(), at("2027-01-10T00:40"));
    expect(row()).toMatchObject({ current: 6, certificates: 1 });
    expect(bells("m1")).toBe(1);
  });
  it("a day not finished is not counted; finished later the same day it is", async () => {
    __seed("daily_ops/m1_2027-01-04", { uid: "m1", date: WEEK[0], items: works("not_done"), plannedAt: stamp("2027-01-04T10:00"), reportSubmittedAt: stamp("2027-01-04T18:00") });
    expect(await close(db(), user as never, at("2027-01-04T18:01"))).toMatchObject({ verdict: "not_all_done", current: 0 });
    kept("m1", WEEK[0]);
    expect(await close(db(), user as never, at("2027-01-04T20:01"))).toMatchObject({ verdict: "kept", current: 1 });
  });
  it("leave approved later is stepped over", async () => {
    kept("m1", WEEK[0]);
    kept("m1", WEEK[2]);
    __seed("attendance/m1_2027-01-05", { memberId: "m1", date: WEEK[1], status: "leave" });
    await settleAll(db(), at("2027-01-07T00:40"));
    expect(row()).toMatchObject({ current: 2, off: [WEEK[1]] });
  });
  it("the AI's reading is saved; a finished work is ticked; no answer changes nothing", async () => {
    __seed("daily_ops/m1_2027-01-04", { uid: "m1", date: WEEK[0], items: works(null), plannedAt: stamp("2027-01-04T10:00") });
    const now = at("2027-01-04T15:00");
    await expect(update(db(), user as never, "reel finished", now, silent)).rejects.toThrow("did not answer");
    let asked = "";
    await update(db(), user as never, "reel finished, poster half", now, async (_p, _s, u) => { asked = u; return { items: [{ n: 1, percent: 100 }, { n: 2, percent: 50, note: "Still open in the app" }], line: "Good pace.", next: "Finish the poster." }; });
    expect(asked).toContain("poster half");
    const d = __read("daily_ops/m1_2027-01-04") as never as { items: { status: string | null }[]; progress: never; aiChecks: number };
    expect(d.items.map((i) => i.status)).toEqual(["done", null]);
    expect(dayPercent(d.items as never, d.progress)).toBe(75);
    expect(d.aiChecks).toBe(1);
    await expect(update(db(), user as never, "again", now + 1000, silent)).rejects.toThrow("One moment");
  });
  it("reminders: once per hour slot, none on leave or before check-in, the AI's words when usable", async () => {
    __seed("daily_ops/m1_2027-01-04", { uid: "m1", date: WEEK[0], items: works(null), plannedAt: stamp("2027-01-04T10:00") });
    const say = async () => ({ reminders: [{ n: 1, title: "Ravi, time to start", message: "Open the silks reel now." }] });
    expect(await remind(db(), at("2027-01-04T13:40"), say)).toBe(1); // Asha has not checked in
    expect(JSON.stringify(__all("notifications"))).toContain("Open the silks reel now.");
    expect(await remind(db(), at("2027-01-04T13:50"), say)).toBe(0);
    __seed("attendance/m1_2027-01-04", { memberId: "m1", date: WEEK[0], status: "leave" });
    expect(await remind(db(), at("2027-01-04T16:10"), silent)).toBe(0);
    expect(await remind(db(), at("2027-01-10T11:00"), silent)).toBe(0); // Sunday
  });
});
