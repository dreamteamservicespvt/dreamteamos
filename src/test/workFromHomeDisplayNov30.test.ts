/**
 * 2026-11-30 — Work from home (owner: "every member gets two work-from-home days a month, shown as W like leave is
 * L"). The display half: the W mark (Worked on holiday moved to HW), the tally and the salary (a W day is paid like a
 * Full Day and never touches the leave allowance), and the Social Media board (a W person is working, a pending
 * work-from-home request is not "asked for leave").
 */
import { describe, expect, it } from "vitest";
import { computeSalary, deductionsFor, netPayable, payPeriodForMonth, periodDates } from "@/utils/payrollEngine";
import { ATTENDANCE_META, dayLabel, dayMark, isSunday, summarize } from "@/services/techAttendance";
import type { AttendanceStatus } from "@/services/techAttendance";
import { halfDayLeaveAskedOn, leaveAskedOn, todayStatusOf } from "@/utils/smmAttendance";
import { presenceByUid, serverTodayKind } from "@/utils/smmServerPresence";

const MONTH = "2026-07";
const period = payPeriodForMonth(MONTH, 10); // 10 Jul → 9 Aug
const dates = periodDates(period);
const AFTER = "2026-08-20"; // the period has ended
const working = dates.filter((d) => !isSunday(d));

function days(exceptions: Record<string, AttendanceStatus> = {}) {
  return dates.map((date) => ({ date, status: (exceptions[date] ?? (isSunday(date) ? "holiday" : "full")) as AttendanceStatus }));
}

describe("the W mark", () => {
  it("W is work from home; Worked on holiday is HW", () => {
    expect(dayMark("work_from_home", working[0], false)).toBe("W");
    expect(dayLabel("work_from_home", working[0], false)).toBe("Work from home");
    expect(ATTENDANCE_META.holiday_work.short).toBe("HW");
    const sunday = dates.find((d) => isSunday(d))!;
    expect(dayMark("holiday_work", sunday, false)).toBe("HW");
  });
});

describe("tally and salary", () => {
  it("summarize counts W apart from P, and presence includes it", () => {
    const s = summarize(days({ [working[0]]: "work_from_home", [working[1]]: "work_from_home" }));
    expect(s.workFromHome).toBe(2);
    expect(s.full).toBe(working.length - 2);
    expect(s.presentDays).toBe(working.length);
    // Never leave: the allowance is untouched.
    expect(s.leave).toBe(0);
    expect(s.leavesLeft).toBe(2);
  });

  it("a W day is paid exactly like a Full Day — no deduction", () => {
    const all = computeSalary({ month: MONTH, monthlySalary: 26000, days: days(), todayStr: AFTER, period });
    const wfh = computeSalary({
      month: MONTH, monthlySalary: 26000, todayStr: AFTER, period,
      days: days({ [working[0]]: "work_from_home", [working[3]]: "work_from_home" }),
    });
    expect(wfh.fullDays).toBe(all.fullDays);
    expect(wfh.workFromHomeDays).toBe(2);
    expect(wfh.workFromHomeDates).toEqual([working[0], working[3]].sort());
    expect(netPayable(wfh)).toBe(netPayable(all));
    expect(deductionsFor(wfh).total).toBe(0);
    expect(wfh.paidLeavesRemaining).toBe(2);
  });
});

describe("the Social Media board", () => {
  const DAY = "2026-12-01"; // a Tuesday

  it("a W mark is present", () => {
    expect(todayStatusOf({ checksIn: true, mark: "work_from_home", dayOff: false, leaveAsked: false }).kind).toBe("present");
    expect(serverTodayKind({ checksIn: true, mark: "work_from_home", dayOff: false, leaveAsked: false })).toBe("present");
  });

  it("a pending work-from-home request is not a leave asked for", () => {
    const requests = [
      { memberId: "wfh", fromDate: DAY, toDate: DAY, status: "pending", type: "work_from_home" },
      { memberId: "leave", fromDate: DAY, toDate: DAY, status: "pending" },
    ];
    expect([...leaveAskedOn(requests, DAY)]).toEqual(["leave"]);
    expect(halfDayLeaveAskedOn(requests, DAY).size).toBe(0);
  });

  it("the server checker ignores work-from-home requests, pending or approved", () => {
    const users = [{ uid: "wfh", name: "A", role: "tech_member", isActive: true }, { uid: "none", name: "B", role: "tech_member", isActive: true }];
    const docs = {
      day: DAY, marks: [], checkins: [], holidays: new Set<string>(),
      leaveRequests: [
        { memberId: "wfh", fromDate: DAY, toDate: DAY, status: "pending", type: "work_from_home" },
        { memberId: "wfh", fromDate: DAY, toDate: DAY, status: "approved", type: "work_from_home" },
      ],
    };
    const p = presenceByUid(users, docs);
    // Exactly what someone with no request at all gets — not "on leave", not "asked for leave".
    expect(p.get("wfh")).toEqual(p.get("none"));
  });
});
