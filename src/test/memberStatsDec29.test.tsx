/**
 * 2026-12-29 — when each person joined, on every card, and complete statistics when a profile is opened. The pure
 * figures first, then the page as the main admin and as a team leader (no ₹, own team only), on the in-memory Firestore.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { joinedOf, tenureText } from "@/utils/memberTenure";
import {
  attendanceSpan, attendanceStats, leaveStats, monthRows, salesStats, workEntries, workStats, type AttendanceInput,
} from "@/utils/memberStats";
import type { LeaveRequest } from "@/types/payroll";
import type { Lead, Order, WorkAssignment } from "@/types";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("@/services/notifications", () => ({ sendNotification: vi.fn(async () => undefined) }));
const AUTH: { user: Record<string, unknown> } = { user: {} };
vi.mock("@/store/authStore", () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(AUTH) }));

const mem = await import("./memoryFirestore");
const MemberStatsPage = (await import("@/pages/shared/MemberStatsPage")).default;
const TeamAttendance = (await import("@/pages/shared/TeamAttendance")).default;

configure({ testIdAttribute: "data-test" });

const at = (day: string, hour = 11) => mem.Timestamp.fromDate(new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`));

describe("when somebody joined", () => {
  it("takes the HR joining date, else the day the login was made, and says which", () => {
    expect(joinedOf({ createdAt: at("2026-09-01") }, { joiningDate: "2026-08-12" })).toEqual({ day: "2026-08-12", source: "hr" });
    expect(joinedOf({ createdAt: at("2026-09-01") }, { joiningDate: "" })).toEqual({ day: "2026-09-01", source: "account" });
    // Typing mistakes are not dates.
    expect(joinedOf({ createdAt: at("2026-09-01") }, { joiningDate: "0206-08-12" })?.source).toBe("account");
    expect(joinedOf({}, { joiningDate: "2026-02-31" })).toBeNull();
  });
  it("says the time in words", () => {
    expect(tenureText("2026-08-12", "2026-12-29")).toBe("4 months 17 days");
    expect(tenureText("2025-10-29", "2026-12-29")).toBe("1 year 2 months");
    expect(tenureText("2025-11-04", "2026-12-29")).toBe("1 year 1 month 25 days");
    expect(tenureText("2026-12-28", "2026-12-29")).toBe("1 day");
    expect(tenureText("2026-12-29", "2026-12-29")).toBe("today");
    expect(tenureText("2027-01-05", "2026-12-29")).toBe("");
  });
});

const job = (over: Record<string, unknown>) =>
  ({ id: "j", assignedTo: "a", date: "2026-12-15", status: "assigned", category: "festival", totalPrice: 1000, ...over }) as unknown as WorkAssignment;

describe("work figures", () => {
  const jobs = [
    job({ id: "1", status: "verified" }), job({ id: "2", status: "completed", totalPrice: 500 }), job({ id: "3" }),
    job({ id: "4", saleDeleted: true }), job({ id: "5", assignedTo: "b", status: "verified" }),
    job({ id: "6", status: "verified", date: "2026-11-15" }),
  ];
  it("counts what was given, finished and still open, of this person only", () => {
    const s = workStats(workEntries("a", jobs), null);
    expect(s).toMatchObject({ given: 4, done: 3, verified: 2, toVerify: 1, pending: 1, value: 2500 });
  });
  it("keeps to the period", () => {
    expect(workStats(workEntries("a", jobs), { from: "2026-12-10", to: "2027-01-09" })).toMatchObject({ given: 3, done: 2, value: 1500 });
  });
  it("counts the bulk videos, which are slots on the order and no jobs", () => {
    const order = {
      id: "o", category: "bulk_ads", status: "assigned", amount: 3000, quantity: 3,
      bulkVideos: [
        { n: 1, assignedTo: "a", status: "completed", assignedAt: at("2026-12-15") },
        { n: 2, assignedTo: "a", status: "pending", assignedAt: at("2026-12-15") },
        { n: 3, assignedTo: "b", status: "completed", assignedAt: at("2026-12-15") },
      ],
    } as unknown as Order;
    expect(workStats(workEntries("a", [], [order]), null)).toMatchObject({ given: 2, done: 1, pending: 1, value: 1000 });
  });
});

const lead = (over: Record<string, unknown>) =>
  ({ id: "l", assignedTo: "s", status: "not_called", createdAt: at("2026-12-12"), saleItems: [], ...over }) as unknown as Lead;

describe("sales figures", () => {
  it("revenue is approved sales only; waiting ones stand beside it; rejected ones nowhere", () => {
    const s = salesStats([
      lead({ id: "1", status: "sale_done", saleItems: [
        { saleId: "x", category: "festival", amount: 5000, verificationStatus: "verified", submittedAt: at("2026-12-13") },
        { saleId: "y", category: "festival", amount: 700, verificationStatus: "pending", submittedAt: at("2026-12-14") },
        { saleId: "z", category: "festival", amount: 900, verificationStatus: "rejected", submittedAt: at("2026-12-14") },
      ] }),
      lead({ id: "2", status: "interested" }), lead({ id: "3" }),
    ], null);
    expect(s).toMatchObject({ numbers: 3, called: 2, won: 1, sales: 1, revenue: 5000, awaiting: 700, awaitingCount: 1 });
  });
});

const attendance = (over: Partial<AttendanceInput> = {}): AttendanceInput => ({
  marks: new Map([["2026-12-15", "leave"]]),
  // Mon 14 and Thu 17 checked in; Wed 16 nothing at all; Fri 18 is "today".
  checkins: [
    { date: "2026-12-14", inMs: Date.parse("2026-12-14T04:00:00Z"), outMs: Date.parse("2026-12-14T12:00:00Z") },
    { date: "2026-12-17", inMs: Date.parse("2026-12-17T04:00:00Z"), outMs: 0 },
  ],
  holidays: new Set(), today: "2026-12-18", active: true, ...over,
});

describe("attendance figures", () => {
  it("starts at the first record, so no absence is invented before it", () => {
    expect(attendanceSpan(attendance({ notBefore: "2026-01-01" }))).toEqual({ from: "2026-12-14", to: "2026-12-18" });
    expect(attendanceStats(attendance(), null)).toMatchObject({ present: 2, leave: 1, absent: 1, workingDays: 4, rate: 50, hoursPerDay: 8 });
  });
  it("is not absent for ever after somebody left", () => {
    expect(attendanceStats(attendance({ active: false, today: "2027-06-30" }), null)).toMatchObject({ absent: 1, workingDays: 4 });
  });
  it("has nothing to say without a record", () => {
    expect(attendanceStats(attendance({ marks: new Map(), checkins: [] }), null)).toBeNull();
  });
});

const ask = (over: Partial<LeaveRequest>) =>
  ({ id: "r", memberId: "a", fromDate: "2026-12-14", toDate: "2026-12-14", reason: "Fever", status: "approved", ...over }) as LeaveRequest;

describe("leaves applied", () => {
  const asked = [
    ask({ fromDate: "2026-12-11", toDate: "2026-12-14", absentDates: ["2026-12-14"] }), // Fri to Mon: the Sunday is no leave
    ask({ duration: "half_day" }), ask({ status: "pending" }), ask({ status: "rejected" }),
    ask({ status: "cancelled" }), ask({ type: "work_from_home" }), ask({ fromDate: "2020-12-23", toDate: "2026-12-24" }),
  ];
  it("counts working days, halves, and what became of each; impossible dates and work from home apart", () => {
    expect(leaveStats(asked, null)).toEqual({ requests: 4, days: 5.5, approved: 3.5, waiting: 1, refused: 1, unpaid: 1, workFromHome: 1 });
  });
  it("splits a leave over two months by its days", () => {
    const over = [ask({ fromDate: "2026-12-08", toDate: "2026-12-11" })];
    const rows = monthRows({ entries: null, leads: null, attendance: null, leaves: over, today: "2026-12-18" });
    expect(rows.map((r) => [r.month, r.leave.days])).toEqual([["2026-12", 2], ["2026-11", 2]]);
  });
});

it("month by month adds up to the whole, newest first", () => {
  const entries = workEntries("a", [job({ id: "1", status: "verified" }), job({ id: "2", date: "2026-10-12", status: "verified" })]);
  const rows = monthRows({ entries, leads: null, attendance: attendance(), today: "2026-12-18" });
  expect(rows.map((r) => r.month)).toEqual(["2026-12", "2026-11", "2026-10"]);
  expect(rows.map((r) => r.work!.done)).toEqual([1, 0, 1]);
  expect(rows[1].attendance).toBeNull();
});

const open = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/main-admin/team/:memberId" element={<MemberStatsPage />} />
      <Route path="/team-leader/team/:memberId" element={<MemberStatsPage />} />
      <Route path="/team-leader/attendance" element={<TeamAttendance />} />
    </Routes>
  </MemoryRouter>);
const figure = (id: string) => screen.getByTestId(`stat-${id}`).textContent;

describe("the page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 18, 12, 0));
    mem.__reset();
    AUTH.user = { uid: "boss", role: "main_admin" };
    mem.__seed("users/a", { name: "Arjun", role: "tech_member", isActive: true, createdBy: "admin", createdAt: at("2026-09-01") });
    mem.__seed("users/s", { name: "Sam", role: "sales_member", isActive: true, createdBy: "sadmin", createdAt: at("2026-11-20") });
    mem.__seed("users/x", { name: "Xavi", role: "tech_member", isActive: true, createdBy: "other", createdAt: at("2026-09-01") });
    mem.__seed("employee_profiles/a", { uid: "a", joiningDate: "2026-08-12" });
    mem.__seed("work_assignments/1", { assignedTo: "a", date: "2026-12-15", status: "verified", category: "festival", totalPrice: 1000 });
    mem.__seed("work_assignments/2", { assignedTo: "a", date: "2026-12-16", status: "assigned", category: "festival", totalPrice: 700 });
    mem.__seed("leave_requests/r1", { memberId: "a", fromDate: "2026-12-15", toDate: "2026-12-16", reason: "Family function", status: "rejected" });
    mem.__seed("daily_checkins/a_2026-12-14", { memberId: "a", date: "2026-12-14", checkedInAt: at("2026-12-14", 9), checkedOutAt: at("2026-12-14", 18) });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("main admin: joining date, work with its value, attendance", async () => {
    open("/main-admin/team/a");
    await waitFor(() => expect(figure("given")).toContain("2"));
    expect(screen.getByTestId("stats-joined").textContent).toContain("12 Aug 2026");
    expect(screen.getByTestId("stats-joined").textContent).toContain("4 months 6 days");
    expect(screen.getByTestId("total-days").textContent).toBe("Total days128");
    expect(screen.getByTestId("overall-present").textContent).toBe("Days worked1");
    expect(screen.getByTestId("overall-leave").textContent).toBe("Leaves applied2 days");
    expect(screen.getByTestId("leave-list").textContent).toContain("Family function");
    expect(figure("done")).toContain("1");
    expect(figure("value")).toContain("₹1,000");
    expect(figure("absent")).toContain("3");
  });

  it("a salesperson has sales figures, and the login day stands in for a missing joining date", async () => {
    mem.__seed("leads/l", { assignedTo: "s", status: "sale_done", createdAt: at("2026-12-12"),
      saleItems: [{ saleId: "x", category: "festival", amount: 5000, verificationStatus: "verified", submittedAt: at("2026-12-13") }] });
    open("/main-admin/team/s");
    await waitFor(() => expect(figure("revenue")).toContain("₹5,000"));
    expect(screen.getByTestId("stats-joined").textContent).toContain("Login made on20 Nov 2026");
    expect(screen.queryByTestId("stat-given")).toBeNull();
  });

  it("a team leader sees the same person without one rupee, and nobody of another team", async () => {
    AUTH.user = { uid: "lead", role: "tech_team_leader", createdBy: "admin" };
    const { container } = open("/team-leader/team/a");
    await waitFor(() => expect(figure("given")).toContain("2"));
    expect(container.textContent).not.toContain("₹");
    cleanup();
    open("/team-leader/team/x");
    expect(await screen.findByText("This person is not in your team.")).toBeTruthy();
  });

  it("a leader whose Attendance is switched off sees the work, and no attendance or leave is even read", async () => {
    AUTH.user = { uid: "lead", role: "tech_team_leader", createdBy: "admin", menuAccess: ["/team-leader/work-assign"] };
    mem.__failReads("attendance"); // a read would show the failed note
    open("/team-leader/team/a");
    await waitFor(() => expect(figure("given")).toContain("2"));
    for (const id of ["stats-failed", "overall-present", "overall-leave", "leave-list", "stat-leave-requests"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("a leader whose Work Assign is switched off sees attendance and leaves only", async () => {
    AUTH.user = { uid: "lead", role: "tech_team_leader", createdBy: "admin", menuAccess: ["/team-leader/attendance"] };
    open("/team-leader/team/a");
    expect(await screen.findByTestId("overall-present")).toBeTruthy();
    expect(screen.queryByTestId("stat-given")).toBeNull();
  });

  it("a read that failed shows no figures instead of zeros", async () => {
    mem.__failReads("attendance");
    open("/main-admin/team/a");
    expect(await screen.findByTestId("stats-failed")).toBeTruthy();
    expect(screen.queryByTestId("stat-given")).toBeNull();
  });

  it("the name on Team Attendance opens it", async () => {
    AUTH.user = { uid: "lead", role: "tech_team_leader", createdBy: "admin" };
    open("/team-leader/attendance");
    const table = await screen.findByTestId("attendance-table");
    fireEvent.click(await within(table).findByRole("button", { name: "Arjun" }));
    expect(await screen.findByTestId("member-stats-page")).toBeTruthy();
  });
});
