import { describe, it, expect, vi } from "vitest";
vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));
import { workFromHomeDaysFor, workFromHomeTaken, approvalMarks } from "@/services/leave";
import type { LeaveRequest } from "@/types/payroll";

const wfh = (from: string, to: string, status = "pending"): LeaveRequest =>
  ({ id: from, memberId: "m", memberName: "M", fromDate: from, toDate: to, type: "work_from_home", status, reason: "x" } as unknown as LeaveRequest);

describe("work from home From–To (2026-12-16)", () => {
  // 2026-12-16 Wed, 17 Thu; 20 Sun; period 10 Dec – 9 Jan
  it("two days at once are allowed", () => {
    expect(workFromHomeDaysFor([], "2026-12-16", "2026-12-17", 10, 2)).toEqual({ days: ["2026-12-16", "2026-12-17"], invalid: null });
  });
  it("Sunday is skipped", () => {
    expect(workFromHomeDaysFor([], "2026-12-19", "2026-12-21", 10, 2).days).toEqual(["2026-12-19", "2026-12-21"]);
  });
  it("three days are refused with 2 left", () => {
    expect(workFromHomeDaysFor([], "2026-12-16", "2026-12-18", 10, 2).invalid).toMatch(/Only 2/);
  });
  it("one used leaves one", () => {
    expect(workFromHomeDaysFor([wfh("2026-12-11", "2026-12-11")], "2026-12-16", "2026-12-17", 10, 2).invalid).toMatch(/Only 1/);
  });
  it("a two-day request counts both days and a rejected one none", () => {
    expect(workFromHomeTaken([wfh("2026-12-16", "2026-12-17")], "2026-12-20", 10)).toHaveLength(2);
    expect(workFromHomeTaken([wfh("2026-12-16", "2026-12-17", "rejected")], "2026-12-20", 10)).toHaveLength(0);
  });
  it("each day counts in its own pay period", () => {
    const r = workFromHomeDaysFor([wfh("2026-12-11", "2026-12-12")], "2027-01-09", "2027-01-11", 10, 2);
    expect(r.invalid).toMatch(/2 of 2/);
    expect(workFromHomeDaysFor([wfh("2026-12-11", "2026-12-11")], "2027-01-08", "2027-01-11", 10, 2).invalid).toMatch(/Only 1/);
  });
  it("approval marks W on every day; old one-day requests unchanged", () => {
    expect([...approvalMarks(wfh("2026-12-16", "2026-12-17")).keys()]).toEqual(["2026-12-16", "2026-12-17"]);
    expect([...approvalMarks(wfh("2026-12-16", "2026-12-16")).keys()]).toEqual(["2026-12-16"]);
  });
});
