import {
  addDoc, collection, doc, getDoc, getDocs, getDocsFromServer, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch,
} from "firebase/firestore";
import { format, parse } from "date-fns";
import { db } from "./firebase";
import { recordAudit } from "./auditLog";
import { sendNotification } from "./notifications";
import { fetchPayrollConfig } from "./payroll";
import { attendanceKey, isSunday, setAttendanceOverride, type AttendanceStatus } from "./techAttendance";
import { assertNotMyPersonalAccount } from "./ownAccount";
import { formatDayCount, payPeriodForDate, payPeriodForMonth, periodDates } from "@/utils/payrollEngine";
import {
  splitLeaveDays, describeLeaveSplit, isWholeDaySplit, type LeaveMark, type LeaveSplit,
} from "@/utils/leaveAllowance";
import { getSalaryRoute } from "@/utils/roleHelpers";
import {
  DEFAULT_PAYROLL_CONFIG, type LeaveDuration, type LeaveRequest, type LeaveRequestType, type LeaveStatus,
} from "@/types/payroll";
import type { AppUser, UserRole } from "@/types";

/**
 * Leave requests.
 *
 * Two paid leave days per PAY PERIOD (the 10th → 9th cycle, never the calendar month). Approving a
 * request writes an attendance override for each working day it covers: `leave` for the days that
 * fit inside the allowance, `absent` for the days beyond it.
 *
 * ── Why the overflow is an absence rather than "unpaid leave" ─────────────────────────────────
 * Both earn nothing, so the money is identical — but they are not the same fact about a person. A
 * day recorded as leave reads as a day off that was granted; only an absence reads as a day the
 * company did not agree to. The rule exists to draw that line, so it has to reach the attendance
 * record and not merely the payslip, where an "unpaid leave" row could be mistaken for generosity.
 *
 * The allowance is measured across the whole period, not per request — see utils/leaveAllowance
 * for why that distinction is what makes it an allowance at all.
 *
 * Approving and un-approving are symmetric: un-approving clears the same overrides it wrote,
 * whichever kind they were, so a mistaken approval leaves no trace on anyone's salary.
 *
 * ── Half-day leave (owner, 2026-10-12) ───────────────────────────────────────────────────────
 * A request is a full day (as always) or a HALF day: one working day, of which the member works one half. It uses
 * half a day of the same allowance. Inside it the day is written `half_leave` and paid in full (worked half + paid
 * leave half); past it the day is written `half` — paid as a half day, the half-day version of "leave past the
 * allowance counts as absence". `duration` on the request says which, and undo reads it back (`approvalMarks`).
 *
 * ── Work from home (owner, 2026-11-30) ────────────────────────────────────────────────────────
 * The same form (and the same `leave_requests` collection, `type: "work_from_home"`) asks for ONE working day worked
 * from home, with a reason. It is not leave: approval writes `work_from_home` (W), paid like a Full Day, and it never
 * touches the paid-leave allowance — every leave count here skips it. A member may hold at most
 * `PayrollConfig.workFromHomeQuota` (2) per pay period: pending + approved requests are counted at submit
 * (`workFromHomeTaken`), and W marks already on the attendance record at approval.
 */

/** A work-from-home request (2026-11-30)? Absent `type` is leave. */
export const isWorkFromHome = (request: Pick<LeaveRequest, "type">): boolean => request.type === "work_from_home";

/** The live policy's work-from-home days per pay period (2 when the stored policy predates it). */
export const workFromHomeQuotaOf = (config?: { workFromHomeQuota?: number }): number =>
  Math.max(0, Math.floor(config?.workFromHomeQuota ?? DEFAULT_PAYROLL_CONFIG.workFromHomeQuota ?? 2));

/**
 * The work-from-home days a member has ASKED FOR or been GIVEN in the pay period holding `date` — pending and
 * approved requests (a rejected or withdrawn one gives its day back). Pure; the panel and `submitLeaveRequest` share it.
 */
export function workFromHomeTaken(
  requests: LeaveRequest[],
  date: string,
  cycleStartDay = DEFAULT_PAYROLL_CONFIG.payDayOfMonth,
  excludeRequestId?: string,
): string[] {
  const period = periodMonthFor(date, cycleStartDay);
  return requests
    .filter(r => isWorkFromHome(r) && r.id !== excludeRequestId && (r.status === "pending" || r.status === "approved"))
    // A request may cover two days since 2026-12-16 — each day counts in its own pay period.
    .flatMap(r => requestWorkingDates(r))
    .filter(d => periodMonthFor(d, cycleStartDay) === period)
    .sort();
}

/**
 * ── Work from home for a range (owner, 2026-12-16: "at a time 2 days apply cheyyalekapothunnaru") ──
 * The days a work-from-home request from `fromDate` to `toDate` would ask for (working days only — Sundays and
 * announced holidays are days off anyway), or why it cannot be asked. Each day counts against the quota of ITS pay
 * period (10th → 9th), pending requests included. Pure: the form and `submitLeaveRequest` use the same answer.
 */
export function workFromHomeDaysFor(
  requests: LeaveRequest[],
  fromDate: string,
  toDate: string,
  cycleStartDay: number,
  quota: number,
  holidays: ReadonlySet<string> = new Set(),
): { days: string[]; invalid: string | null } {
  if (!fromDate) return { days: [], invalid: "Pick the day you will work from home." };
  const to = toDate || fromDate;
  if (to < fromDate) return { days: [], invalid: "End date is before the start date." };
  const days = leaveWorkingDates(fromDate, to).filter(d => !holidays.has(d));
  if (days.length === 0) {
    return { days, invalid: to === fromDate
      ? "That day is a Sunday — already a day off. Pick a working day."
      : "Those days are Sundays — already days off. Pick working days." };
  }
  for (const d of days) {
    const taken = workFromHomeTaken(requests, d, cycleStartDay);
    if (taken.includes(d)) return { days: [], invalid: `You have already asked to work from home on ${d}.` };
  }
  const byPeriod = new Map<string, string[]>();
  for (const d of days) {
    const p = periodMonthFor(d, cycleStartDay);
    byPeriod.set(p, [...(byPeriod.get(p) ?? []), d]);
  }
  for (const [, inPeriod] of byPeriod) {
    const left = Math.max(0, quota - workFromHomeTaken(requests, inPeriod[0], cycleStartDay).length);
    if (inPeriod.length > left) {
      return {
        days: [],
        invalid: left === 0
          ? `You have used ${quota} of ${quota} work-from-home days for this pay period (requests still waiting count too).`
          : `Only ${left} work-from-home day${left === 1 ? "" : "s"} left in this pay period — you picked ${inPeriod.length}.`,
      };
    }
  }
  return { days, invalid: null };
}

/** A half-day request? Absent `duration` is a full day — every request made before half days existed. */
export const isHalfDayLeave = (request: Pick<LeaveRequest, "duration">): boolean => request.duration === "half_day";

/** "Half day" / "Full day" — how a request's length is shown on every list. */
export const leaveDurationLabel = (request: Pick<LeaveRequest, "duration" | "type">): string =>
  isWorkFromHome(request) ? "Work from home" : isHalfDayLeave(request) ? "Half day" : "Full day";

/**
 * The working days a request covers. A half-day request is its ONE date, whatever `toDate` holds (it is written
 * equal to `fromDate`; reading only `fromDate` keeps a hand-edited document from becoming a range of half days).
 */
export function requestWorkingDates(request: Pick<LeaveRequest, "fromDate" | "toDate" | "duration" | "type">): string[] {
  // A work-from-home request covers fromDate → toDate since 2026-12-16 (older ones have toDate = fromDate).
  return isHalfDayLeave(request)
    ? leaveWorkingDates(request.fromDate, request.fromDate)
    : leaveWorkingDates(request.fromDate, request.toDate);
}

/** "half-day leave on 2026-07-22" / "leave 2026-07-20 → 2026-07-22" — a request in an audit line. */
function requestInWords(request: Pick<LeaveRequest, "fromDate" | "toDate" | "duration" | "type">): string {
  if (isWorkFromHome(request)) return `work from home on ${request.fromDate}`;
  if (isHalfDayLeave(request)) return `half-day leave on ${request.fromDate}`;
  return `leave ${request.fromDate}${request.toDate !== request.fromDate ? ` → ${request.toDate}` : ""}`;
}

/**
 * ── Dates that cannot be a real leave (2026-12-23) ──
 * A year is easily mistyped (and "26" is stored as the year 0026). One such request, 23 Dec 2020 → 24 Dec 2026, 1,880
 * days, was approved; the approval wrote Leave on two days and Absent on every other working day of every pay period
 * up to that date, over months the member had checked in and been paid for. And because its From was years back, Leave
 * history (which looked at From only) never showed it, so nobody could see why. A leave is therefore at most
 * MAX_LEAVE_SPAN days long, is asked for within MAX_LEAVE_PAST days of its first day, and starts within a year from now.
 * The form, the submit and the approval all ask here. Pure.
 */
export const MAX_LEAVE_SPAN = 62;
export const MAX_LEAVE_PAST = 62;
const MAX_LEAVE_AHEAD = 366;

/**
 * Days since 1970 of a yyyy-MM-dd, the year taken as written (`new Date(26, …)` would read year 26 as 1926). NaN for
 * anything that is not a real day ("", "2026-02-31", another format): the checks below must then say no, never yes.
 */
function dayNumber(dateStr: string | undefined): number {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr ?? "");
  if (!parts) return NaN;
  const [y, m, d] = parts.slice(1).map(Number);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? Math.round(t.getTime() / 86_400_000) : NaN;
}

/** The years a stored leave can lie in; a year outside them is a slip of the keyboard. */
const FIRST_LEAVE_DAY = dayNumber("2000-01-01");
const LAST_LEAVE_DAY = dayNumber("2100-12-31");

/**
 * Longer than any real leave, in a year nobody works in, or not real days at all: its days are never counted or written,
 * only undone. Every test is written so that NaN fails it.
 */
export function isImpossibleLeave(r: Pick<LeaveRequest, "fromDate" | "toDate">): boolean {
  const from = dayNumber(r.fromDate);
  const to = dayNumber(r.toDate || r.fromDate);
  return !(from >= FIRST_LEAVE_DAY && to <= LAST_LEAVE_DAY && to - from + 1 <= MAX_LEAVE_SPAN);
}

/** Why these dates cannot be asked for, in words for the member; null when they can. */
export function leaveDatesProblem(fromDate: string, toDate: string, today: string): string | null {
  const from = dayNumber(fromDate);
  const now = dayNumber(today);
  if (!Number.isFinite(from) || !Number.isFinite(dayNumber(toDate))) return "Check the dates: pick the From and To dates again.";
  if (now - from > MAX_LEAVE_PAST || from - now > MAX_LEAVE_AHEAD) {
    return `Check the year: the From date is ${fromDate}. Leave can start at most ${MAX_LEAVE_PAST} days back and within one year from today.`;
  }
  if (isImpossibleLeave({ fromDate, toDate })) {
    return `Check the dates: ${fromDate} to ${toDate} is longer than ${MAX_LEAVE_SPAN} days. Ask for a longer leave in parts.`;
  }
  return null;
}

/**
 * The full-day leave this person has asked for (waiting) or been given on `date`; null when they are expected at work.
 * The check-in question stays away for it (2026-12-23). A half day and a work-from-home day are worked days, and a
 * request with impossible dates covers nothing.
 */
export function fullDayLeaveOn(requests: readonly LeaveRequest[], date: string): LeaveRequest | null {
  const covers = requests.filter((r) => !isWorkFromHome(r) && !isHalfDayLeave(r) && !isImpossibleLeave(r)
    && r.fromDate <= date && (r.toDate || r.fromDate) >= date);
  return covers.find((r) => r.status === "approved") ?? covers.find((r) => r.status === "pending") ?? null;
}

/** A stored day for a list to print; one that is not a real day is printed as it is stored, so one bad record cannot stop the page. */
export const printDay = (d: string, pattern = "dd MMM"): string =>
  dayNumber(d) >= dayNumber("0001-01-01") ? format(parse(d, "yyyy-MM-dd", new Date()), pattern) : String(d ?? "");

/** The days a request covers for a list to print; for impossible dates, the days its approval really recorded. */
export const leaveDaysShown = (r: LeaveRequest): number =>
  isHalfDayLeave(r) ? 0.5
    : isImpossibleLeave(r) ? (r.leaveDates?.length ?? 0) + (r.absentDates?.length ?? 0)
      : requestWorkingDates(r).length;

/** Today as yyyy-MM-dd on this device. */
const localToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Every date in an inclusive range. */
export function datesBetween(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  const from = dayNumber(fromDate);
  const to = dayNumber(toDate);
  // Counted, not compared as text ("10000-01-01" sorts before "9999-12-31", so that loop never ended), and never more than
  // a year of days: unreadable or impossible dates give none.
  if (!(to - from <= MAX_LEAVE_AHEAD)) return out;
  for (let n = from; n <= to; n++) out.push(new Date(n * 86_400_000).toISOString().slice(0, 10));
  return out;
}

/**
 * The days a leave request actually consumes. Sundays are already non-working days, so marking
 * them as leave would wrongly burn quota for time nobody was due to work.
 */
export function leaveWorkingDates(fromDate: string, toDate: string): string[] {
  return datesBetween(fromDate, toDate).filter(d => !isSunday(d));
}

// ─── Reading ────────────────────────────────────────────────────────────────

/** Live leave requests for one member, newest first. */
export function watchMemberLeaveRequests(memberId: string, cb: (requests: LeaveRequest[]) => void): () => void {
  return onSnapshot(
    query(collection(db, "leave_requests"), where("memberId", "==", memberId)),
    snap => {
      const requests = snap.docs.map(d => ({ id: d.id, ...d.data() } as LeaveRequest));
      requests.sort((a, b) => b.fromDate.localeCompare(a.fromDate));
      cb(requests);
    },
    error => {
      console.error("Leave request listener failed:", error);
      cb([]);
    },
  );
}

/** Live leave requests awaiting a decision, oldest first so nobody waits indefinitely. */
export function watchPendingLeaveRequests(cb: (requests: LeaveRequest[]) => void): () => void {
  return onSnapshot(
    query(collection(db, "leave_requests"), where("status", "==", "pending")),
    snap => {
      const requests = snap.docs.map(d => ({ id: d.id, ...d.data() } as LeaveRequest));
      requests.sort((a, b) => a.fromDate.localeCompare(b.fromDate));
      cb(requests);
    },
    error => {
      console.error("Pending leave listener failed:", error);
      cb([]);
    },
  );
}

/**
 * Live leave requests across all members that touch a range of days. Asked by `toDate` and trimmed by `fromDate`, so a
 * request that began before the range but reaches into it is listed too (until 2026-12-23 it was not).
 */
export function watchLeaveRequestsInRange(
  startDate: string,
  endDate: string,
  cb: (requests: LeaveRequest[]) => void,
): () => void {
  return onSnapshot(
    query(collection(db, "leave_requests"), where("toDate", ">=", startDate)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() } as LeaveRequest)).filter(r => r.fromDate <= endDate)),
    error => {
      console.error("Leave range listener failed:", error);
      cb([]);
    },
  );
}

// ─── Quota ──────────────────────────────────────────────────────────────────

export interface LeaveBalance {
  quota: number;
  /** Working days already approved as leave inside this pay period. */
  used: number;
  remaining: number;
  /** Of the days in a pending request, how many would still be paid. */
  wouldBePaid: number;
  wouldBeUnpaid: number;
}

/**
 * How much paid leave a member has left in the pay period containing `fromDate`, and how a
 * request of `requestedDays` would split across paid and unpaid.
 *
 * Shown before submitting so nobody discovers their leave was unpaid on payday.
 */
export function leaveBalanceFor(
  approvedLeaveDates: string[],
  fromDate: string,
  requestedDays: number,
  quota = DEFAULT_PAYROLL_CONFIG.paidLeaveQuota,
  cycleStartDay = DEFAULT_PAYROLL_CONFIG.payDayOfMonth,
): LeaveBalance {
  const [y, m, d] = fromDate.split("-").map(Number);
  const period = payPeriodForDate(new Date(y, m - 1, d), cycleStartDay);
  const inPeriod = new Set(periodDates(period));

  const used = approvedLeaveDates.filter(date => inPeriod.has(date)).length;
  const remaining = Math.max(0, quota - used);
  const wouldBePaid = Math.min(requestedDays, remaining);

  return { quota, used, remaining, wouldBePaid, wouldBeUnpaid: Math.max(0, requestedDays - wouldBePaid) };
}

/** The pay period a date falls into, as a `yyyy-MM` label. */
export function periodMonthFor(dateStr: string, cycleStartDay = DEFAULT_PAYROLL_CONFIG.payDayOfMonth): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return payPeriodForDate(new Date(y, m - 1, d), cycleStartDay).month;
}

// ─── Writing ────────────────────────────────────────────────────────────────

export interface SubmitLeaveInput {
  fromDate: string;
  toDate: string;
  reason: string;
  /** Full day (the default) or half day — a half day is `fromDate` alone; `toDate` is ignored and written equal. */
  duration?: LeaveDuration;
  /** Leave (the default) or work from home (2026-11-30): one date, a reason required, within the period's quota. */
  type?: LeaveRequestType;
}

/** The member's own requests, read once — for the work-from-home quota at submit. */
async function memberRequests(memberId: string): Promise<LeaveRequest[]> {
  const snap = await getDocs(query(collection(db, "leave_requests"), where("memberId", "==", memberId)));
  return snap.docs.map(d => ({ ...(d.data() as LeaveRequest), id: d.id }));
}

/**
 * A member asks to work from home on one day (2026-11-30). Refused on a Sunday, without a reason, on a day they
 * already asked for, and once pending + approved work-from-home days in that pay period reach the quota (2).
 */
async function submitWorkFromHome(member: Pick<AppUser, "uid" | "name">, input: SubmitLeaveInput): Promise<string> {
  const reason = input.reason.trim();
  if (!reason) throw new Error("Write a reason for working from home.");

  const impossible = leaveDatesProblem(input.fromDate, input.toDate || input.fromDate, localToday());
  if (impossible) throw new Error(impossible);

  const policy = await fetchPayrollConfig();
  const quota = workFromHomeQuotaOf(policy);
  // One rule with the form: every day in range, each within its own pay period's quota (2026-12-16).
  const { days, invalid } = workFromHomeDaysFor(
    await memberRequests(member.uid), input.fromDate, input.toDate || input.fromDate, policy.payDayOfMonth, quota);
  if (invalid) throw new Error(invalid);
  const date = days[0];
  const lastDate = days[days.length - 1];

  const ref = await addDoc(collection(db, "leave_requests"), {
    memberId: member.uid,
    memberName: member.name,
    fromDate: date,
    toDate: lastDate,
    month: periodMonthFor(date, policy.payDayOfMonth),
    type: "work_from_home" satisfies LeaveRequestType,
    reason,
    status: "pending" satisfies LeaveStatus,
    createdAt: serverTimestamp(),
  });

  await recordAudit({
    action: "leave_submitted",
    actor: { uid: member.uid, name: member.name },
    target: { id: member.uid, name: member.name },
    summary: `${member.name} asked to work from home on ${days.join(", ")}`,
    after: { fromDate: date, toDate: lastDate, reason, type: "work_from_home" },
  });

  return ref.id;
}

/** Employee submits a leave request. Nothing hits attendance until someone approves it. */
export async function submitLeaveRequest(
  member: Pick<AppUser, "uid" | "name">,
  input: SubmitLeaveInput,
): Promise<string> {
  if (input.type === "work_from_home") return submitWorkFromHome(member, input);
  const halfDay = input.duration === "half_day";
  // A half day is one date: the day the member works half of.
  const toDate = halfDay ? input.fromDate : input.toDate;
  const impossible = leaveDatesProblem(input.fromDate, toDate, localToday());
  if (impossible) throw new Error(impossible);
  const days = leaveWorkingDates(input.fromDate, toDate);
  if (days.length === 0) {
    throw new Error(halfDay
      ? "That day is a Sunday — already a day off, so there is nothing to take half of."
      : "That range contains no working days — Sundays are already days off.");
  }

  const ref = await addDoc(collection(db, "leave_requests"), {
    memberId: member.uid,
    memberName: member.name,
    fromDate: input.fromDate,
    toDate,
    // Denormalised to the PAY period, not the calendar month, so quota maths lines up with salary.
    month: periodMonthFor(input.fromDate),
    // Written on every new request; a request without it is a full day (all of them before 2026-10-12). `kind`
    // ("paid" on every request, read by nothing) is no longer written — see LeaveRequest.kind.
    duration: (halfDay ? "half_day" : "full_day") satisfies LeaveDuration,
    reason: input.reason.trim(),
    status: "pending" satisfies LeaveStatus,
    createdAt: serverTimestamp(),
  });

  await recordAudit({
    action: "leave_submitted",
    actor: { uid: member.uid, name: member.name },
    target: { id: member.uid, name: member.name },
    summary: halfDay
      ? `${member.name} requested a half-day leave on ${input.fromDate}`
      : `${member.name} requested leave ${input.fromDate}${toDate !== input.fromDate ? ` → ${toDate}` : ""} (${days.length} working day${days.length === 1 ? "" : "s"})`,
    // Built field by field: Firestore refuses `undefined`, and an audit write that fails is silently lost.
    after: {
      fromDate: input.fromDate, toDate, reason: input.reason,
      duration: halfDay ? "half_day" : "full_day", workingDays: halfDay ? 0.5 : days.length,
    },
  });

  return ref.id;
}

/**
 * Leave a member already holds, split by how much of the allowance each day takes: `full` days weigh a whole day,
 * `half` days (half-day leave) half a day — what `splitLeaveDays` measures a new request against.
 */
export interface LeaveOnRecord {
  full: string[];
  half: string[];
}

/**
 * The days a member's APPROVED requests booked as leave, full and half (pure — the requests are passed in).
 *
 * Deliberately only the days recorded as leave: a day already settled as an absence has been paid
 * for once, and counting it against the allowance again would charge twice for one day off. A
 * half-day request's day is half a day (2026-10-12). `excludeRequestId` keeps a request from being
 * measured against itself when it is re-approved.
 */
export function approvedLeaveOnRequests(requests: LeaveRequest[], excludeRequestId?: string): LeaveOnRecord {
  const out: LeaveOnRecord = { full: [], half: [] };
  for (const r of requests) {
    // A work-from-home day (2026-11-30) is not leave.
    if (r.status !== "approved" || r.id === excludeRequestId || isWorkFromHome(r) || isImpossibleLeave(r)) continue;
    // Days this request itself booked as absence are not leave and never were.
    const absent = new Set(r.absentDates || []);
    const days = requestWorkingDates(r).filter(date => !absent.has(date));
    (isHalfDayLeave(r) ? out.half : out.full).push(...days);
  }
  return out;
}

/** The member's approved requests, read — the fallback when the attendance record cannot be. */
async function approvedLeaveFor(memberId: string, excludeRequestId?: string): Promise<LeaveOnRecord> {
  try {
    const snap = await getDocs(query(
      collection(db, "leave_requests"),
      where("memberId", "==", memberId),
      where("status", "==", "approved"),
    ));
    return approvedLeaveOnRequests(snap.docs.map(d => ({ ...(d.data() as LeaveRequest), id: d.id })), excludeRequestId);
  } catch (err) {
    // A failed lookup must not block an approval. The worst case is a generous split, which the
    // payroll engine's own quota pass still catches at salary time.
    console.error("[leave] could not read the member's approved leave:", err);
    return { full: [], half: [] };
  }
}

/**
 * Every working day this member holds as LEAVE on the attendance record itself — the source the
 * salary is priced from: `leave` marks as full days, `half_leave` marks as half days (2026-10-12).
 *
 * ── Why the record and not the requests (2026-10-09) ─────────────────────────────────────────
 * Counting approved requests missed leave an admin marked straight onto the grid (it belongs to no
 * request), so an approval could hand out a third "paid" leave day: the grid said L, the salary
 * (which applies the allowance itself) deducted it, and nobody could see why. It also kept counting
 * a day the admin had since changed to Present. The record has neither problem. A Sunday never
 * counts — the weekly off is not leave. `excludeDates` keeps a request from being measured against
 * its own days when it is approved again.
 *
 * Falls back to the requests when the record cannot be read.
 */
async function leaveDatesOnRecord(memberId: string, excludeDates: Set<string>, excludeRequestId?: string): Promise<LeaveOnRecord> {
  try {
    const snap = await getDocs(query(collection(db, "attendance"), where("memberId", "==", memberId)));
    const marks = snap.docs
      .map(d => d.data() as { date?: string; status?: string })
      .filter(a => !!a.date && !excludeDates.has(a.date) && !isSunday(a.date));
    return {
      full: marks.filter(a => a.status === "leave").map(a => a.date as string),
      half: marks.filter(a => a.status === "half_leave").map(a => a.date as string),
    };
  } catch (err) {
    console.error("[leave] could not read the member's attendance; counting approved requests instead:", err);
    return approvedLeaveFor(memberId, excludeRequestId);
  }
}

/**
 * Where this member's salary-and-leave page is, for the notification's link.
 *
 * Every leave notification linked `/tech/salary`, a tech-member route — a sales member's "Leave
 * Approved" opened a page their role cannot see. One read of the member's user record.
 */
async function salaryLinkFor(memberId: string): Promise<string> {
  try {
    const snap = await getDoc(doc(db, "users", memberId));
    return getSalaryRoute((snap.data() as { role?: UserRole } | undefined)?.role);
  } catch {
    return getSalaryRoute(null);
  }
}

/**
 * Approve a request, marking each day as either leave or an absence.
 *
 * ── Why the classification happens here ───────────────────────────────────────────────────────
 * Two paid days per pay period; everything past them is an absence. That verdict has to reach the
 * ATTENDANCE record, not just the payslip — an absence that shows as "Leave" on the calendar is
 * indistinguishable from an approved day off, which is exactly the distinction the rule exists to
 * make. So the split is decided at approval and written into the overrides themselves.
 *
 * The allowance is measured against the leave already on the member's attendance record in that
 * period (see `leaveDatesOnRecord`), so the third day off in a cycle is unpaid whether it arrives
 * on its own, inside a batch, or after an admin marked leave on the grid — and against the live
 * policy's allowance and cycle, the ones the salary uses.
 *
 * Returns the split, so the approver is told what the approval actually did (the panel used to
 * report its own pre-approval estimate, "all paid", for a request that had just become absences).
 *
 * A half-day request (2026-10-12) is settled the same way at half the weight: `half_leave` when half a day of the
 * allowance is left, `half` when it is not; leave already on record counts `half_leave` marks as half a day.
 */
export async function approveLeaveRequest(
  request: LeaveRequest,
  actor: { uid: string; name?: string },
): Promise<LeaveSplit> {
  assertNotMyPersonalAccount(request.memberId);
  // Never settle a work-from-home day against the leave allowance — it has its own approval.
  if (isWorkFromHome(request)) throw new Error("A work-from-home request is approved with approveWorkFromHome.");
  // A request already in the list may predate the check at submit, or come from an old app on somebody's phone.
  if (isImpossibleLeave(request)) {
    throw new Error(`The dates look wrong (${request.fromDate} to ${request.toDate}). Reject it and ask for a new request.`);
  }
  const halfDay = isHalfDayLeave(request);
  const days = requestWorkingDates(request);
  const [policy, used, link] = await Promise.all([
    fetchPayrollConfig(),
    leaveDatesOnRecord(request.memberId, new Set(days), request.id),
    salaryLinkFor(request.memberId),
  ]);
  const split = splitLeaveDays({
    requestedDates: days,
    duration: halfDay ? "half_day" : "full_day",
    alreadyApprovedLeaveDates: used.full,
    alreadyApprovedHalfLeaveDates: used.half,
    quota: policy.paidLeaveQuota,
    cycleStartDay: policy.payDayOfMonth,
  });

  await Promise.all(split.days.map(day =>
    setAttendanceOverride(
      { uid: request.memberId, name: request.memberName },
      day.date,
      // leave / absent for a full day; half_leave / half for a half day.
      day.mark,
      actor,
    ),
  ));

  await updateDoc(doc(db, "leave_requests", request.id), {
    status: "approved" satisfies LeaveStatus,
    // Recorded on the request so the decision is auditable, and so a later request measuring the
    // allowance can tell which of these days were leave and which were already absence.
    leaveDates: split.leaveDates,
    absentDates: split.absentDates,
    reviewedBy: actor.uid,
    reviewedByName: actor.name || "",
    reviewedAt: serverTimestamp(),
  });

  const range = `${request.fromDate}${request.toDate !== request.fromDate ? ` → ${request.toDate}` : ""}`;
  await recordAudit({
    action: "leave_approved",
    actor,
    target: { id: request.memberId, name: request.memberName },
    month: request.month,
    summary: isWholeDaySplit(split) && !halfDay
      ? `Approved ${request.memberName}'s leave ${range} — ${split.leaveDates.length} paid leave, ${split.absentDates.length} absence`
      : `Approved ${request.memberName}'s ${requestInWords(request)} — ${formatDayCount(split.paidDays)} paid leave, ${formatDayCount(split.unpaidDays)} unpaid`,
    before: { status: request.status },
    after: {
      status: "approved", duration: halfDay ? "half_day" : "full_day",
      leaveDates: split.leaveDates, absentDates: split.absentDates, paidDays: split.paidDays, unpaidDays: split.unpaidDays,
    },
  });

  const when = `${request.fromDate}${request.toDate !== request.fromDate ? ` to ${request.toDate}` : ""}`;
  await sendNotification({
    userId: request.memberId,
    type: "leave_approved",
    title: halfDay ? "Half-day Leave Approved" : "Leave Approved",
    // Said plainly and up front. Discovering on payday that half the week was unpaid is the
    // complaint this whole rule has to avoid causing. A half day always says how it is paid.
    message: halfDay
      ? `Your half-day leave on ${request.fromDate} ${split.unpaidDays > 0 ? "is approved" : "has been approved"}. ${describeLeaveSplit(split)}`
      : split.unpaidDays > 0
        ? `Your leave for ${when} is approved. ${describeLeaveSplit(split)}`
        : `Your leave for ${when} has been approved.`,
    link,
  }).catch(() => undefined);

  return split;
}

/**
 * Approve a work-from-home request (2026-11-30): writes `work_from_home` (W) on its day — paid like a Full Day, no
 * allowance used. Refused when the member already holds the quota (2) of W marks in that pay period on the
 * attendance record (an admin may have marked some by hand), so the limit holds whoever asked or marked first.
 */
export async function approveWorkFromHome(
  request: LeaveRequest,
  actor: { uid: string; name?: string },
): Promise<void> {
  assertNotMyPersonalAccount(request.memberId);
  const dates = requestWorkingDates(request);
  const date = dates.join(", ");
  const [policy, link, marks] = await Promise.all([
    fetchPayrollConfig(),
    salaryLinkFor(request.memberId),
    getDocs(query(collection(db, "attendance"), where("memberId", "==", request.memberId)))
      .then(snap => snap.docs.map(d => d.data() as { date?: string; status?: string }))
      .catch(err => {
        // A failed read must not block the approval; the submit already counted the requests.
        console.error("[leave] could not read the member's attendance for the work-from-home limit:", err);
        return [] as { date?: string; status?: string }[];
      }),
  ]);
  const quota = workFromHomeQuotaOf(policy);
  // Each day against its own pay period: W marks already there (other days) + this request's days there ≤ quota.
  const mine = new Set(dates);
  for (const d of dates) {
    const period = periodMonthFor(d, policy.payDayOfMonth);
    const held = marks.filter(m =>
      m.status === "work_from_home" && !!m.date && !mine.has(m.date) && periodMonthFor(m.date, policy.payDayOfMonth) === period);
    const asked = dates.filter(x => periodMonthFor(x, policy.payDayOfMonth) === period).length;
    if (held.length + asked > quota) {
      throw new Error(`${request.memberName} already has ${held.length} of ${quota} work-from-home days in this pay period.`);
    }
  }

  for (const d of dates) {
    await setAttendanceOverride({ uid: request.memberId, name: request.memberName }, d, "work_from_home", actor);
  }
  await updateDoc(doc(db, "leave_requests", request.id), {
    status: "approved" satisfies LeaveStatus,
    reviewedBy: actor.uid,
    reviewedByName: actor.name || "",
    reviewedAt: serverTimestamp(),
  });

  await recordAudit({
    action: "leave_approved",
    actor,
    target: { id: request.memberId, name: request.memberName },
    month: request.month,
    summary: `Approved ${request.memberName}'s work from home on ${date}`,
    before: { status: request.status },
    after: { status: "approved", type: "work_from_home", date },
  });

  await sendNotification({
    userId: request.memberId,
    type: "leave_approved",
    title: "Work From Home Approved",
    message: `You can work from home on ${date}. The day counts as a full working day.`,
    link,
  }).catch(() => undefined);
}

/** "work-from-home" / "half-day leave" / "leave" — a request in a sentence. */
const requestNoun = (request: Pick<LeaveRequest, "duration" | "type">): string =>
  isWorkFromHome(request) ? "work-from-home" : isHalfDayLeave(request) ? "half-day leave" : "leave";

export async function rejectLeaveRequest(
  request: LeaveRequest,
  note: string,
  actor: { uid: string; name?: string },
): Promise<void> {
  assertNotMyPersonalAccount(request.memberId);
  await updateDoc(doc(db, "leave_requests", request.id), {
    status: "rejected" satisfies LeaveStatus,
    reviewedBy: actor.uid,
    reviewedByName: actor.name || "",
    reviewedAt: serverTimestamp(),
    reviewNote: note.trim(),
  });

  const what = requestNoun(request);
  await recordAudit({
    action: "leave_rejected",
    actor,
    target: { id: request.memberId, name: request.memberName },
    month: request.month,
    summary: `Rejected ${request.memberName}'s ${what} ${request.fromDate}: ${note.trim() || "no reason given"}`,
    before: { status: request.status },
    after: { status: "rejected", note },
  });

  await sendNotification({
    userId: request.memberId,
    type: "leave_rejected",
    title: isWorkFromHome(request) ? "Work From Home Not Approved" : "Leave Not Approved",
    message: note.trim()
      ? `Your ${what} request for ${request.fromDate} was not approved: ${note.trim()}`
      : `Your ${what} request for ${request.fromDate} was not approved.`,
    link: await salaryLinkFor(request.memberId),
  }).catch(() => undefined);
}

/**
 * What the approval of `request` wrote on each of its days — `leave` within the allowance,
 * `absent` beyond it. A request approved before the split was recorded wrote `leave` on every day.
 * A half-day request's one day holds `half_leave` within the allowance, `half` beyond it (2026-10-12).
 */
export function approvalMarks(
  request: Pick<LeaveRequest, "fromDate" | "toDate" | "leaveDates" | "absentDates" | "duration" | "type">,
): Map<string, LeaveMark | Extract<AttendanceStatus, "work_from_home">> {
  // A work-from-home approval wrote W on each of its days (one day before 2026-12-16).
  if (isWorkFromHome(request)) {
    return new Map(requestWorkingDates(request).map((d): [string, "work_from_home"] => [d, "work_from_home"]));
  }
  const absent = new Set(request.absentDates || []);
  const half = isHalfDayLeave(request);
  return new Map(requestWorkingDates(request).map((date): [string, LeaveMark] => [
    date,
    absent.has(date) ? (half ? "half" : "absent") : (half ? "half_leave" : "leave"),
  ]));
}

/**
 * Undo a decision, putting the request back to pending.
 *
 * Un-approving clears the attendance overrides the approval wrote, so a mistaken approval cannot
 * leave phantom leave days silently reducing someone's salary — but ONLY a day still holding the
 * mark the approval put there. It used to clear every day of the request, so a day an admin had
 * since corrected by hand (Leave → Present, say) was wiped back to whatever the check-ins said.
 *
 * A day that ANOTHER approved request also covers goes back to that request's own mark, not to the check-in: the
 * approval being undone had written over it (2026-12-23). The member's marks are read once, from the server (a
 * half-loaded cache would undo half a request), and written in batches; the request turns pending only after all of
 * them, so an undo that fails part-way can simply be pressed again.
 *
 * Returns how many days it took back.
 */
export async function undoLeaveDecision(
  request: LeaveRequest,
  actor: { uid: string; name?: string },
): Promise<number> {
  assertNotMyPersonalAccount(request.memberId);
  const undone = request.status === "approved" ? await takeBackMarks(request, actor) : 0;

  await updateDoc(doc(db, "leave_requests", request.id), {
    status: "pending" satisfies LeaveStatus,
    reviewNote: "",
  });

  await recordAudit({
    action: request.status === "approved" ? "leave_rejected" : "leave_approved",
    actor,
    target: { id: request.memberId, name: request.memberName },
    month: request.month,
    summary: `Undid the ${request.status} decision on ${request.memberName}'s ${requestNoun(request)} ${request.fromDate}`,
    before: { status: request.status },
    after: { status: "pending", daysTakenBack: undone },
  });
  return undone;
}

/** The mark the approval of `request` wrote on `date` — `approvalMarks` for one day, without walking the whole range. */
function markWrittenOn(request: LeaveRequest, absent: ReadonlySet<string>, date: string): AttendanceStatus | null {
  const lastDate = isHalfDayLeave(request) ? request.fromDate : request.toDate;
  if (date < request.fromDate || date > lastDate || isSunday(date)) return null;
  if (isWorkFromHome(request)) return "work_from_home";
  if (isHalfDayLeave(request)) return absent.has(date) ? "half" : "half_leave";
  return absent.has(date) ? "absent" : "leave";
}

async function takeBackMarks(request: LeaveRequest, actor: { uid: string; name?: string }): Promise<number> {
  const [marks, requests] = await Promise.all([
    getDocsFromServer(query(collection(db, "attendance"), where("memberId", "==", request.memberId))),
    memberRequests(request.memberId),
  ]);
  const absent = new Set(request.absentDates || []);
  const days = marks.docs
    .map(d => d.data() as { date?: string; status?: string })
    .filter(m => !!m.date && m.status === markWrittenOn(request, absent, m.date))
    .map(m => m.date as string);

  const others = new Map<string, AttendanceStatus>();
  for (const r of requests) {
    if (r.id === request.id || r.status !== "approved" || isImpossibleLeave(r)) continue;
    approvalMarks(r).forEach((status, date) => others.set(date, status));
  }

  // 500 writes is a batch's limit.
  for (let i = 0; i < days.length; i += 400) {
    const batch = writeBatch(db);
    for (const date of days.slice(i, i + 400)) {
      const ref = doc(db, "attendance", attendanceKey(request.memberId, date));
      const other = others.get(date);
      if (!other) batch.delete(ref);
      else batch.set(ref, {
        memberId: request.memberId, memberName: request.memberName || "", date, month: date.slice(0, 7), status: other,
        markedBy: actor.uid, markedByName: actor.name || "", markedAt: serverTimestamp(),
      }, { merge: true });
    }
    await batch.commit();
  }
  return days.length;
}

/** Employee withdraws their own request before it's decided. */
export async function cancelLeaveRequest(
  request: LeaveRequest,
  actor: { uid: string; name?: string },
): Promise<void> {
  await updateDoc(doc(db, "leave_requests", request.id), {
    status: "cancelled" satisfies LeaveStatus,
  });

  await recordAudit({
    action: "leave_submitted",
    actor,
    target: { id: request.memberId, name: request.memberName },
    month: request.month,
    summary: `${request.memberName} withdrew their ${requestNoun(request)} request for ${request.fromDate}`,
    before: { status: request.status },
    after: { status: "cancelled" },
  });
}

/** Approved leave dates for a member inside a pay period — for quota display. */
export function approvedLeaveDatesIn(requests: LeaveRequest[], month: string, cycleStartDay?: number): string[] {
  const inPeriod = new Set(periodDates(payPeriodForMonth(month, cycleStartDay)));
  return requests
    // Work-from-home days (2026-11-30) are not leave.
    .filter(r => r.status === "approved" && !isWorkFromHome(r))
    .flatMap(r => leaveWorkingDates(r.fromDate, r.toDate))
    .filter(date => inPeriod.has(date));
}
