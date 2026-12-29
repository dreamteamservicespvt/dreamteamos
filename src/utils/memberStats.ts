import { format } from "date-fns";
import { isFinished } from "@/utils/assignmentDays";
import { bulkVideosOf, isBulkVideoOrder } from "@/utils/bulkVideos";
import { dayOfStamp } from "@/utils/memberTenure";
import { cycleForDate } from "@/utils/performanceCycle";
import { pendingOf } from "@/utils/salePayments";
import { isApprovedSale, isAwaitingApproval, saleDay, saleItemsOf } from "@/utils/salesRevenue";
import { collectionsOf } from "@/utils/salesPay";
import { categoryLabel } from "@/utils/serviceCatalog";
import { isSmmMonthJob } from "@/utils/smmPackage";
import { workCountsOn } from "@/utils/workDates";
import { isHalfDayLeave, isImpossibleLeave, isWorkFromHome, requestWorkingDates } from "@/services/leave";
import { daysBetween, resolveStatus, summarize, type AttendanceStatus } from "@/services/techAttendance";
import type { Lead, Order, WorkAssignment } from "@/types";
import type { LeaveRequest, PayrollConfig } from "@/types/payroll";

/**
 * Everything one member did, in figures (owner, 2026-12-29: "complete statistics" when a profile is opened).
 *
 * Nothing is counted in a new way here: a job counts on the day it was given (`workCountsOn`), revenue is approved
 * sales on the sale's own day, collected money on the day it came, and a day's attendance is the attendance grid's
 * own answer. A new way of counting would show one person two different months on two screens.
 */

/** Inclusive `yyyy-MM-dd` bounds; null = all time. */
export type StatWindow = { from: string; to: string } | null;
export const inWindow = (day: string | null | undefined, w: StatWindow): boolean =>
  !w || (!!day && day >= w.from && day <= w.to);

/** The month (10th to 9th) a day belongs to, named by the month it starts in. */
export const cycleMonthOf = (day: string): string =>
  format(cycleForDate(new Date(`${day}T00:00:00`)).from, "yyyy-MM");

export interface CountRow { label: string; count: number; amount: number }
const addTo = (map: Map<string, CountRow>, label: string, amount: number) => {
  const row = map.get(label) ?? { label, count: 0, amount: 0 };
  row.count += 1;
  row.amount += amount;
  map.set(label, row);
};
const biggestFirst = (map: Map<string, CountRow>) =>
  [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

/* ── Tech work ─────────────────────────────────────────────────────────────────────────────────── */

export interface WorkEntry {
  day: string | undefined;
  /** `running` = a social-media month: open all month by design, so never "still to finish". */
  state: "pending" | "running" | "toVerify" | "verified";
  kind: string;
  value: number;
}

/** Jobs, plus the bulk videos: those live only as slots on the order and never become a job of their own. */
export function workEntries(uid: string, assignments: WorkAssignment[], orders: Order[] = []): WorkEntry[] {
  const out: WorkEntry[] = [];
  for (const a of assignments) {
    if (a.assignedTo !== uid) continue;
    const done = isFinished(a);
    // The sale was deleted before it was finished: nobody is to make that one.
    if (!done && a.saleDeleted) continue;
    out.push({
      day: workCountsOn(a),
      state: a.status === "verified" ? "verified" : done ? "toVerify" : isSmmMonthJob(a) ? "running" : "pending",
      kind: categoryLabel(a.category || "other"),
      value: a.totalPrice || 0,
    });
  }
  for (const order of orders) {
    if (!isBulkVideoOrder(order)) continue;
    const live = order.status !== "deleted" && order.status !== "cancelled";
    const slots = bulkVideosOf(order);
    const unit = order.unitAmount || (slots.length ? Math.round((order.amount || 0) / slots.length) : 0);
    for (const slot of slots) {
      if (slot.assignedTo !== uid) continue;
      const done = slot.status === "completed";
      if (!done && !live) continue;
      out.push({
        day: dayOfStamp(slot.assignedAt) ?? dayOfStamp(slot.completedAt),
        state: done ? "verified" : "pending",
        kind: categoryLabel(order.category),
        value: unit,
      });
    }
  }
  return out;
}

export interface WorkStats {
  given: number; done: number; verified: number; toVerify: number; pending: number; running: number;
  /** Client value of the finished work, ₹. */
  value: number;
  kinds: CountRow[];
}

export function workStats(entries: WorkEntry[], w: StatWindow): WorkStats {
  const s: WorkStats = { given: 0, done: 0, verified: 0, toVerify: 0, pending: 0, running: 0, value: 0, kinds: [] };
  const kinds = new Map<string, CountRow>();
  for (const e of entries) {
    if (!inWindow(e.day, w)) continue;
    s.given += 1;
    s[e.state] += 1;
    const done = e.state === "verified" || e.state === "toVerify";
    if (done) { s.done += 1; s.value += e.value; }
    addTo(kinds, e.kind, done ? e.value : 0);
  }
  s.kinds = biggestFirst(kinds);
  return s;
}

/* ── Sales ─────────────────────────────────────────────────────────────────────────────────────── */

export interface SalesStats {
  /** Numbers given in the period, and of THOSE: called, and turned into a client. */
  numbers: number; called: number; won: number;
  sales: number; revenue: number;
  awaiting: number; awaitingCount: number;
  /** Approved money that came in during the period. */
  collected: number;
  /** Still to come on the approved sales of the period. */
  toCollect: number;
  services: CountRow[];
}

export function salesStats(leads: Lead[], w: StatWindow): SalesStats {
  const s: SalesStats = {
    numbers: 0, called: 0, won: 0, sales: 0, revenue: 0, awaiting: 0, awaitingCount: 0, collected: 0, toCollect: 0, services: [],
  };
  const services = new Map<string, CountRow>();
  for (const lead of leads) {
    const items = saleItemsOf(lead);
    if (inWindow(dayOfStamp(lead.createdAt), w)) {
      const won = items.some(isApprovedSale);
      s.numbers += 1;
      if (won) s.won += 1;
      // A number sold to was spoken to, whatever its call status was left at.
      if (won || (lead.status && lead.status !== "not_called")) s.called += 1;
    }
    for (const item of items) {
      if (!inWindow(saleDay(item, lead), w)) continue;
      if (isApprovedSale(item)) {
        s.sales += 1;
        s.revenue += item.amount || 0;
        s.toCollect += pendingOf(item, lead);
        addTo(services, categoryLabel(item.category || "other"), item.amount || 0);
      } else if (isAwaitingApproval(item)) {
        s.awaitingCount += 1;
        s.awaiting += item.amount || 0;
      }
    }
  }
  for (const c of collectionsOf(leads)) if (c.status === "verified" && inWindow(c.day, w)) s.collected += c.amount;
  s.services = biggestFirst(services);
  return s;
}

/* ── Attendance ────────────────────────────────────────────────────────────────────────────────── */

export interface CheckinTimes { date: string; inMs: number; outMs: number }

export interface AttendanceInput {
  marks: Map<string, AttendanceStatus>;
  checkins: CheckinTimes[];
  holidays: Set<string>;
  today: string;
  /** The person still works here. Somebody who left is counted to their last record, not absent for ever after. */
  active: boolean;
  /** Their joining day or the day the login was made, whichever is earlier: a mark before it is a mistake. */
  notBefore?: string;
}

/**
 * The days attendance can speak about: from the FIRST record, not the joining day.
 *
 * Every past working day without a check-in reads as Absent, so counting from a joining date older than the app
 * would invent months of absence for the people who have been here longest.
 */
export function attendanceSpan(i: Omit<AttendanceInput, "holidays">): { from: string; to: string } | null {
  const days = [...i.marks.keys(), ...i.checkins.map((c) => c.date)]
    .filter((d) => d <= i.today && (!i.notBefore || d >= i.notBefore)).sort();
  if (!days.length) return null;
  return { from: days[0], to: i.active ? i.today : days[days.length - 1] };
}

export interface AttendanceStats {
  present: number; half: number; workFromHome: number; leave: number; absent: number; penaltyAbsent: number;
  holidayWork: number; compOff: number; workingDays: number;
  /** Present out of the working days, 0 to 100; null when there was no working day. */
  rate: number | null;
  /** Average hours between check-in and check-out, on the days that have both. */
  hoursPerDay: number | null;
}

export function attendanceStats(i: AttendanceInput, w: StatWindow, config?: Partial<PayrollConfig>): AttendanceStats | null {
  const span = attendanceSpan(i);
  if (!span) return null;
  const from = w && w.from > span.from ? w.from : span.from;
  const to = w && w.to < span.to ? w.to : span.to;
  const checked = new Set(i.checkins.map((c) => c.date));
  // Tallied month by month, as the salary does: the leave allowance starts again on every 10th.
  const months = new Map<string, { date: string; status: AttendanceStatus | null }[]>();
  if (from <= to) {
    for (const date of daysBetween(from, to)) {
      const key = cycleMonthOf(date);
      if (!months.has(key)) months.set(key, []);
      months.get(key)!.push({
        date,
        status: resolveStatus({
          override: i.marks.get(date), checkedIn: checked.has(date), dateStr: date,
          hasFestivalHoliday: i.holidays.has(date), todayStr: i.today,
        }),
      });
    }
  }
  const s: AttendanceStats = {
    present: 0, half: 0, workFromHome: 0, leave: 0, absent: 0, penaltyAbsent: 0, holidayWork: 0, compOff: 0,
    workingDays: 0, rate: null, hoursPerDay: null,
  };
  for (const days of months.values()) {
    const t = summarize(days, config);
    s.present += t.presentDays;
    s.half += t.half;
    s.workFromHome += t.workFromHome;
    s.leave += t.leave + t.halfLeave / 2;
    s.absent += t.absent;
    s.penaltyAbsent += t.penaltyAbsent;
    s.holidayWork += t.holidayWork;
    s.compOff += t.compOff + t.compOffUnpaid;
    s.workingDays += t.full + t.half + t.workFromHome + t.leave + t.halfLeave + t.absent + t.compOff + t.compOffUnpaid;
  }
  if (s.workingDays) s.rate = Math.round((s.present / s.workingDays) * 100);

  // Once per day: two records of one day are one day at work.
  const byDay = new Map<string, { inMs: number; outMs: number }>();
  for (const c of i.checkins) {
    if (c.date < from || c.date > to) continue;
    const p = byDay.get(c.date);
    byDay.set(c.date, p
      ? { inMs: p.inMs && c.inMs ? Math.min(p.inMs, c.inMs) : p.inMs || c.inMs, outMs: Math.max(p.outMs, c.outMs) }
      : { inMs: c.inMs, outMs: c.outMs });
  }
  const hours = [...byDay.values()].filter((d) => d.inMs && d.outMs > d.inMs).map((d) => (d.outMs - d.inMs) / 3600000);
  if (hours.length) s.hoursPerDay = hours.reduce((a, b) => a + b, 0) / hours.length;
  return s;
}

/* ── Leaves applied for ────────────────────────────────────────────────────────────────────────── */

export interface LeaveStats {
  /** Requests with at least one day in the period; the days are working days, a half day is ½. */
  requests: number; days: number;
  approved: number; waiting: number; refused: number;
  /** Approved days past the paid allowance: on the attendance record they are absent (or an unpaid half). */
  unpaid: number;
  /** Work-from-home days asked for: never leave. */
  workFromHome: number;
}

/** A request taken back by the member, or one with a mistyped year, is no leave they applied for. */
export const countsAsAsked = (r: LeaveRequest): boolean => r.status !== "cancelled" && !isImpossibleLeave(r);

/** What the member ASKED for, whatever became of it; the days really taken are the attendance record's. */
export function leaveStats(requests: LeaveRequest[], w: StatWindow): LeaveStats {
  const s: LeaveStats = { requests: 0, days: 0, approved: 0, waiting: 0, refused: 0, unpaid: 0, workFromHome: 0 };
  for (const r of requests) {
    if (!countsAsAsked(r)) continue;
    const dates = requestWorkingDates(r).filter((d) => inWindow(d, w));
    if (!dates.length) continue;
    if (isWorkFromHome(r)) { s.workFromHome += dates.length; continue; }
    const each = isHalfDayLeave(r) ? 0.5 : 1;
    const days = dates.length * each;
    s.requests += 1;
    s.days += days;
    if (r.status === "approved") {
      s.approved += days;
      s.unpaid += (r.absentDates ?? []).filter((d) => inWindow(d, w)).length * each;
    } else if (r.status === "pending") s.waiting += days;
    else s.refused += days;
  }
  return s;
}

/* ── Month by month ────────────────────────────────────────────────────────────────────────────── */

export interface MonthRow {
  month: string;
  from: string;
  to: string;
  work: WorkStats | null;
  sales: SalesStats | null;
  attendance: AttendanceStats | null;
  leave: LeaveStats;
}

/** Every month (10th to 9th) from the first record to the last one, newest first. */
export function monthRows(input: {
  entries: WorkEntry[] | null; leads: Lead[] | null; attendance: AttendanceInput | null; leaves?: LeaveRequest[]; today: string; config?: Partial<PayrollConfig>;
}): MonthRow[] {
  const days: string[] = [];
  for (const e of input.entries ?? []) if (e.day) days.push(e.day);
  for (const lead of input.leads ?? []) {
    const made = dayOfStamp(lead.createdAt);
    if (made) days.push(made);
    for (const item of saleItemsOf(lead)) { const d = saleDay(item, lead); if (d) days.push(d); }
  }
  for (const c of collectionsOf(input.leads ?? [])) if (c.day) days.push(c.day);
  const span = input.attendance ? attendanceSpan(input.attendance) : null;
  if (span) days.push(span.from, span.to);
  for (const r of input.leaves ?? []) if (countsAsAsked(r)) days.push(r.fromDate, r.toDate > input.today ? input.today : r.toDate);
  const known = days.filter((d) => d >= "2000-01-01" && d <= input.today).sort();
  if (!known.length) return [];

  const rows: MonthRow[] = [];
  const last = known[known.length - 1];
  for (let cycle = cycleForDate(new Date(`${known[0]}T00:00:00`)); ;) {
    const from = format(cycle.from, "yyyy-MM-dd");
    const to = format(cycle.to, "yyyy-MM-dd");
    if (from > last) break;
    const w = { from, to };
    const present = span && span.from <= to && span.to >= from;
    rows.push({
      month: from.slice(0, 7), from, to,
      work: input.entries ? workStats(input.entries, w) : null,
      sales: input.leads ? salesStats(input.leads, w) : null,
      attendance: present ? attendanceStats(input.attendance!, w, input.config) : null,
      leave: leaveStats(input.leaves ?? [], w),
    });
    cycle = cycleForDate(new Date(cycle.to.getFullYear(), cycle.to.getMonth(), cycle.to.getDate() + 1));
  }
  return rows.reverse();
}
