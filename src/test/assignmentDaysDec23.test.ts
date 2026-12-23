import { describe, expect, it } from "vitest";
import { assignedDayLabel, assignedOnDay, forgottenAds, groupByAssignedDay, isPendingWork } from "@/utils/assignmentDays";
import { buildMemberWorkload } from "@/utils/memberWorkload";
import type { AppUser, WorkAssignment } from "@/types";

/** Owner, 2026-12-23: a chosen day shows that day's ads only; finished work is never "pending". */
const TODAY = "2026-12-23";
let n = 0;
const ad = (status: WorkAssignment["status"], date: string, extra: Partial<WorkAssignment> = {}): WorkAssignment =>
  ({ id: `a${++n}`, assignedTo: "m1", status, date, category: "wishes", totalPrice: 100, ...extra } as WorkAssignment);

describe("assignedOnDay", () => {
  it("Today leaves out the open ads of earlier days", () => {
    const mine = ad("assigned", TODAY);
    const old = ad("in_progress", "2026-12-20");
    expect(assignedOnDay([old, mine], TODAY)).toEqual([mine]);
    expect(assignedOnDay([old, mine], "2026-12-20")).toEqual([old]);
  });

  it("reads the day of a record that has no `date`", () => {
    const a = ad("assigned", "", { date: undefined, assignedAtIso: new Date(2026, 11, 23, 1, 30).toISOString() } as never);
    expect(assignedOnDay([a], TODAY)).toEqual([a]);
  });
});

describe("isPendingWork", () => {
  it("is only what the member has not handed in", () => {
    expect((["assigned", "in_progress", "editing", "completed", "verified"] as const).map((s) => isPendingWork(ad(s, TODAY))))
      .toEqual([true, true, true, false, false]);
  });

  it("leaves out a social-media month's card and a job whose sale was deleted", () => {
    expect(isPendingWork(ad("in_progress", TODAY, { category: "social_media_management", smmCampaignId: "c1" } as never))).toBe(false);
    expect(isPendingWork(ad("assigned", TODAY, { saleDeleted: true }))).toBe(false);
  });
});

describe("groupByAssignedDay", () => {
  it("newest day first, a record with no day last", () => {
    const groups = groupByAssignedDay([
      ad("verified", "2026-12-21"), ad("assigned", "", { date: undefined } as never), ad("assigned", TODAY), ad("completed", TODAY),
    ]);
    expect(groups.map((g) => [g.day, g.items.length])).toEqual([[TODAY, 2], ["2026-12-21", 1], ["", 1]]);
  });

  it("names the days", () => {
    expect(assignedDayLabel(TODAY, TODAY)).toBe("Today · 23 Dec");
    expect(assignedDayLabel("2026-12-22", TODAY)).toBe("Yesterday · 22 Dec");
    expect(assignedDayLabel("2026-12-21", TODAY)).toBe("Mon, 21 Dec");
    expect(assignedDayLabel("2025-12-31", "2026-01-01")).toBe("Yesterday · 31 Dec");
    expect(assignedDayLabel("2025-12-29", "2026-01-01")).toBe("Mon, 29 Dec 2025");
    expect(assignedDayLabel("", TODAY)).toBe("No date");
  });
});

describe("forgottenAds", () => {
  it("is the open ads from before today, oldest first", () => {
    const y = ad("assigned", "2026-12-22");
    const older = ad("editing", "2026-12-10");
    expect(forgottenAds([y, ad("assigned", TODAY), ad("completed", "2026-12-01"), older], TODAY)).toEqual([older, y]);
  });
});

describe("the member card's counts", () => {
  it("a member who finished everything has nothing pending; approval is counted apart", () => {
    const [w] = buildMemberWorkload([{ uid: "m1", name: "Anu" } as AppUser], [
      ad("completed", TODAY), ad("completed", "2026-12-22"), ad("verified", "2026-12-20"),
      ad("in_progress", "2026-12-01", { category: "social_media_management", smmCampaignId: "c1" } as never),
    ]);
    expect([w.activeCount, w.toVerifyCount, w.activeValue, w.totalCount]).toEqual([0, 2, 0, 4]);
    expect(w.all).toHaveLength(4);
  });
});
