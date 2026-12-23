import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A leave whose From year was mistyped (2020 for 2026; "26" is stored as 0026) was approved and wrote Absent over months of checked-in days,
 * and no screen could show or undo it. These hold the three ends shut: it cannot be asked for, it cannot be approved, and
 * one approved before can be seen and taken back.
 */
vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/services/notifications", () => ({ sendNotification: async () => undefined }));
vi.mock("@/services/auditLog", () => ({ recordAudit: async () => undefined }));
const AUTH = vi.hoisted(() => ({ user: { uid: "lead", name: "Lead", role: "tech_admin" } }));
vi.mock("@/store/authStore", () => ({
  useAuthStore: Object.assign((pick: (s: unknown) => unknown) => pick(AUTH), { getState: () => AUTH }),
}));

const mem = await import("./memoryFirestore");
const { approveLeaveRequest, datesBetween, isImpossibleLeave, leaveDatesProblem, printDay, submitLeaveRequest, undoLeaveDecision } = await import("@/services/leave");
const { default: LeaveHistoryPanel } = await import("@/components/payroll/LeaveHistoryPanel");
const { default: LeaveApprovalsPanel } = await import("@/components/payroll/LeaveApprovalsPanel");
import type { LeaveRequest } from "@/types/payroll";
import type { AppUser } from "@/types";

const TODAY = "2026-12-23";
const lead = { uid: "lead", name: "Lead" };
const req = (id: string, fromDate: string, toDate: string, extra: Partial<LeaveRequest> = {}) => ({
  id, memberId: "asha", memberName: "Asha", fromDate, toDate, month: "2026-12", duration: "full_day",
  reason: "", status: "approved", createdAt: null, ...extra,
} as unknown as LeaveRequest);
const seedReq = (r: LeaveRequest) => { const { id, ...data } = r; mem.__seed(`leave_requests/${id}`, data as never); return r; };
const mark = (date: string, status: string) =>
  mem.__seed(`attendance/asha_${date}`, { memberId: "asha", date, month: date.slice(0, 7), status });
const statusOn = (date: string) => mem.__read(`attendance/asha_${date}`)?.status;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 23, 11, 0));
  mem.__reset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("dates that cannot be a leave", () => {
  it("refuses a mistyped year and a range longer than two months, and takes every ordinary one", () => {
    expect(leaveDatesProblem("0026-12-24", "2026-12-24", TODAY)).toMatch(/Check the year/);
    expect(leaveDatesProblem("2025-12-24", "2026-12-24", TODAY)).toMatch(/Check the year/);
    expect(leaveDatesProblem("2026-12-24", "2062-12-24", TODAY)).toMatch(/longer than/);
    expect(leaveDatesProblem("2026-12-24", "2026-12-24", TODAY)).toBeNull();
    expect(leaveDatesProblem("2026-12-01", "2027-01-20", TODAY)).toBeNull();
    // Leave asked for after the day itself, as the team does.
    expect(leaveDatesProblem("2026-12-18", "2026-12-19", TODAY)).toBeNull();
    expect(isImpossibleLeave({ fromDate: "0026-12-24", toDate: "2026-12-24" })).toBe(true);
  });

  it("says no to what is not a real day, instead of letting it through", async () => {
    for (const [from, to] of [["", ""], ["2026-02-31", "2026-03-01"], ["2026-12-24", "24/12/2026"], ["2026-12-24", "zzzz"], ["NaN", "2026-12-24"]]) {
      expect(leaveDatesProblem(from, to, TODAY)).toMatch(/Check the dates/);
      expect(isImpossibleLeave({ fromDate: from, toDate: to })).toBe(true);
      expect(datesBetween(from, to)).toEqual([]);
    }
    expect(isImpossibleLeave({} as LeaveRequest)).toBe(true);
    // A request with no To date is its From day.
    expect(isImpossibleLeave({ fromDate: "2026-12-24", toDate: "" })).toBe(false);
    await expect(approveLeaveRequest(req("odd", "2026-12-24", "zzzz", { status: "pending" }), lead)).rejects.toThrow(/dates look wrong/);
    expect(mem.__all("attendance")).toEqual([]);
  });

  it("is refused at submit, for leave and for work from home, and nothing is stored", async () => {
    for (const type of [undefined, "work_from_home"] as const) {
      await expect(submitLeaveRequest({ uid: "asha", name: "Asha" },
        { fromDate: "0026-12-24", toDate: "2026-12-24", reason: "fever", type })).rejects.toThrow(/Check the year/);
    }
    expect(mem.__all("leave_requests")).toEqual([]);
  });

  it("is refused at approval, and not one attendance day is written", async () => {
    await expect(approveLeaveRequest(req("bad", "0026-12-24", "2026-12-24", { status: "pending" }), lead)).rejects.toThrow(/dates look wrong/);
    expect(mem.__all("attendance")).toEqual([]);
  });

  it("a year nobody works in is impossible too, and its days are never listed", () => {
    for (const [from, to] of [["9999-12-31", "9999-12-31"], ["0026-12-24", "0026-12-24"], ["0000-01-01", "0000-01-01"], ["2026-12-24", "9999-12-31"]]) {
      expect(isImpossibleLeave({ fromDate: from, toDate: to })).toBe(true);
    }
    expect(datesBetween("9999-12-30", "9999-12-31")).toEqual(["9999-12-30", "9999-12-31"]);
    expect(datesBetween("2026-12-24", "9999-12-31")).toEqual([]);
    expect(datesBetween("0026-12-24", "2026-12-24")).toEqual([]);
    expect(datesBetween("2028-02-28", "2028-03-01")).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(printDay("0000-01-01")).toBe("0000-01-01");
    expect(printDay("2026-12-24")).toBe("24 Dec");
  });

  it("one stored request with an unreadable date does not stop the lists", async () => {
    seedReq(req("odd", "2026-12-24", "zzzz", { status: "pending" }));
    render(<LeaveApprovalsPanel />);
    expect(await screen.findByText(/The dates look wrong: 2026-12-24 to zzzz/)).toBeTruthy();
  });

  it("the approver sees what is wrong and cannot press Approve", async () => {
    seedReq(req("bad", "0026-12-24", "2026-12-24", { status: "pending" }));
    render(<LeaveApprovalsPanel />);
    expect(await screen.findByText(/The dates look wrong: 0026-12-24 to 2026-12-24/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Approve/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Reject/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("taking back an approval that wrote over months", () => {
  const setUp = () => {
    const bad = seedReq(req("bad", "0026-12-24", "2026-12-24", {
      leaveDates: ["2026-12-10", "2026-12-11"], absentDates: ["2026-10-01", "2026-11-20", "2026-12-09", "2026-12-14", "2026-12-15"],
    }));
    seedReq(req("oct", "2026-10-01", "2026-10-01", { leaveDates: ["2026-10-01"], absentDates: [] }));
    seedReq(req("wfh", "2026-12-09", "2026-12-09", { type: "work_from_home" }));
    seedReq(req("no", "2026-11-20", "2026-11-20", { status: "rejected" }));
    mark("2026-12-10", "leave"); mark("2026-12-11", "leave");
    for (const d of ["2026-10-01", "2026-11-20", "2026-12-09", "2026-12-14"]) mark(d, "absent");
    mark("2026-12-15", "full"); // put right by hand since
    mark("2026-09-13", "holiday_work"); // a Sunday the approval never touched
    mem.__seed("attendance/ravi_2026-12-14", { memberId: "ravi", date: "2026-12-14", month: "2026-12", status: "absent" });
    return bad;
  };

  it("clears its own marks, gives back the marks of the member's other approved requests, and touches nothing else", async () => {
    const n = await undoLeaveDecision(setUp(), lead);
    expect(n).toBe(6);
    for (const d of ["2026-12-10", "2026-12-11", "2026-12-14", "2026-11-20"]) expect(statusOn(d)).toBeUndefined();
    expect(statusOn("2026-10-01")).toBe("leave");
    expect(statusOn("2026-12-09")).toBe("work_from_home");
    expect(statusOn("2026-12-15")).toBe("full");
    expect(statusOn("2026-09-13")).toBe("holiday_work");
    expect(mem.__read("attendance/ravi_2026-12-14")?.status).toBe("absent");
    expect(mem.__read("leave_requests/bad")?.status).toBe("pending");
  });

  it("takes back more days than one batch may hold", async () => {
    const days: string[] = [];
    for (let t = Date.UTC(2024, 0, 1); days.length < 900; t += 86_400_000) {
      const d = new Date(t);
      if (d.getUTCDay() !== 0) days.push(d.toISOString().slice(0, 10));
    }
    days.forEach(d => mark(d, "absent"));
    expect(await undoLeaveDecision(req("bad", "0026-12-24", "2026-12-24", { leaveDates: [], absentDates: days }), lead).catch(e => e.message))
      .toBe("No document to update: leave_requests/bad");
    expect(mem.__all("attendance")).toEqual([]);
  });

  it("Leave history lists it in this pay period, marks the dates, and Undo puts the days back after a yes", async () => {
    setUp();
    render(<LeaveHistoryPanel members={[{ uid: "asha", name: "Asha" } as AppUser]} period={{ start: "2026-12-10", end: "2027-01-09" }} />);
    fireEvent.click(screen.getByText("Leave history"));
    expect(await screen.findByText("These dates look wrong")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(statusOn("2026-12-14")).toBe("absent"); // nothing before the yes
    fireEvent.click(await screen.findByRole("button", { name: "Undo approval" }));
    await waitFor(() => expect(mem.__read("leave_requests/bad")?.status).toBe("pending"));
    expect(statusOn("2026-12-14")).toBeUndefined();
  });
});
