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
  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (p: string) => col(p),
    // As the real one: gives back what the function returns, and two that touch the same row run one after the other.
    runTransaction: (fn: (t: unknown) => Promise<unknown>) => (queue = queue.catch(() => null).then(async () => {
      const writes: (() => Promise<unknown>)[] = [];
      const result = await fn({ get: (r: Ref) => r.get(), set: (r: Ref, d: Record<string, unknown>, o?: { merge?: boolean }) => { writes.push(() => r.set(d, o)); } });
      for (const w of writes) await w();
      return result;
    })),
  };
  return { default: {
    apps: [{}], initializeApp: () => undefined, credential: { cert: () => ({}) },
    firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: mem.serverTimestamp } }),
    messaging: () => ({ sendEachForMulticast: async () => ({ responses: [] }) }),
  } };
});

import admin from "firebase-admin";
import { buildMonthReport, monthGrid, nextHolidays, shiftMonth } from "@/utils/monthReport";
import { close, markReason, remind, report, settleAll, update } from "../../api/daily-streak";
import {
  certificateNumber, currentStreak, dayPercent, fireOf, nextFire, todayChance, judgeDay, mondayOf, rankBoard, readProgress, reminderFor, slotOf, weekEarned, type ReminderFacts, type StreakRow,
} from "@/utils/dailyStreak";
import { certificateWords, facePhoto, weekWords } from "@/utils/certificateArt";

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
  it("a week is earned on its last working day, 6 days less the holidays: never with a gap or a leave day", () => {
    expect(mondayOf("2027-01-10")).toBe("2027-01-04");
    expect(weekEarned(book(...WEEK), WEEK[0], WEEK[5], none)).toEqual({ from: WEEK[0], to: WEEK[5], days: 6, tasks: 18 });
    expect(weekEarned(book(...WEEK.slice(0, 5)), WEEK[0], WEEK[4], none)).toBeNull();
    expect(weekEarned(book(...WEEK.slice(0, 5)), WEEK[0], "2027-01-10", none)).toBeNull();
    expect(weekEarned(book(...WEEK.slice(0, 5)), WEEK[0], WEEK[4], new Set([WEEK[5]]))?.days).toBe(5);
    expect(weekEarned({ ...book(...WEEK.slice(0, 5)), off: [WEEK[5]] }, WEEK[0], WEEK[5], none)).toBeNull();
    expect(weekEarned({ ...book(...WEEK.slice(0, 3)), off: WEEK.slice(3) }, WEEK[0], WEEK[5], none)).toBeNull();
    expect(weekEarned(book(...WEEK.slice(0, 3)), WEEK[0], WEEK[5], new Set(WEEK.slice(3)))?.days).toBe(3);
    expect(weekEarned(book(), WEEK[0], WEEK[5], new Set(WEEK))).toBeNull();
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
    expect(reminderFor(f({ percent: 30 }))?.kind).toBe("behind");
    expect(reminderFor(f({ percent: 45 }))).toBeNull();
    expect(["10:59", "11:00", "12:29", "12:30", "15:40", "21:59", "22:00"].map((t) => slotOf(at(`2027-01-04T${t}`))?.slice(11) ?? null)).toEqual([null, "660", "660", "750", "930", "1200", null]);
    expect(reminderFor(f({ minute: 18 * 60, percent: 75, done: 3 }))?.message).toContain("5-day streak");
    expect(reminderFor(f({ minute: 18 * 60, percent: 100, done: 4, open: [] }))?.kind).toBe("send_report");
    expect(reminderFor(f({ minute: 18 * 60, percent: 100, done: 4, reported: true, open: [] }))).toBeNull();
    expect(reminderFor(f({ minute: 23 * 60 }))).toBeNull();
  });
  it("the board gives every place its own number; the certificate's words and number", () => {
    const r = (name: string, current: number, best = current) => ({ name, current, best, total: best, days: {} });
    expect(rankBoard([r("B", 2), r("A", 2), r("C", 5), r("D", 0)], "2027-01").map((x) => [x.name, x.place])).toEqual([["C", 1], ["A", 2], ["B", 3], ["D", 4]]);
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
    expect(done).toEqual({ verdict: "kept", current: 6, best: 6, certificate: "m1_2027-01-04", verifier: null });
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
  it("the month's first place gets the monthly certificate once, and the whole company is told", async () => {
    __seed("users/s1", { role: "sales_member", name: "Sales", isActive: true });
    ["2026-12-01", "2026-12-02", "2026-12-03"].forEach((d) => kept("m1", d));
    kept("m2", "2026-12-01");
    await settleAll(db(), at("2027-01-01T00:40"));
    expect(__read("discipline_certificates/m1_month_2026-12")).toMatchObject({ kind: "month", days: 3, from: "2026-12-01", to: "2026-12-31" });
    expect(__read("discipline_certificates/m2_month_2026-12")).toBeUndefined();
    const news = () => __all("notifications").filter((n) => JSON.stringify(n).includes("1st place"));
    expect(JSON.stringify(news())).toContain('"userId":"s1"');
    const n = news().length;
    await settleAll(db(), at("2027-01-02T00:40"));
    expect(news()).toHaveLength(n);
  });
  it("the award's notification carries the certificate's own picture, signed (owner)", async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = "{\"private_key\":\"test\"}";
    try {
      ["2026-12-01", "2026-12-02"].forEach((d) => kept("m1", d));
      await settleAll(db(), at("2027-01-01T00:40"));
      const award = __all("notifications").find((n) => JSON.stringify(n).includes("1st place")) as { image?: string };
      const link = new URL(String(award?.image));
      expect(link.pathname).toBe("/api/daily-streak");
      expect(link.searchParams.get("image")).toBe("m1_month_2026-12");
      const { sigOk } = await import("../../api/_certificateImage");
      expect(sigOk("m1_month_2026-12", link.searchParams.get("sig"))).toBe(true);
      expect(sigOk("m2_month_2026-12", link.searchParams.get("sig"))).toBe(false);
    } finally {
      delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    }
  });
  it("leave asked for keeps the streak at once, also past the paid allowance; rejected or work from home does not", async () => {
    kept("m1", WEEK[0]); kept("m1", WEEK[2]);
    const ask = (over = {}) => __seed("leave_requests/r1", { memberId: "m1", fromDate: WEEK[1], toDate: WEEK[1], status: "pending", ...over });
    const run = async (when: string) => { __seed("app_settings/daily_streak", {}); await settleAll(db(), at(when)); return row().current; };
    expect(await run("2027-01-07T00:40")).toBe(1);
    ask();
    expect(await run("2027-01-07T00:41")).toBe(2);
    __seed("attendance/m1_2027-01-05", { memberId: "m1", date: WEEK[1], status: "absent" });
    ask({ status: "approved" });
    expect(await run("2027-01-07T00:42")).toBe(2);
    for (const no of [{ status: "rejected" }, { status: "cancelled" }, { type: "work_from_home" }, { memberId: "m2" }]) { ask(no); expect(await run("2027-01-07T00:43")).toBe(1); }
    ask({ fromDate: WEEK[0], toDate: WEEK[3] });
    expect(await run("2027-01-07T00:44")).toBe(2);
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
  it("the certificate: formal words for the week, the photo cut around the face only where that is possible", () => {
    expect(certificateWords({ from: "2027-01-04", to: "2027-01-09" })).toBe("in recognition of exemplary discipline, consistency and commitment throughout the week of 4 to 9 January 2027.");
    expect(facePhoto("https://res.cloudinary.com/x/image/upload/v1/a.png")).toBe("https://res.cloudinary.com/x/image/upload/c_fill,g_face,w_840,h_1050,q_auto:best,f_jpg/v1/a.png");
    expect(facePhoto("https://example.com/a.png")).toBe("https://example.com/a.png");
  });
  it("the fire grows at 1, 7 and 30 days and says what comes next", () => {
    expect([0, 1, 6, 7, 29, 30].map(fireOf)).toEqual(["ember", "lit", "lit", "big", "big", "huge"]);
    expect([0, 4, 6, 7, 30].map(nextFire)).toEqual(["One full day makes this fire grow", "3 more days to a bigger fire", "1 more day to a bigger fire", "23 more days to the biggest fire", null]);
  });
  it("the time left is said only while today can still count", () => {
    const day = (t: string, plan: string | null, status: string | null, report: string | null = null, date = WEEK[0]) =>
      todayChance({ date, items: plan ? works(status) as never : [], plannedMs: plan ? at(`${date}T${plan}`) : null, reportedMs: report ? at(`${date}T${report}`) : null }, at(`${date}T${t}`));
    expect(day("11:30", null, null)).toEqual({ text: "1h 31m left to write today's plan", urgent: false });
    expect(day("13:00", null, null)?.text).toBe("1m left to write today's plan");
    expect(day("13:01", null, null)?.text).toContain("can no longer count");
    expect(day("15:00", "14:00", null)?.text).toContain("can no longer count");
    expect(day("15:00", "10:00", null)).toEqual({ text: "4h 0m left to finish 2 works and send the report", urgent: false });
    expect(day("09:30", "09:20", null)?.text).toBe("9h 0m left to finish 2 works and send the report");
    expect(day("09:30", null, null)?.text).toBe("Write today's plan by 1 PM");
    expect(day("18:59", "10:00", "done")).toEqual({ text: "1m left to send the report", urgent: true });
    expect(day("23:30", "10:00", "done")).toEqual({ text: "Office time is over. To count today, send the report tonight", urgent: true });
    expect(day("19:00", "10:00", "done", "18:30")?.text).toBe("Today is counted");
    expect(day("11:00", null, null, null, "2027-01-10")).toBeNull();
  });
  it("the month report: works, holidays, leave, missed days and what is still ahead", () => {
    const item = (id: string, status: string | null) => ({ id, text: id, status }) as never;
    const r = buildMonthReport("2027-01", [
      { date: "2027-01-04", items: [item("a", "done"), item("b", "done")], reportSubmittedAt: {} },
      { date: "2027-01-05", items: [item("c", "done"), item("d", "not_done")], removed: ["x"] },
      { date: "2026-12-30", items: [item("z", "done")] },
    ], "2027-01-08", new Map([["2027-01-14", "Sankranti"], ["2027-01-15", "Kanuma"], ["2027-01-01", "New Year"]]), { days: { "2027-01-04": 2 }, off: ["2027-01-06"] });
    const kind = (n: number) => r.days[n - 1].kind;
    expect([1, 2, 3, 4, 5, 6, 7, 8, 14].map(kind)).toEqual(["holiday", "none", "sunday", "worked", "worked", "leave", "none", "ahead", "holiday"]);
    expect(r).toMatchObject({ planned: 2, works: 4, completed: 3, percent: 75, kept: 1, missed: 2 });
    expect(r.days).toHaveLength(31);
    expect(monthGrid("2027-01").slice(0, 5)).toEqual([null, null, null, null, "2027-01-01"]);
    expect(nextHolidays(new Map([["2027-01-15", "Kanuma"], ["2027-01-01", "New Year"], ["2027-01-14", "Sankranti"]]), "2027-01-08").map((h) => h.label)).toEqual(["Sankranti", "Kanuma"]);
    expect([shiftMonth("2026-12", 1), shiftMonth("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
  });
  it("the month report: Tech Lead, admins and CEO only, one person's month; they are told once when a month ends", async () => {
    kept("m1", WEEK[0]);
    __seed("daily_ops/m1_2026-12-30", { uid: "m1", date: "2026-12-30", items: works("done") });
    __seed("daily_ops/m1_2026-12-31", { uid: "m1", date: "2026-12-31", items: works("done") });
    await settleAll(db(), at("2027-01-05T00:40"));
    __seed("users/boss", { role: "main_admin", name: "Boss" });
    __seed("users/lead", { role: "tech_team_leader", name: "Lead", createdBy: "a1" });
    __seed("users/lead9", { role: "tech_team_leader", name: "Another team's lead", createdBy: "a9" });
    __seed("users/gone", { role: "tech_team_leader", name: "Left", createdBy: "a1", isActive: false });
    __seed("users/other", { role: "tech_admin", name: "Another team" });
    for (const no of ["m1", "s1", "gone"]) await expect(report(db(), no, "2027-01", null)).rejects.toThrow("CEO");
    for (const none of ["other", "lead9"]) expect((await report(db(), none, "2027-01", "m1")).people).toEqual([]);
    expect((await report(db(), "lead", "2027-01", "m1")).row?.uid).toBe("m1");
    await expect(report(db(), "boss", "2027-13", null)).rejects.toThrow("month");
    const r = await report(db(), "boss", "2027-01", "m1");
    expect(r.people.map((p) => p.uid)).toContain("m1");
    expect(r.row?.uid).toBe("m1");
    expect(r.days.map((d) => d.date).sort()).toEqual(["2026-12-30", WEEK[0]]);
    const told = () => __all("notifications").filter((n) => JSON.stringify(n).includes("report is ready"));
    expect(told()).toHaveLength(0);
    await settleAll(db(), at("2027-02-01T00:40"));
    await settleAll(db(), at("2027-02-02T00:40"));
    expect(told().filter((n) => JSON.stringify(n).includes("boss"))).toHaveLength(1);
    expect(JSON.stringify(told())).toContain("January 2027 report is ready");
    expect(told().filter((n) => JSON.stringify(n).includes('"userId":"lead"'))).toHaveLength(1);
    expect(JSON.stringify(told())).not.toContain('"gone"');
  });
  it("reminders: once per part of the day, none on leave or before check-in, the AI's words when usable", async () => {
    __seed("daily_ops/m1_2027-01-04", { uid: "m1", date: WEEK[0], items: works(null), plannedAt: stamp("2027-01-04T10:00") });
    const say = async () => ({ reminders: [{ n: 1, title: "Ravi, time to start", message: "Open the silks reel now." }] });
    expect(await remind(db(), at("2027-01-04T13:40"), say)).toBe(1); // Asha has not checked in
    expect(JSON.stringify(__all("notifications"))).toContain("Open the silks reel now.");
    expect(await remind(db(), at("2027-01-04T13:50"), say)).toBe(0);
    // The next part of the day looks again, once, however many apps ask together.
    expect((await Promise.all([1, 2, 3].map(() => remind(db(), at("2027-01-04T14:05"), say)))).sort()).toEqual([0, 0, 1]);
    __seed("leave_requests/r1", { memberId: "m1", fromDate: WEEK[0], toDate: WEEK[0], status: "pending" });
    expect(await remind(db(), at("2027-01-04T16:10"), silent)).toBe(0);
    expect(await remind(db(), at("2027-01-10T11:00"), silent)).toBe(0); // Sunday
  });
  describe("a work left for a reason", () => {
    const D = WEEK[0];
    const id = `m1_${D}`;
    const lead = { role: "tech_team_leader", name: "Lead", createdBy: "a1", isActive: true };
    const left = (d: string, reason = "Client has not sent the photos", extra: object[] = []) => __seed(`daily_ops/m1_${d}`, {
      uid: "m1", date: d, items: [{ id: "a", text: "Silks reel", status: "done" }, { id: "b", text: "Poster", status: "not_done", remark: reason }, ...extra], plannedAt: stamp(`${d}T10:00`), reportSubmittedAt: stamp(`${d}T18:30`) });
    const send = (d = D) => close(db(), user as never, at(`${d}T18:31`));
    const mark = (by: string, m: string, over = {}, when = `${D}T19:00`) => markReason(db(), by, { id, task: "b", reason: "Client has not sent the photos", mark: m, ...over }, at(when));
    const told = (uid: string, words: string) => __all("notifications").filter((n) => JSON.stringify(n).includes(`"userId":"${uid}"`) && JSON.stringify(n).includes(words)).length;
    beforeEach(async () => {
      __seed("users/lead", lead);
      __seed("users/a1", { role: "tech_admin", name: "Admin", isActive: true });
      kept("m1", "2027-01-02"); // Saturday
      await settleAll(db(), at(`${D}T00:40`));
      left(D);
    });

    it("waits without breaking the streak, and the Tech Lead is told once", async () => {
      expect(await send()).toMatchObject({ verdict: "verifying", current: 1, verifier: "Tech Lead" });
      await send();
      await settleAll(db(), at("2027-01-05T00:40"));
      expect(row()).toMatchObject({ current: 1, held: [D] });
      expect(__read(`discipline_reasons/${id}`)).toMatchObject({ state: "waiting", done: 1, total: 2, forAdmin: false, tasks: [{ id: "b", text: "Poster", mark: null }] });
      expect(told("lead", "sent a reason")).toBe(1);
      expect(told("a1", "sent a reason")).toBe(0);
      // Still held days later, and the Tech Lead is reminded once a day.
      await remind(db(), at("2027-01-05T11:10"), silent);
      await remind(db(), at("2027-01-05T13:40"), silent);
      expect(told("lead", "waiting for you")).toBe(1);
    });
    it("genuine counts the day, not genuine takes it back, and the member is told", async () => {
      await send();
      await mark("lead", "genuine");
      expect(row()).toMatchObject({ current: 2, best: 2, total: 2, held: [], left: { [D]: 1 } });
      expect(row().days[D]).toBe(1);
      expect(told("m1", "is accepted")).toBe(1);
      await mark("lead", "not_genuine", {}, `${D}T19:05`);
      expect(told("m1", "not accepted")).toBe(1);
      // Today is still open, so the run from Saturday stands until midnight.
      expect(row()).toMatchObject({ current: 1, best: 1, total: 1, left: {} });
      await settleAll(db(), at("2027-01-05T00:40"));
      expect(row()).toMatchObject({ current: 0, best: 1 });
    });
    it("finished after all the same day: counted, and nothing is left to mark", async () => {
      await send();
      kept("m1", D);
      expect(await send()).toMatchObject({ verdict: "kept", current: 2 });
      expect(__read(`discipline_reasons/${id}`)).toBeUndefined();
      await expect(mark("lead", "genuine")).rejects.toThrow("no longer here");
    });
    it("two works left need two genuine reasons; a reason written again is read again", async () => {
      left(D, "Client has not sent the photos", [{ id: "c", text: "Banner", status: "not_done", remark: "Forgot" }]);
      await send();
      expect((await mark("lead", "genuine")).state).toBe("waiting");
      expect(row().held).toEqual([D]);
      expect((await mark("lead", "not_genuine", { task: "c", reason: "Forgot" })).state).toBe("not_genuine");
      expect(row().held).toEqual([]);
      left(D, "Client has not sent the photos", [{ id: "c", text: "Banner", status: "not_done", remark: "Printer was down" }]);
      expect((await send()).verdict).toBe("verifying");
      await expect(mark("lead", "genuine", { task: "c", reason: "Forgot" })).rejects.toThrow("just changed");
      await mark("lead", "genuine", { task: "c", reason: "Printer was down" });
      expect(row().current).toBe(2);
    });
    it("only the team's Tech Lead marks, their own too; the Tech Admin sees them, and marks only without a Tech Lead", async () => {
      await send();
      __seed("users/lead2", { ...lead, createdBy: "a9" });
      __seed("users/a9", { role: "tech_admin", name: "Other", isActive: true });
      for (const no of ["m1", "m2", "s1", "lead2", "a9", "a1", "nobody"]) await expect(mark(no, "genuine")).rejects.toThrow("Tech Lead");
      await expect(mark("lead", "maybe")).rejects.toThrow("Choose");
      expect((await mark("lead", "genuine")).markedBy).toBe("Lead");
      // m2 is the personal account of the Tech Lead l1.
      __seed(`daily_ops/m2_${D}`, { ...(__read(`daily_ops/${id}`) as object), uid: "m2" });
      const m2 = { id: "m2", role: "tech_member", name: "Asha", createdBy: "a1", isActive: true };
      expect(await close(db(), m2 as never, at(`${D}T18:40`))).toMatchObject({ verdict: "verifying", verifier: "Tech Lead" });
      expect([told("a1", "Asha sent"), told("lead", "Asha sent"), told("l1", "Asha sent")]).toEqual([0, 1, 1]);
      await expect(mark("a1", "genuine", { id: `m2_${D}` })).rejects.toThrow("Tech Lead");
      await mark("l1", "genuine", { id: `m2_${D}` });
      expect(row("m2").current).toBe(1);
      // No Tech Lead at work any more: the next look hands a waiting reason to the Tech Admin.
      __seed("users/lead", { ...lead, isActive: false });
      __seed("users/l1", { ...(__read("users/l1") as object), isActive: false });
      left(D, "Printer was down");
      expect((await send()).verifier).toBe("Tech Admin");
      expect((await mark("a1", "genuine", { reason: "Printer was down" })).markedBy).toBe("Admin");
    });
    it("a late plan, a late report or no reason sends nothing", async () => {
      left(D, " ");
      expect((await send()).verdict).toBe("not_all_done");
      left(D);
      __seed(`daily_ops/${id}`, { ...(__read(`daily_ops/${id}`) as object), plannedAt: stamp(`${D}T14:00`) });
      expect((await send()).verdict).toBe("late_plan");
      left(D);
      __seed(`daily_ops/${id}`, { ...(__read(`daily_ops/${id}`) as object), reportSubmittedAt: stamp("2027-01-05T09:00") });
      await settleAll(db(), at("2027-01-05T10:40"));
      expect(__all("discipline_reasons")).toHaveLength(0);
      expect(row().current).toBe(0);
    });
    it("the week's certificate waits for the reason, says what was really completed, and goes when the mark is changed", async () => {
      await send();
      WEEK.slice(1).forEach((d) => kept("m1", d));
      await settleAll(db(), at("2027-01-10T00:40"));
      expect(__read(`discipline_certificates/${id}`)).toBeUndefined();
      // Marked two weeks later: the week is still made good.
      await mark("lead", "genuine", {}, "2027-01-20T11:00");
      expect(__read(`discipline_certificates/${id}`)).toMatchObject({ days: 6, tasks: 11, planned: 12 });
      expect(row().certificates).toBe(1);
      const boss = await report(db(), "a1", "2027-01", "m1");
      expect(JSON.stringify(boss.days)).toContain('"reasonMark":"genuine"');
      await mark("lead", "not_genuine", {}, "2027-01-20T11:05");
      expect(__read(`discipline_certificates/${id}`)).toBeUndefined();
      expect(row()).toMatchObject({ certificates: 0, best: 5 });
    });
  });
});
