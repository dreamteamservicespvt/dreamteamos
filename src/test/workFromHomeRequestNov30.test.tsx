/**
 * Work from home — the request (owner, 2026-11-30).
 *
 * "When technical team members apply leave … keep an option work from home … they select date also and they mention
 * reason also … in the calendar work from home should be represented with W … every member will have two work from
 * home per month" — and "sales vallaki kuda same". The form, the submit limit (pending + approved, per pay period),
 * the approval (W on the day, never the leave allowance), reject and undo — on data that behaves like Firestore.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";

configure({ testIdAttribute: "data-test" });

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));
const notify = vi.fn(async (_n: { userId: string; title?: string; message?: string; link?: string }) => undefined);
vi.mock("@/services/notifications", () => ({ sendNotification: (n: { userId: string }) => notify(n) }));
const audit = vi.fn(async (_a: { summary?: string }) => undefined);
vi.mock("@/services/auditLog", () => ({ recordAudit: (a: { summary?: string }) => audit(a) }));
const AUTH: { user: { uid: string; name: string; role: string } } = { user: { uid: "asha", name: "Asha", role: "sales_member" } };
vi.mock("@/store/authStore", () => ({
  useAuthStore: Object.assign((sel: (s: unknown) => unknown) => sel(AUTH), { getState: () => AUTH }),
}));

const mem = await import("./memoryFirestore");
const {
  approveLeaveRequest, approveWorkFromHome, approvalMarks, approvedLeaveOnRequests, approvedLeaveDatesIn, leaveDurationLabel,
  rejectLeaveRequest, submitLeaveRequest, undoLeaveDecision, workFromHomeTaken,
} = await import("@/services/leave");
const { computeSalary, payPeriodForMonth, periodDates } = await import("@/utils/payrollEngine");
const { default: LeavePanel } = await import("@/components/payroll/LeavePanel");
const { default: LeaveApprovalsPanel } = await import("@/components/payroll/LeaveApprovalsPanel");

import { DEFAULT_PAYROLL_CONFIG, type LeaveRequest } from "@/types/payroll";

const ASHA = { uid: "asha", name: "Asha" };
const wfh = (id: string, fromDate: string, extra: Partial<LeaveRequest> = {}): LeaveRequest =>
  ({
    id, memberId: "asha", memberName: "Asha", fromDate, toDate: fromDate, month: "2026-07",
    type: "work_from_home", reason: "plumber at home", status: "pending", createdAt: null, ...extra,
  } as unknown as LeaveRequest);
const mark = (date: string, status: string) =>
  mem.__seed(`attendance/asha_${date}`, { memberId: "asha", date, month: date.slice(0, 7), status });

beforeEach(() => {
  // The requests below are for July 2026; since 2026-12-23 a request months away from today is refused.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 6, 13, 11, 0));
  mem.__reset(); notify.mockClear(); audit.mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the rules", () => {
  it("counts pending + approved work-from-home days per pay period, never leave or rejected ones", () => {
    const requests = [
      wfh("a", "2026-07-13", { status: "approved" }),
      wfh("b", "2026-07-20"),
      wfh("c", "2026-07-21", { status: "rejected" }),
      wfh("d", "2026-08-11"), // the next pay period (10 Aug →)
      { ...wfh("e", "2026-07-22"), type: undefined, duration: "full_day" } as LeaveRequest,
    ];
    expect(workFromHomeTaken(requests, "2026-07-25")).toEqual(["2026-07-13", "2026-07-20"]);
    expect(workFromHomeTaken(requests, "2026-08-12")).toEqual(["2026-08-11"]);
  });

  it("is never leave: the allowance and the quota display skip it", () => {
    const requests = [wfh("a", "2026-07-13", { status: "approved" }), { ...wfh("b", "2026-07-14", { status: "approved" }), type: undefined, duration: "full_day" } as LeaveRequest];
    expect(approvedLeaveOnRequests(requests)).toEqual({ full: ["2026-07-14"], half: [] });
    expect(approvedLeaveDatesIn(requests, "2026-07")).toEqual(["2026-07-14"]);
    expect(leaveDurationLabel(requests[0])).toBe("Work from home");
    expect(approvalMarks(requests[0])).toEqual(new Map([["2026-07-13", "work_from_home"]]));
  });

  it("a W day is paid like a full day — no deduction, no leave used", () => {
    const dates = periodDates(payPeriodForMonth("2026-07", 10));
    const c = computeSalary({
      month: "2026-07", monthlySalary: 26000, todayStr: "2026-08-20", config: DEFAULT_PAYROLL_CONFIG,
      days: dates.map(date => ({ date, status: date === "2026-07-13" || date === "2026-07-14" ? "work_from_home" as const : "full" as const })),
    });
    expect(c.currentSalary).toBe(26000);
    expect(c.workFromHomeDays).toBe(2);
    expect(c.paidLeavesRemaining).toBe(2);
  });
});

describe("submit", () => {
  it("saves one date with type work_from_home and the reason; refuses a Sunday and a missing reason", async () => {
    await expect(submitLeaveRequest(ASHA, { fromDate: "2026-07-19", toDate: "2026-07-19", reason: "x", type: "work_from_home" })).rejects.toThrow(/Sunday/);
    await expect(submitLeaveRequest(ASHA, { fromDate: "2026-07-20", toDate: "2026-07-20", reason: "  ", type: "work_from_home" })).rejects.toThrow(/reason/);
    const id = await submitLeaveRequest(ASHA, { fromDate: "2026-07-20", toDate: "2026-07-20", reason: " internet at office down ", type: "work_from_home" });
    const saved = mem.__read(`leave_requests/${id}`);
    expect(saved).toMatchObject({ fromDate: "2026-07-20", toDate: "2026-07-20", type: "work_from_home", reason: "internet at office down", status: "pending", month: "2026-07" });
    expect(saved).not.toHaveProperty("duration");
    expect(audit.mock.calls.at(-1)?.[0].summary).toBe("Asha asked to work from home on 2026-07-20");
  });

  it("allows two per pay period (pending included), refuses a third and the same day twice; a rejected one frees its slot", async () => {
    await submitLeaveRequest(ASHA, { fromDate: "2026-07-13", toDate: "", reason: "r", type: "work_from_home" });
    await expect(submitLeaveRequest(ASHA, { fromDate: "2026-07-13", toDate: "", reason: "r", type: "work_from_home" })).rejects.toThrow(/already asked/);
    const second = await submitLeaveRequest(ASHA, { fromDate: "2026-07-14", toDate: "", reason: "r", type: "work_from_home" });
    await expect(submitLeaveRequest(ASHA, { fromDate: "2026-07-15", toDate: "", reason: "r", type: "work_from_home" })).rejects.toThrow(/2 of 2/);
    // The next pay period has its own two.
    await submitLeaveRequest(ASHA, { fromDate: "2026-08-11", toDate: "", reason: "r", type: "work_from_home" });
    // Leave does not use them.
    await submitLeaveRequest(ASHA, { fromDate: "2026-07-16", toDate: "2026-07-17", reason: "" });
    mem.__seed(`leave_requests/${second}`, { ...mem.__read(`leave_requests/${second}`), status: "rejected" });
    await expect(submitLeaveRequest(ASHA, { fromDate: "2026-07-15", toDate: "", reason: "r", type: "work_from_home" })).resolves.toBeTruthy();
  });
});

describe("approve, reject, undo", () => {
  it("approval writes W, notifies, and undo clears it", async () => {
    mem.__seed("users/asha", { role: "sales_member", name: "Asha" });
    mem.__seed("leave_requests/w1", { memberId: "asha" });
    const req = wfh("w1", "2026-07-20");
    await approveWorkFromHome(req, { uid: "admin", name: "Tara" });
    expect(mem.__read("attendance/asha_2026-07-20")?.status).toBe("work_from_home");
    expect(mem.__read("leave_requests/w1")).toMatchObject({ status: "approved", reviewedByName: "Tara" });
    expect(notify.mock.calls.at(-1)?.[0]).toMatchObject({ title: "Work From Home Approved", link: "/sales/salary" });
    await undoLeaveDecision({ ...req, status: "approved" }, { uid: "admin" });
    expect(mem.__read("attendance/asha_2026-07-20")).toBeUndefined();
    expect(mem.__read("leave_requests/w1")?.status).toBe("pending");
  });

  it("is refused when two W days are already on the record that pay period; the leave approval never takes it", async () => {
    mark("2026-07-13", "work_from_home");
    mark("2026-07-14", "work_from_home");
    mark("2026-08-11", "work_from_home"); // another period — does not count
    mem.__seed("leave_requests/w2", { memberId: "asha" });
    await expect(approveWorkFromHome(wfh("w2", "2026-07-20"), { uid: "admin" })).rejects.toThrow(/already has 2/);
    expect(mem.__read("attendance/asha_2026-07-20")).toBeUndefined();
    await expect(approveLeaveRequest(wfh("w2", "2026-07-20"), { uid: "admin" })).rejects.toThrow(/approveWorkFromHome/);
  });

  it("rejection says work from home", async () => {
    mem.__seed("leave_requests/w3", { memberId: "asha" });
    await rejectLeaveRequest(wfh("w3", "2026-07-20"), "busy week", { uid: "admin" });
    expect(notify.mock.calls.at(-1)?.[0]).toMatchObject({
      title: "Work From Home Not Approved", message: "Your work-from-home request for 2026-07-20 was not approved: busy week",
    });
  });
});

describe("the screens", () => {
  const computation = () => computeSalary({
    month: "2026-07", monthlySalary: 26000, todayStr: "2026-07-20", config: DEFAULT_PAYROLL_CONFIG,
    days: periodDates(payPeriodForMonth("2026-07", 10)).map(date => ({ date, status: "full" as const })),
  });

  it("the member's form offers Work from home: one date, a required reason, the count, and refuses a third", async () => {
    mem.__seed("leave_requests/a", { ...wfh("a", "2026-07-13", { status: "approved" }) });
    render(<LeavePanel month="2026-07" config={DEFAULT_PAYROLL_CONFIG} computation={computation()} />);
    await waitFor(() => expect(screen.getByTestId("wfh-used").textContent).toBe("Work from home: 1 of 2 used"));

    fireEvent.click(screen.getByText("Apply for leave"));
    fireEvent.click(screen.getByTestId("leave-duration-work_from_home"));
    // Since 2026-12-16 work from home has a To date (two days at once).
    expect(screen.queryByLabelText(/^To/)).not.toBeNull();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-07-21" } });
    expect(screen.getByTestId("wfh-preview").textContent).toContain("This is 2 of 2 work-from-home days");
    expect((screen.getByTestId("leave-submit") as HTMLButtonElement).disabled).toBe(true); // no reason yet
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "AC repair" } });
    expect((screen.getByTestId("leave-submit") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("leave-submit"));
    await waitFor(() => expect(mem.__all("leave_requests").some(r => r.fromDate === "2026-07-21" && r.type === "work_from_home")).toBe(true));
    await waitFor(() => expect(screen.getByTestId("wfh-used").textContent).toBe("Work from home: 2 of 2 used"));
    expect(screen.getAllByTestId("leave-history-row").some(r => r.textContent?.includes("Work from home · 21 Jul"))).toBe(true);

    fireEvent.click(screen.getByText("Apply for leave"));
    fireEvent.click(screen.getByTestId("leave-duration-work_from_home"));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-07-22" } });
    expect(screen.getByText(/used 2 of 2 work-from-home days/)).toBeTruthy();
    expect((screen.getByTestId("leave-submit") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the approver sees a Work from home row and approving writes W", async () => {
    AUTH.user = { uid: "admin", name: "Tara", role: "tech_admin" };
    mem.__seed("users/asha", { role: "tech_member", name: "Asha" });
    mem.__seed("leave_requests/w9", { ...wfh("w9", "2026-07-20") });
    render(<LeaveApprovalsPanel />);
    await waitFor(() => expect(screen.getByTestId("leave-duration").textContent).toBe("Work from home"));
    expect(screen.getByTestId("leave-approval-row").textContent).toContain("works from home that day");
    fireEvent.click(screen.getByText("Approve"));
    await waitFor(() => expect(mem.__read("attendance/asha_2026-07-20")?.status).toBe("work_from_home"));
    AUTH.user = { uid: "asha", name: "Asha", role: "sales_member" };
  });
});
