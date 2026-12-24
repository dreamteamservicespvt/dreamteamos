/** Late work (2026-12-24): the rules alone — whose late day it is, the weeks of a month, three warnings and then an absence. */
import { describe, expect, it } from "vitest";
import {
  countedDueMs, dayStartMs, isDueSoon, isLateOn, istDayOf, jobVerdictOn, latePeriodOf, lateTypeOf, levelText, memberDueMs, momentText, planPenaltyMarks,
  plusDays, quotaAfterWeeks, smmLateOn, smmWeeksOver, strikeId, strikeLevels, type LateJobTimes, type LateSmmItem, type LateSmmMonth, type LateStrike,
} from "@/utils/lateWork";
import { countDay, dueSoon, jobTimes, monthForRules, worksText, type DayRecords } from "@/utils/lateWorkDay";

const at = (s: string) => Date.parse(`${s}:00+05:30`);
const HOUR = 3_600_000;
const job = (over: Partial<LateJobTimes> = {}): LateJobTimes => ({
  dueMs: at("2027-01-05T18:00"), promiseHours: 24, assignedMs: at("2027-01-04T19:00"), sentBackMs: 0, deliveredMs: null, holdSinceMs: null, ...over,
});

describe("India days and pay periods", () => {
  it("a day changes at midnight in India, not in London", () => {
    expect(istDayOf(at("2027-01-05T00:01"))).toBe("2027-01-05");
    expect(istDayOf(at("2027-01-05T23:59"))).toBe("2027-01-05");
    expect(momentText(at("2027-01-05T00:05"))).toBe("5 Jan, 12:05 am");
  });
  it("the period runs from the 10th to the 9th, over the year's end too", () => {
    expect([latePeriodOf("2027-01-09"), latePeriodOf("2027-01-10"), latePeriodOf("2027-02-09")]).toEqual(["2026-12", "2027-01", "2027-01"]);
  });
});

describe("one job against the clock", () => {
  it("in time is never late; every late day is one", () => {
    const due = at("2027-01-05T18:00");
    expect(isLateOn("2027-01-05", due, at("2027-01-05T17:59"), null)).toBe(false);
    const late = (day: string, done: number | null) => isLateOn(day, due, done, null);
    expect(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"].map((d) => late(d, null))).toEqual([false, true, true, true]);
    // Handed in at noon the next day: one late day, not two.
    expect(["2027-01-05", "2027-01-06"].map((d) => late(d, at("2027-01-06T12:00")))).toEqual([true, false]);
  });
  it("a website five days late is five late days: three warnings and two absents", () => {
    const due = at("2027-01-11T18:00");
    const done = at("2027-01-16T10:00");
    const days = Array.from({ length: 10 }, (_, i) => plusDays("2027-01-10", i)).filter((d) => isLateOn(d, due, done, null));
    expect(days).toHaveLength(5);
    const levels = strikeLevels(days.map((d) => strike(d, "website")));
    expect(days.map((d) => levelText(levels.get(strikeId("m1", "website", d))))).toEqual(["Warning 1 of 3", "Warning 2 of 3", "Warning 3 of 3", "Absent", "Absent"]);
  });
  it("waiting for the client: not late from the day after; pressed only after it was late, that day stands", () => {
    const due = at("2027-01-05T18:00");
    expect(isLateOn("2027-01-06", due, null, at("2027-01-05T10:00"))).toBe(false);
    expect(isLateOn("2027-01-05", due, null, at("2027-01-05T10:00"))).toBe(false);
    expect(isLateOn("2027-01-05", due, null, at("2027-01-05T21:00"))).toBe(true);
    expect(isLateOn("2027-01-06", due, null, at("2027-01-05T21:00"))).toBe(false);
  });
  it("work given out late: the member has half the promised time, the day is the giver's", () => {
    const t = job({ assignedMs: at("2027-01-05T17:00") });
    expect(memberDueMs(t)).toBe(at("2027-01-06T05:00"));
    expect(jobVerdictOn("2027-01-05", t)).toBe("handout");
    expect(jobVerdictOn("2027-01-06", t)).toBe("member");
  });
  it("sent back for changes: a day for them, and nobody's late start", () => {
    const t = job({ sentBackMs: at("2027-01-05T17:00") });
    expect(jobVerdictOn("2027-01-05", t)).toBe("ok");
    expect(jobVerdictOn("2027-01-06", t)).toBe("member");
  });
  it("what was due before the start is never held against anybody", () => {
    expect(jobVerdictOn("2026-12-28", job({ dueMs: at("2026-12-24T23:00") }))).toBe("ok");
    expect(jobVerdictOn("2026-12-25", job({ dueMs: at("2026-12-25T10:00"), assignedMs: 0 }))).toBe("member");
  });
  it("a member's own extension does not move their count; a leader's does; the client's time always does", () => {
    const dueAt = at("2027-01-07T18:00");
    const originalDueAt = at("2027-01-05T18:00");
    expect(countedDueMs({ dueAt, originalDueAt, extension: { byRole: "tech_team_leader", hours: 48 } })).toBe(dueAt);
    expect(countedDueMs({ dueAt, originalDueAt, extension: { byRole: "tech_member", hours: 48 } })).toBe(originalDueAt);
    expect(countedDueMs({ dueAt: dueAt + 3 * HOUR, originalDueAt, heldMs: 3 * HOUR, extension: { byRole: "tech_member", hours: 48 } })).toBe(originalDueAt + 3 * HOUR);
    expect(countedDueMs(null)).toBe(0);
  });
  it("the nudge comes before it is late, never for work that waits", () => {
    const now = at("2027-01-05T10:00");
    expect(isDueSoon(job(), now)).toBe(true);
    expect(isDueSoon(job({ dueMs: at("2027-01-06T18:00") }), now)).toBe(false);
    expect(isDueSoon(job({ dueMs: at("2027-01-06T09:00"), promiseHours: 120, assignedMs: 0 }), now)).toBe(true);
    expect(isDueSoon(job({ holdSinceMs: 5 }), now)).toBe(false);
  });
  it("each kind of work has its own three warnings", () => {
    expect(["promotional", "poster", "website", "social_media_management", "logo", ""].map(lateTypeOf)).toEqual(["ad", "ad", "website", "social", "other", "other"]);
  });
});

function strike(date: string, type: LateStrike["type"] = "ad", over: Partial<LateStrike> = {}): LateStrike {
  return { id: strikeId("m1", type, date), uid: "m1", name: "Ravi", type, date, teamAdminUid: "a1", periodKey: "", works: [], trial: false, createdMs: 0, ...over };
}

describe("counts and attendance", () => {
  const four = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"].map((d) => strike(d));
  it("a trial day and a removed one are not counted; kinds and periods are apart", () => {
    const list = [strike("2026-12-30", "ad", { trial: true }), ...four, strike("2027-01-14", "website"), strike("2027-02-10")];
    const l = strikeLevels(list);
    expect(l.get(list[0].id)?.kind).toBe("trial");
    expect(l.get(four[3].id)?.kind).toBe("absent");
    expect(l.get(strikeId("m1", "website", "2027-01-14"))).toEqual({ kind: "warning", n: 1 });
    expect(l.get(strikeId("m1", "ad", "2027-02-10"))).toEqual({ kind: "warning", n: 1 });
  });
  it("taking the first away makes the fourth a warning again, and the day gets back what it said", () => {
    const marks = { "2027-01-14": { status: "penalty_absent", before: "full" } };
    expect(planPenaltyMarks(four, { "2027-01-14": { status: "full" } })).toEqual({ set: [{ date: "2027-01-14", before: "full" }], clear: [] });
    expect(planPenaltyMarks(four, marks)).toEqual({ set: [], clear: [] });
    const eased = [{ ...four[0], removed: { byUid: "l", byName: "L", at: 1, why: "" } }, ...four.slice(1)];
    expect(planPenaltyMarks(eased, marks)).toEqual({ set: [], clear: [{ date: "2027-01-14", restore: "full" }] });
  });
  it("one absence a day at most, and never over a leave", () => {
    const web = four.map((s) => strike(s.date, "website"));
    expect(planPenaltyMarks([...four, ...web], {}).set).toEqual([{ date: "2027-01-14", before: null }]);
    expect(planPenaltyMarks(four, { "2027-01-14": { status: "leave" } }).set).toEqual([]);
  });
});

const item = (id: string, over: Partial<LateSmmItem> = {}): LateSmmItem => ({
  id, kind: "ai_ad", title: id, uploadDate: null, status: "planned", approvalState: "", answeredMs: 0, postedMs: 0, extra: false,
  maker: { uid: "mk", name: "Maker" }, publisher: { uid: "pb", name: "Publisher" }, ...over,
});
const month = (over: Partial<LateSmmMonth> = {}): LateSmmMonth => ({
  id: "c1", business: "Shop", startDate: "2027-01-01", lastDay: "2027-01-31", pausedDays: [], posters: 4, videos: 4,
  creator: { uid: "cr", name: "Creator" }, publisher: { uid: "pb", name: "Publisher" }, marketer: { uid: "mr", name: "Marketer" },
  items: [], reportDays: [], adMoneyIn: 0, adMoneySpent: 0, ...over,
});

describe("a social media month", () => {
  const posted = (id: string, when: string, kind: LateSmmItem["kind"]) => item(id, { kind, status: "posted", postedMs: at(when) });
  it("four weeks; days 29 to 31 belong to the fourth; paused days are not lived", () => {
    const m = month();
    expect(["2027-01-01", "2027-01-07", "2027-01-08", "2027-01-15", "2027-01-29", "2027-01-31", "2027-02-01"].map((d) => smmWeeksOver(m, d))).toEqual([0, 0, 1, 2, 3, 3, 4]);
    expect(smmWeeksOver(month({ pausedDays: ["2027-01-03", "2027-01-04"] }), "2027-01-08")).toBe(0);
    expect([1, 2, 3, 4].map((w) => quotaAfterWeeks(4, w))).toEqual([1, 2, 3, 4]);
    expect([1, 2, 3, 4].map((w) => quotaAfterWeeks(2, w))).toEqual([0, 1, 1, 2]);
  });
  it("a week without its ad or poster counts against whoever holds the piece", () => {
    const items = [posted("P1", "2027-01-05T10:00", "poster"), item("A1", { uploadDate: "2027-01-05" })];
    expect(smmLateOn(month({ items }), "2027-01-07")).toEqual([]);
    expect(smmLateOn(month({ items }), "2027-01-08")).toMatchObject([{ person: { uid: "mk" }, kind: "post", itemId: "A1" }]);
    const ready = [items[0], item("A1", { status: "approved" })];
    expect(smmLateOn(month({ items: ready }), "2027-01-08")[0].person.uid).toBe("pb");
  });
  it("waiting for the client's yes is nobody's day", () => {
    const items = [posted("P1", "2027-01-05T10:00", "poster"), item("A1", { approvalState: "waiting" })];
    expect(smmLateOn(month({ items }), "2027-01-08")).toEqual([]);
  });
  it("an ad day without its report counts, until the ad money is spent or a pause", () => {
    const items = [posted("P1", "2027-01-02T10:00", "poster"), posted("A1", "2027-01-02T10:00", "ai_ad")];
    const m = month({ items, reportDays: ["2027-01-03"] });
    expect(smmLateOn(m, "2027-01-04")).toEqual([]);
    expect(smmLateOn(m, "2027-01-05")).toMatchObject([{ person: { uid: "mr" }, kind: "ad_run" }]);
    expect(smmLateOn({ ...m, adMoneyIn: 500, adMoneySpent: 500 }, "2027-01-05")).toEqual([]);
    expect(smmLateOn({ ...m, pausedDays: ["2027-01-04"] }, "2027-01-05")).toEqual([]);
  });
  it("weeks that were over before the system began are forgiven", () => {
    const m = month({ startDate: "2026-12-10", lastDay: "2027-01-08" });
    expect(smmLateOn(m, "2026-12-26")).toEqual([]);
    expect(smmLateOn(m, "2026-12-31").filter((l) => l.kind === "post")).toHaveLength(2);
  });
});

describe("a whole day of records", () => {
  const promise = { dueAt: at("2027-01-05T18:00"), hours: 24 };
  const users = [
    { id: "m1", role: "tech_member", name: "Ravi", createdBy: "a1" }, { id: "gone", role: "tech_member", name: "Gone", isActive: false },
    { id: "l1", role: "tech_team_leader", name: "Lead", createdBy: "a1", personalUid: "m2" }, { id: "m2", role: "tech_member", name: "Lead Self", createdBy: "a1" },
    { id: "a1", role: "tech_admin", name: "Admin" },
  ];
  const day = (r: Partial<DayRecords>, off = (_: string) => false) => countDay("2027-01-05", { users, jobs: [], orders: [], months: [], ...r }, off);
  const j = (over: object = {}) => ({ id: "j1", status: "in_progress", category: "promotional", assignedTo: "m1", assignedBy: "l1", businessName: "Shop", assignedAt: at("2027-01-04T19:00"), promise, ...over });

  it("one count per person and kind, with every late work named", () => {
    const r = day({ jobs: [j(), j({ id: "j2", businessName: "Hotel" }), j({ id: "j3", category: "website" })] });
    expect(r.counts.map((c) => [c.uid, c.type, c.works.length])).toEqual([["m1", "ad", 2], ["m1", "website", 1]]);
    expect(worksText(r.counts[0].works)).toContain("Shop: Ad was due 5 Jan, 6:00 pm");
  });
  it("leaves out held, deleted, month and off-duty work, and people who left", () => {
    expect(day({ jobs: [
      j({ clientHold: { since: at("2027-01-05T09:00") } }), j({ saleDeleted: true }), j({ assignedTo: "gone" }), j({ assignedTo: "a1" }),
      j({ category: "social_media_management", smmCampaignId: "c1" }), j({ status: "unassigned" }),
    ] }).counts).toEqual([]);
    expect(day({ jobs: [j()] }, (uid) => uid === "m1").counts).toEqual([]);
  });
  it("a job given late counts for the leader, on the personal account linked to them", () => {
    expect(day({ jobs: [j({ assignedAt: at("2027-01-05T17:00") })] }).counts).toMatchObject([{ uid: "m2", type: "handout" }]);
  });
  it("an order nobody was given: the one leader; two leaders: the admin is told and nobody is counted", () => {
    const o = { id: "o1", status: "unassigned", category: "logo", businessName: "Shop", promise };
    expect(day({ orders: [o] }).counts).toMatchObject([{ uid: "m2", type: "handout" }]);
    const two = day({ orders: [o], users: [...users, { id: "l2", role: "tech_team_leader", name: "B", createdBy: "a1" }] });
    expect([two.counts.length, two.unowned.length]).toEqual([0, 1]);
  });
  it("reads a job's and a month's own shapes", () => {
    expect(jobTimes({ id: "x", status: "completed", completedAt: { seconds: 10 }, promise }, undefined)).toMatchObject({ deliveredMs: 10_000, dueMs: promise.dueAt });
    const m = monthForRules({
      id: "c", businessName: "Shop", cycle: { startDate: "2027-01-01", endDate: "2027-01-31" }, commitments: { poster: 4, ai_ad: 3, real_video: 1 },
      pauses: [{ from: "2027-01-05", until: "2027-01-09", endedOn: "2027-01-07" }], ads: [{ reports: [{ date: "2027-01-03", spend: 100 }] }], budgetPayments: [{ amount: 500 }],
    });
    expect(m).toMatchObject({ lastDay: "2027-01-30", videos: 4, posters: 4, pausedDays: ["2027-01-05", "2027-01-06"], reportDays: ["2027-01-03"], adMoneyIn: 500, adMoneySpent: 100 });
  });
  it("says who should hear before it is late", () => {
    const r: DayRecords = { users, jobs: [j(), j({ id: "j9", status: "completed" })], orders: [], months: [] };
    expect(dueSoon(at("2027-01-05T10:00"), r).map((n) => [n.uid, n.jobId])).toEqual([["m1", "j1"]]);
    expect(dayStartMs("2027-01-05")).toBe(at("2027-01-05T00:00"));
  });
});
