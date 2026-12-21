/**
 * Moving one month to a Social Media tab by hand (owner, 2026-12-21) — `utils/smmPile` + the hand choice in
 * `utils/smmLifecycle`.
 */
import { describe, expect, it } from "vitest";
import { derivedLifecycleOf, lifecycleOf, oldClientMonths } from "@/utils/smmLifecycle";
import { clearPilePatch, isHandPlaced, pileMovePatch, pileMoveProblem } from "@/utils/smmPile";
import type { SmmCampaign } from "@/types/smm";

const TODAY = "2026-12-10";
const actor = { uid: "seller", name: "Ravi", role: "sales_member" };
const admin = { uid: "boss", name: "Kiran", role: "tech_admin" };

const month = (over: Partial<SmmCampaign> = {}): SmmCampaign => ({
  id: "m1", status: "active", history: false, soldBy: "seller", clientPhoneId: "9199", businessName: "Acme",
  cycle: { month: "2026-12", startDate: "2026-12-01", endDate: "2027-01-01" },
  renewal: { state: "none" }, items: [], ...over,
} as unknown as SmmCampaign);

describe("the hand choice", () => {
  it("wins over the dates until it is put back", () => {
    expect(lifecycleOf(month(), TODAY)).toBe("ongoing");
    const m = month({ pileOverride: { pile: "paused", at: 1, byUid: "boss", byName: "Kiran" } });
    expect(lifecycleOf(m, TODAY)).toBe("paused");
    expect(derivedLifecycleOf(m, TODAY)).toBe("ongoing");
    expect(isHandPlaced(m)).toBe(true);
  });

  it("is ignored once the month was renewed, and for a month that is gone", () => {
    const o = { pile: "ongoing" as const, at: 1, byUid: "b", byName: "K" };
    expect(lifecycleOf(month({ status: "completed", renewal: { state: "won", nextCampaignId: "m2" } as any, pileOverride: o }), TODAY)).toBe("old");
    expect(lifecycleOf(month({ status: "deleted", pileOverride: o }), TODAY)).toBeNull();
  });

  it("a hand-placed Off month shows in Off with its client, a hand-placed Ongoing finished month shows as running", () => {
    const off = month({ pileOverride: { pile: "off", at: 1, byUid: "b", byName: "K" } });
    expect(oldClientMonths([off], TODAY).off.map((c) => c.id)).toEqual(["m1"]);
    const back = month({ status: "completed", pileOverride: { pile: "ongoing", at: 1, byUid: "b", byName: "K" } });
    expect(lifecycleOf(back, TODAY)).toBe("ongoing");
  });
});

describe("moving", () => {
  it("only the salesperson and the SMM admins", () => {
    expect(() => pileMovePatch(month(), "paused", "", { uid: "x", name: "X", role: "tech_member" }, TODAY, 5, "ts")).toThrow(/salesperson or an SMM admin/);
    expect(() => pileMovePatch(month(), "paused", "", actor, TODAY, 5, "ts")).not.toThrow();
    expect(() => pileMovePatch(month(), "paused", "", admin, TODAY, 5, "ts")).not.toThrow();
  });

  it("refuses a pointless or unsafe move with a sentence", () => {
    expect(pileMoveProblem(month(), "ongoing", "", TODAY)).toMatch(/already in Ongoing/);
    expect(pileMoveProblem(month(), "off", "", TODAY)).toMatch(/why the client/);
    expect(pileMoveProblem(month(), "off", "no", TODAY)).toMatch(/why the client/);
    expect(pileMoveProblem(month(), "off", "not answering since 3 Dec", TODAY)).toBe("");
    expect(pileMoveProblem(month({ renewal: { state: "won", nextCampaignId: "m2" } as any }), "off", "gone", TODAY)).toMatch(/renewed/);
    expect(pileMoveProblem(month({ status: "removed" }), "paused", "", TODAY)).toMatch(/cannot be moved/);
  });

  it("park in Paused: a hand choice and one line in the record, nothing recalculated", () => {
    const p = pileMovePatch(month(), "paused", "silent for a week", actor, TODAY, 5, "ts");
    expect(p.pileOverride).toEqual({ pile: "paused", at: 5, byUid: "seller", byName: "Ravi" });
    expect(p.clientNotes?.at(-1)).toMatchObject({ kind: "note", text: "Moved to Paused — silent for a week" });
    expect(p.cycle).toBeUndefined();
  });

  it("Off = the renewal decision; an ended month is filed lapsed and needs no hand choice", () => {
    const running = pileMovePatch(month(), "off", "not answering", actor, TODAY, 5, "ts");
    expect(running.renewal).toMatchObject({ state: "lost", note: "not answering" });
    expect(running.status).toBeUndefined();
    expect(running.pileOverride).toMatchObject({ pile: "off" }); // still running its days → placed by hand

    const ended = month({ cycle: { month: "2026-11", startDate: "2026-11-01", endDate: "2026-12-01" } as any });
    expect(lifecycleOf(ended, TODAY)).toBe("expired");
    const filed = pileMovePatch(ended, "off", "not continuing", actor, TODAY, 5, "ts");
    expect(filed.status).toBe("lapsed");
    expect(filed.pileOverride).toBeNull();
  });

  it("out of Off takes the decision back", () => {
    const off = month({ status: "lapsed", renewal: { state: "lost", note: "x" } as any,
      cycle: { month: "2026-11", startDate: "2026-11-01", endDate: "2026-12-01" } as any });
    const p = pileMovePatch(off, "expired", "they came back", actor, TODAY, 5, "ts");
    expect(p.status).toBe("active");
    expect(p.renewal).toMatchObject({ state: "none" });
    expect(p.pileOverride).toBeNull(); // active + ended + undecided is Expired by its own facts
    expect(p.clientNotes?.at(-1)).toMatchObject({ kind: "going_on" });
  });

  it("back to automatic clears the choice and says so", () => {
    const m = month({ pileOverride: { pile: "paused", at: 1, byUid: "b", byName: "K" } });
    const p = clearPilePatch(m, admin, 9);
    expect(p.pileOverride).toBeNull();
    expect(p.clientNotes?.at(-1)?.text).toMatch(/back to automatic/);
    expect(() => clearPilePatch(month(), admin, 9)).toThrow(/already placed by its dates/);
  });
});
