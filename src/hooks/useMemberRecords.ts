import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { isCheckInRecord, watchHolidaysInRange, type AttendanceStatus } from "@/services/techAttendance";
import { watchCountsOf } from "@/services/lateWork";
import { SERVICE_CATALOG, isBulkCategory } from "@/utils/serviceCatalog";
import type { CheckinTimes } from "@/utils/memberStats";
import type { LateStrike } from "@/utils/lateWork";
import type { LeaveRequest } from "@/types/payroll";
import type { AppUser, Lead, Order, WorkAssignment } from "@/types";

/** Which figures a role has: ads for the tech team, sales for a salesperson, only an account for an admin. */
export type StatKind = "tech" | "sales" | "none";
export const statKindOf = (role: string | undefined): StatKind =>
  role === "tech_member" || role === "tech_team_leader" ? "tech" : role === "sales_member" ? "sales" : "none";

export interface MemberRecords {
  assignments: WorkAssignment[];
  orders: Order[];
  leads: Lead[];
  late: LateStrike[];
  /** Every leave and work-from-home request, newest first. */
  leaves: LeaveRequest[];
  marks: Map<string, AttendanceStatus>;
  checkins: CheckinTimes[];
  holidays: Set<string>;
}

const empty = (): MemberRecords =>
  ({ assignments: [], orders: [], leads: [], late: [], leaves: [], marks: new Map(), checkins: [], holidays: new Set() });

const BULK = SERVICE_CATALOG.map((c) => c.key).filter(isBulkCategory);
const ms = (t: unknown): number => (t as { toDate?: () => Date } | null)?.toDate?.()?.getTime?.() || 0;

/** Which parts the viewer may see: a team leader's switched-off menu items are not even read (`utils/leaderMenu`). */
export interface StatParts { work: boolean; attendance: boolean }
export const ALL_PARTS: StatParts = { work: true, attendance: true };

/**
 * Every record one member's statistics are made of, live.
 *
 * `loading` until EVERY source answered and `failed` as soon as one could not be read: figures from half the records
 * would look like facts ("0 days absent") and be wrong.
 */
export function useMemberRecords(member: AppUser, today: string, parts: StatParts = ALL_PARTS): { records: MemberRecords; loading: boolean; failed: boolean } {
  const uid = member.uid;
  const kind = statKindOf(member.role);
  // A Team Lead login linked to a personal account keeps its attendance there (people.md §9.13).
  const attendanceUid = (member.role === "tech_team_leader" && member.personalUid) || uid;
  const [state, setState] = useState<{ key: string; records: MemberRecords; got: Set<string>; failed: boolean }>(
    { key: "", records: empty(), got: new Set(), failed: false });
  const key = `${uid}|${kind}|${attendanceUid}|${today}|${parts.work}|${parts.attendance}`;

  useEffect(() => {
    setState({ key, records: empty(), got: new Set(), failed: false });
    if (kind === "none") return;
    const put = (source: string, change: (r: MemberRecords) => Partial<MemberRecords>) => setState((s) => s.key !== key ? s : ({
      ...s, records: { ...s.records, ...change(s.records) }, got: new Set(s.got).add(source),
    }));
    const fail = () => setState((s) => (s.key === key ? { ...s, failed: true } : s));
    const mine = (name: string, field: string, value: string) => query(collection(db, name), where(field, "==", value));

    // Kept apart, because either check-in collection may answer again on its own.
    const checkins: Record<string, CheckinTimes[]> = {};
    const watchCheckins = (name: "daily_checkins" | "salesCheckins", inAt: string, outAt: string) =>
      onSnapshot(mine(name, "memberId", attendanceUid), (snap) => {
        checkins[name] = snap.docs.map((d) => d.data()).filter((c) => isCheckInRecord(name, c))
          .map((c) => ({ date: c.date as string, inMs: ms((c as Record<string, unknown>)[inAt]), outMs: ms((c as Record<string, unknown>)[outAt]) }));
        put(name, () => ({ checkins: Object.values(checkins).flat() }));
      }, fail);

    const unsubs: (() => void)[] = [];
    if (parts.attendance) unsubs.push(
      onSnapshot(mine("attendance", "memberId", attendanceUid), (snap) => {
        const marks = new Map<string, AttendanceStatus>();
        snap.docs.forEach((d) => {
          const a = d.data() as { date?: string; status?: AttendanceStatus };
          if (a.date && a.status) marks.set(a.date, a.status);
        });
        put("attendance", () => ({ marks }));
      }, fail),
      onSnapshot(mine("leave_requests", "memberId", attendanceUid), (snap) => put("leaves", () => ({
        leaves: snap.docs.map((d) => ({ ...d.data(), id: d.id } as LeaveRequest)).sort((a, b) => (b.fromDate || "").localeCompare(a.fromDate || "")),
      })), fail),
      watchCheckins("daily_checkins", "checkedInAt", "checkedOutAt"),
      watchCheckins("salesCheckins", "checkInAt", "checkOutAt"),
      watchHolidaysInRange("2020-01-01", today, (holidays) => put("holidays", () => ({ holidays })), fail),
    );
    // Late counts belong to the person, so to the personal account of a linked lead.
    if (parts.attendance && kind === "tech") unsubs.push(watchCountsOf(attendanceUid, (late) => put("late", () => ({ late })), fail));
    if (parts.work && kind === "sales") {
      unsubs.push(onSnapshot(mine("leads", "assignedTo", uid),
        (snap) => put("leads", () => ({ leads: snap.docs.map((d) => ({ ...d.data(), id: d.id } as Lead)) })), fail));
    } else if (parts.work) {
      unsubs.push(
        onSnapshot(mine("work_assignments", "assignedTo", uid),
          (snap) => put("work", () => ({ assignments: snap.docs.map((d) => ({ ...d.data(), id: d.id } as WorkAssignment)) })), fail),
        onSnapshot(query(collection(db, "orders"), where("category", "in", BULK)),
          (snap) => put("orders", () => ({ orders: snap.docs.map((d) => ({ ...d.data(), id: d.id } as Order)) })), fail),
      );
    }
    return () => unsubs.forEach((u) => u());
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const sources = kind === "none" ? 0
    : (parts.attendance ? (kind === "tech" ? 6 : 5) : 0) + (parts.work ? (kind === "tech" ? 2 : 1) : 0);
  const current = state.key === key;
  return { records: state.records, loading: !current || (!state.failed && state.got.size < sources), failed: current && state.failed };
}
