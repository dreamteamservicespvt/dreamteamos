/**
 * 2026-12-31 (owner): a work never disappears from a day (Anjali planned 3, the report showed 2, the streak was lost);
 * the board's places 1, 2, 3, 4, 5 with its tie-breaks; today's jobs from 10 AM in the plan by themselves.
 */
import { describe, expect, it } from "vitest";
import { jobText, todaysJobs, withJobs, type DailyOpsItem, type JobLike } from "@/utils/dailyOps";
import { monthFigures, rankBoard } from "@/utils/dailyStreak";

const at = (iso: string) => Date.parse(`${iso}+05:30`);
const job = (id: string, iso: string, over: Partial<JobLike> = {}): JobLike =>
  ({ id, assignedTo: "m1", assignedBy: "lead", status: "assigned", businessName: `Shop ${id}`, uniqueId: `W${id}`, assignedMs: at(iso), ...over });

describe("today's jobs in Daily Operations", () => {
  it("only jobs others assigned today from 10 AM", () => {
    const list = [
      job("1", "2026-12-31T10:05"), job("2", "2026-12-31T09:59"), job("3", "2026-12-30T15:00"),
      job("4", "2026-12-31T12:00", { assignedBy: "m1" }), job("5", "2026-12-31T11:00", { assignedTo: "m2" }), job("6", "2026-12-31T23:30"),
    ];
    expect(todaysJobs(list, "m1", "2026-12-31").map((j) => j.id)).toEqual(["1", "6"]);
  });
  it("adds a job once, links a work typed with its words, completes it with the job, respects a removed one", () => {
    const items: DailyOpsItem[] = [{ id: "a", text: "Shop 1 (W1)" }, { id: "b", text: "Poster" }];
    const j1 = job("1", "2026-12-31T10:30"), j2 = job("2", "2026-12-31T11:00");
    const once = withJobs(items, [j1, j2])!;
    expect(once.map((i) => [i.id, i.jobId ?? null])).toEqual([["a", "1"], ["b", null], ["job_2", "2"]]);
    expect(withJobs(once, [j1, j2])).toBeNull();
    const done = withJobs(once, [{ ...j2, status: "completed" }])!;
    expect(done.find((i) => i.jobId === "2")?.status).toBe("done");
    expect(withJobs(items.slice(1), [j1], [jobText(j1)])).toBeNull();
  });
});

describe("the streak board's order", () => {
  const row = (name: string, current: number, days: Record<string, number>, extra: { best?: number; left?: Record<string, number>; plan?: Record<string, number> } = {}) =>
    ({ name, current, best: extra.best ?? current, days, left: extra.left, plan: extra.plan });
  it("equal streaks go by month days, month works, rate, best, earlier plan, never sharing a place", () => {
    const rows = [
      row("E", 1, { "2026-12-30": 3 }, { plan: { "2026-12-30": 640 } }),
      row("D", 1, { "2026-12-30": 3 }, { plan: { "2026-12-30": 600 } }),
      row("C", 1, { "2026-12-30": 3 }, { best: 4 }),
      row("B", 1, { "2026-12-30": 3, "2026-12-29": 2 }),
      row("A", 1, { "2026-12-30": 4 }),
      row("F", 1, { "2026-12-30": 3 }, { left: { "2026-12-30": 1 } }),
      row("G", 2, {}),
    ];
    expect(rankBoard(rows, "2026-12").map((r) => `${r.place}${r.name}`)).toEqual(["1G", "2B", "3A", "4C", "5D", "6E", "7F"]);
    expect(rankBoard(rows, "2026-12", "month").map((r) => r.name)[0]).toBe("B");
    expect(monthFigures({ days: { "2026-12-30": 3 }, left: { "2026-12-30": 1 } }, "2026-12").rate).toBe(0.75);
  });
});
