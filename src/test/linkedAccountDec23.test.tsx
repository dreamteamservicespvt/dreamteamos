import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Check in or leave, and one person with two logins (owner, 2026-12-23): the Team Lead login checks in, checks out,
 * applies for leave and plans the day FOR the linked personal account, and never decides about it.
 */
vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: { currentUser: { getIdToken: async () => "tok" } } }));
const sent = vi.hoisted(() => [] as { userId: string; title: string }[]);
vi.mock("@/services/notifications", () => ({ sendNotification: async (n: { userId: string; title: string }) => { sent.push(n); } }));
vi.mock("@/services/auditLog", () => ({ recordAudit: async () => undefined }));
vi.mock("@/components/smm/SmmDueCard", () => ({ default: () => null }));

const mem = await import("./memoryFirestore");
const { useAuthStore } = await import("@/store/authStore");
const { performCheckIn } = await import("@/utils/attendance");
const { approveLeaveRequest, rejectLeaveRequest, undoLeaveDecision, fullDayLeaveOn } = await import("@/services/leave");
const { setAttendanceOverride, clearAttendanceOverride } = await import("@/services/techAttendance");
const { verifyAssignments } = await import("@/services/workVerify");
const { getNavItems } = await import("@/utils/roleHelpers");
const { linkCandidates, linkedLeadOf } = await import("@/utils/linkedAccounts");
const { default: DailyCheckinPrompt } = await import("@/components/attendance/DailyCheckinPrompt");
const { default: DailyOpsPrompt } = await import("@/components/daily-ops/DailyOpsPrompt");
const { default: DailyOps } = await import("@/pages/shared/DailyOps");
const { default: MyAttendance } = await import("@/pages/tech-member/Dashboard");
const { default: LeaveApprovalsPanel } = await import("@/components/payroll/LeaveApprovalsPanel");
import type { AppUser, WorkAssignment } from "@/types";
import type { LeaveRequest } from "@/types/payroll";

const DAY = "2026-12-23"; // a Wednesday
const member = { uid: "asha", name: "Asha K", role: "tech_member", createdBy: "ta", isActive: true, phone: "+919876543210", leadUid: "ashaLead", salary: 15000 } as unknown as AppUser;
const lead = { uid: "ashaLead", name: "Asha Lead", role: "tech_team_leader", createdBy: "ta", isActive: true, phone: "9876543210", personalUid: "asha" } as unknown as AppUser;
const seedUser = (u: AppUser) => { const { uid, ...data } = u; mem.__seed(`users/${uid}`, data as never); };
const login = (u: AppUser) => useAuthStore.setState({ user: u, loading: false });
const T = (name: string) => document.querySelector(`[data-test="${name}"]`) as HTMLElement | null;
const found = (name: string) => waitFor(() => { const el = T(name); if (!el) throw new Error(`${name} is not on the page`); return el; }, { timeout: 8000 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 23, 10, 0));
  vi.stubGlobal("open", vi.fn());
  sessionStorage.clear();
  sent.length = 0;
  mem.__reset();
  seedUser(member); seedUser(lead);
  mem.__seed("users/ta", { name: "Tech Admin", role: "tech_admin", isActive: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); useAuthStore.setState({ user: null }); });

describe("the check-in popup: check in, or leave", () => {
  it("records a leave request for today without a check-in, tells the admin and the lead, and closes", async () => {
    seedUser({ ...lead, uid: "other", name: "Other Lead", personalUid: undefined } as AppUser);
    login(member);
    render(<DailyCheckinPrompt />);
    fireEvent.click(await found("on-leave-today"));
    await waitFor(() => expect(T("leave-submit")).toBeTruthy(), { timeout: 8000 });
    expect((document.getElementById("leave-from") as HTMLInputElement).value).toBe(DAY);
    // Held here until it is sent: the only ways on are Submit and Back.
    expect(screen.queryByText("Cancel")).toBeNull();
    fireEvent.change(document.getElementById("leave-reason")!, { target: { value: "Fever" } });
    fireEvent.click(T("leave-submit")!);
    await waitFor(() => expect(mem.__all("leave_requests")).toHaveLength(1));
    expect(mem.__all("leave_requests")[0]).toMatchObject({ memberId: "asha", fromDate: DAY, toDate: DAY, status: "pending" });
    expect(mem.__all("daily_checkins")).toEqual([]);
    await waitFor(() => expect(T("daily-checkin-prompt")).toBeNull(), { timeout: 4000 });
    // Never to her own Team Lead login.
    await waitFor(() => expect(sent.map((n) => n.userId).sort()).toEqual(["other", "ta"]));
  }, 20000);

  it("Back returns to the question and writes nothing", async () => {
    login(member);
    render(<DailyCheckinPrompt />);
    fireEvent.click(await found("on-leave-today"));
    fireEvent.click(await found("leave-today-back"));
    await waitFor(() => expect(screen.getByText("Check In Now")).toBeTruthy());
    expect(mem.__all("leave_requests")).toEqual([]);
  }, 15000);

  it("a half day sent from the popup still needs the check-in", async () => {
    login(member);
    render(<DailyCheckinPrompt />);
    fireEvent.click(await found("on-leave-today"));
    fireEvent.click(await found("leave-duration-half_day"));
    fireEvent.click(T("leave-submit")!);
    await waitFor(() => expect(mem.__all("leave_requests")).toHaveLength(1));
    await waitFor(() => expect(screen.getByText("Check In Now")).toBeTruthy());
  }, 15000);

  it("one check-in a day, whichever login does it, and the first time is kept", async () => {
    await performCheckIn(member, []);
    const first = mem.__read(`daily_checkins/asha_${DAY}`);
    await performCheckIn({ ...member, name: "Second" }, []);
    expect(mem.__all("daily_checkins")).toHaveLength(1);
    expect(mem.__read(`daily_checkins/asha_${DAY}`)).toEqual(first);
    expect(sent).toHaveLength(1);
  });

  it("the later of two requests decides nothing alone: approved wins, a refused one is not leave", () => {
    const r = (status: string) => ({ id: status, status, fromDate: DAY, toDate: DAY, duration: "full_day" } as unknown as LeaveRequest);
    expect(fullDayLeaveOn([r("rejected")], DAY)).toBeNull();
    expect(fullDayLeaveOn([r("pending"), r("approved")], DAY)?.status).toBe("approved");
  });
});

describe("a Team Lead login linked to the personal account", () => {
  it("checks in for the personal account", async () => {
    login(lead);
    render(<DailyCheckinPrompt />);
    await waitFor(() => expect(screen.getByText("Good day, Asha K!")).toBeTruthy());
    expect(screen.getByText("Saved to your personal account.")).toBeTruthy();
    fireEvent.click(screen.getByText("Check In Now"));
    await waitFor(() => expect(mem.__read(`daily_checkins/asha_${DAY}`)).toMatchObject({ memberId: "asha", memberName: "Asha K" }));
    expect(mem.__all("daily_checkins")).toHaveLength(1);
  });

  it("is not asked when the personal login already checked in, nor when it is not linked or the link is stale", async () => {
    mem.__seed(`daily_checkins/asha_${DAY}`, { memberId: "asha", date: DAY, status: "checked_in" });
    login(lead);
    const { unmount } = render(<DailyCheckinPrompt />);
    await new Promise((r) => setTimeout(r, 50));
    expect(T("daily-checkin-prompt")).toBeNull();
    unmount();
    mem.__reset();
    for (const u of [{ ...member, isActive: false }, { ...member, createdBy: "elsewhere" }, { ...member, role: "tech_team_leader" }]) {
      seedUser(u as AppUser);
      const r = render(<DailyCheckinPrompt />);
      await new Promise((ok) => setTimeout(ok, 30));
      expect(T("daily-checkin-prompt")).toBeNull();
      r.unmount();
    }
  });

  it("plans the day once: after the check-in, under the personal account", async () => {
    login(lead);
    render(<DailyOpsPrompt />);
    await new Promise((r) => setTimeout(r, 50));
    expect(T("daily-ops-prompt")).toBeNull();
    mem.__seed(`daily_checkins/asha_${DAY}`, { memberId: "asha", date: DAY, status: "checked_in" });
    await waitFor(() => expect(T("daily-ops-prompt")).toBeTruthy());
    mem.__seed(`daily_ops/asha_${DAY}`, { uid: "asha", name: "Asha K", role: "tech_member", teamAdminUid: "ta", date: DAY, items: [{ id: "1", text: "Edit" }] });
    await waitFor(() => expect(T("daily-ops-prompt")).toBeNull());
  });

  it("the team's plans show the two logins as one Team Leader, and list a missing one once", async () => {
    login({ uid: "ta", name: "Tech Admin", role: "tech_admin", isActive: true } as unknown as AppUser);
    const page = render(<MemoryRouter><DailyOps /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("No plan written (1)")).toBeTruthy());
    expect(screen.getByText("Asha K")).toBeTruthy();
    mem.__seed(`daily_ops/asha_${DAY}`, { uid: "asha", name: "Asha K", role: "tech_member", teamAdminUid: "ta", date: DAY, items: [{ id: "1", text: "Edit" }] });
    await waitFor(() => expect(screen.getByText("Asha K · Team Leader")).toBeTruthy());
    expect(screen.queryByText(/No plan written/)).toBeNull();
    page.unmount();
  });

  it("My Attendance: the personal account's day, its open work and its leave; a pending leave can be taken back", async () => {
    mem.__seed("work_assignments/w1", { assignedTo: "asha", status: "assigned" });
    mem.__seed("work_assignments/w2", { assignedTo: "asha", status: "in_progress" });
    mem.__seed("leave_requests/l1", { memberId: "asha", memberName: "Asha K", fromDate: DAY, toDate: DAY, status: "pending", duration: "full_day", month: "2026-12" });
    login(lead);
    render(<MemoryRouter><MyAttendance /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("You asked for leave today")).toBeTruthy());
    expect(screen.queryByText("Check In Now")).toBeNull();
    expect(screen.getByText("1 to start · 1 in progress")).toBeTruthy();
    expect(T("open-linked-account")?.textContent).toContain("Open my account");
    await waitFor(() => expect(screen.getByText("Apply for leave")).toBeTruthy());
    fireEvent.click(T("working-today")!);
    fireEvent.click(await screen.findByText("Withdraw and check in"));
    await waitFor(() => expect(mem.__read("leave_requests/l1")?.status).toBe("cancelled"));
    await waitFor(() => expect(mem.__read(`daily_checkins/asha_${DAY}`)).toBeTruthy());
  }, 15000);

  it("a lead with no link has no My Attendance page and no menu item", async () => {
    const plain = { ...lead, personalUid: undefined } as AppUser;
    login(plain);
    render(<MemoryRouter initialEntries={["/x"]}><Routes><Route path="/x" element={<MyAttendance />} /><Route path="/" element={<p>home</p>} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("home")).toBeTruthy());
    const paths = (u: AppUser) => getNavItems("tech_team_leader", u).map((i) => i.path);
    expect(paths(plain)).not.toContain("/team-leader/my-day");
    expect(paths(lead)).toContain("/team-leader/my-day");
    expect(paths({ ...lead, menuAccess: ["/team-leader/orders"] } as AppUser)).toContain("/team-leader/my-day");
  });
});

describe("nobody decides about themself", () => {
  const actor = { uid: "ashaLead", name: "Asha Lead" };
  const request = { id: "l1", memberId: "asha", memberName: "Asha K", fromDate: DAY, toDate: DAY, status: "pending", duration: "full_day", month: "2026-12" } as unknown as LeaveRequest;

  it("a linked lead cannot approve, refuse or undo their own leave, nor mark their own attendance", async () => {
    login(lead);
    mem.__seed("leave_requests/l1", request as never);
    await expect(approveLeaveRequest(request, actor)).rejects.toThrow(/your own account/);
    await expect(rejectLeaveRequest(request, "", actor)).rejects.toThrow(/your own account/);
    await expect(undoLeaveDecision({ ...request, status: "approved" }, actor)).rejects.toThrow(/your own account/);
    await expect(setAttendanceOverride(member, DAY, "full", actor)).rejects.toThrow(/your own account/);
    await expect(clearAttendanceOverride("asha", DAY)).rejects.toThrow(/your own account/);
    expect(mem.__all("attendance")).toEqual([]);
    expect(mem.__read("leave_requests/l1")?.status).toBe("pending");
    render(<LeaveApprovalsPanel />);
    await waitFor(() => expect(T("own-leave-request")).toBeTruthy());
    expect(screen.queryByText("Approve")).toBeNull();
  });

  it("verifies the others' work, never their own", async () => {
    login(lead);
    const job = (id: string, assignedTo: string) => {
      const j = { assignedTo, assignedToName: assignedTo, status: "completed", category: "poster" };
      mem.__seed(`work_assignments/${id}`, j);
      return { id, ...j } as unknown as WorkAssignment;
    };
    await expect(verifyAssignments([job("mine", "asha"), job("theirs", "ravi")], "ashaLead", (uid: string) => uid, lead)).rejects.toThrow(/your own account/);
    expect(mem.__read("work_assignments/mine")?.status).toBe("completed");
    expect(mem.__read("work_assignments/theirs")?.status).toBe("verified");
  });

  it("the Tech Admin still decides all of it", async () => {
    login({ uid: "ta", name: "Tech Admin", role: "tech_admin" } as unknown as AppUser);
    await setAttendanceOverride(member, DAY, "full", { uid: "ta", name: "Tech Admin" });
    expect(mem.__read(`attendance/asha_${DAY}`)?.status).toBe("full");
  });
});

describe("choosing the account to link", () => {
  it("offers the same phone first and never a member who is already linked, inactive or external", () => {
    const m = (uid: string, extra: object = {}) => ({ uid, name: uid, role: "tech_member", createdBy: "ta", isActive: true, ...extra } as unknown as AppUser);
    const free = { ...lead, personalUid: undefined } as AppUser;
    const taken = m("taken", { leadUid: "l2" });
    const team = [free, m("zed"), { ...member, leadUid: "goneLead" } as AppUser, taken,
      { uid: "l2", name: "L2", role: "tech_team_leader", personalUid: "taken" } as unknown as AppUser,
      m("off", { isActive: false }), m("ext", { externalCreator: true })];
    // A link to a lead who no longer exists holds nobody.
    expect(linkCandidates(free, team).map((x) => x.uid)).toEqual(["asha", "zed"]);
    expect(linkedLeadOf(taken, team)?.uid).toBe("l2");
  });
});
