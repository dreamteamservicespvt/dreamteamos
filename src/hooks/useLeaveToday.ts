/**
 * Is this person off today? (2026-12-23) Read by the check-in popup and the attendance page.
 *
 * Off = a full-day leave request covering today that is waiting or approved, or a mark on the attendance record that
 * already says so (an admin's Leave, Comp Off or Holiday). A half day and a work-from-home day are worked days: they
 * still check in. A rejected or withdrawn request is not leave, so the check-in question comes back.
 */
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/services/firebase";
import { fullDayLeaveOn, watchMemberLeaveRequests } from "@/services/leave";
import { attendanceKey } from "@/services/techAttendance";
import type { LeaveRequest } from "@/types/payroll";

const OFF_MARKS = new Set(["leave", "comp_off", "holiday"]);

export interface LeaveToday {
  /** False until both reads answered; nothing is asked before that. */
  loaded: boolean;
  onLeave: boolean;
  /** The request behind it; null when only the attendance mark says so. */
  request: LeaveRequest | null;
}

export function useLeaveToday(uid: string | undefined, today: string, enabled = true): LeaveToday {
  const key = uid && enabled ? `${uid}|${today}` : "";
  const [requests, setRequests] = useState<{ key: string; list: LeaveRequest[] } | null>(null);
  const [mark, setMark] = useState<{ key: string; status: string } | null>(null);

  useEffect(() => {
    if (!key || !uid) return;
    const unsubs = [
      watchMemberLeaveRequests(uid, (list) => setRequests({ key, list })),
      onSnapshot(
        doc(db, "attendance", attendanceKey(uid, today)),
        (snap) => setMark({ key, status: snap.exists() ? String(snap.data()?.status ?? "") : "" }),
        // Unreadable: no mark, which is the ordinary working day.
        () => setMark({ key, status: "" }),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [key, uid, today]);

  if (!key || requests?.key !== key || mark?.key !== key) return { loaded: false, onLeave: false, request: null };
  const request = fullDayLeaveOn(requests.list, today);
  return { loaded: true, onLeave: !!request || OFF_MARKS.has(mark.status), request };
}
