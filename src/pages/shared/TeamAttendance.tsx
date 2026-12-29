import { useEffect, useMemo, useState } from "react";
import { leaderSeesPay } from "@/utils/leaderMenu";
import { collection, onSnapshot } from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import { db } from "@/services/firebase";
import { useAuthStore } from "@/store/authStore";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { CalendarDays, ChevronLeft, ChevronRight, PartyPopper, Trash2, Users, X, CheckCircle2, User, CalendarClock, Clock3, UserCheck, Search } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { isMyPersonalAccount, OWN_ACCOUNT_MESSAGE } from "@/services/ownAccount";
import { removeCountsOfDay } from "@/services/lateWork";
import type { AppUser } from "@/types";
import {
  ATTENDANCE_META,
  AttendanceStatus,
  announceHoliday,
  clearAttendanceOverride,
  daysBetween,
  deleteHoliday,
  isSunday,
  resolveStatus,
  summarize,
  setAttendanceOverride,
  todayDate,
  watchCheckedInDaysInRange,
  watchHolidayRecordsInRange,
  watchOverridesInRange,
  attendanceKey,
  Holiday,
  HOLIDAY_MARK,
  HOLIDAY_TONE,
} from "@/services/techAttendance";
import { currentPayMonth, formatDayCount, payPeriodForMonth } from "@/utils/payrollEngine";
import { watchPayrollLines } from "@/services/payrollRun";
import { memberPeriodPay } from "@/utils/teamAttendancePay";
import type { PayrollLine } from "@/types/payroll";
import { periodMonthFor } from "@/services/leave";
import { useToday } from "@/hooks/useToday";
import { usePayrollConfig } from "@/hooks/usePayrollConfig";
import { EMPLOYMENT_LABELS, employmentOf, setEmploymentType } from "@/services/employment";
import { sendNotification } from "@/services/notifications";
import { getWhatsAppUrl, normalizePhone } from "@/utils/phone";
import LeaveApprovalsPanel from "@/components/payroll/LeaveApprovalsPanel";
import LeaveHistoryPanel from "@/components/payroll/LeaveHistoryPanel";
import AttendanceGrid from "@/components/attendance/AttendanceGrid";
import { MessageCircle } from "lucide-react";

const shiftMonth = (month: string, delta: number): string => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return format(d, "yyyy-MM");
};

/** Every mark an admin can set by hand, in the editor's order — Half-day leave (HL) since 2026-10-12. */
const STATUS_ORDER: AttendanceStatus[] = ["full", "half", "absent", "leave", "half_leave", "holiday"];

export default function TeamAttendance() {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  /**
   * A PAY month, not a calendar one — the cycle runs 10th → 9th, which is the span the salary, the
   * leave quota and the deductions are all settled over. A grid showing 1–31 against a payslip
   * settling 10 → 9 meant the days the team counted were not the days they were paid for.
   */
  // The live payroll policy: the cycle's start day and the leave allowance the totals count against
  // — the same document the salary reads, so the grid and the payslip cover the same days.
  const payrollConfig = usePayrollConfig();
  const [month, setMonth] = useState<string>(() => currentPayMonth(payrollConfig.payDayOfMonth));
  const [overrides, setOverrides] = useState<Map<string, AttendanceStatus>>(new Map());
  /** A listener could not read — the grid would show check-in-only days as if they were the record. */
  const [readFailed, setReadFailed] = useState(false);
  const [holidays, setHolidays] = useState<Map<string, Holiday>>(new Map());
  const [checkedIn, setCheckedIn] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ member: AppUser; date: string; current: AttendanceStatus | null } | null>(null);
  /** Confirmation popup shown immediately after a manual status is applied: the individual
   *  member's date, time-marked, and attendance detail — before offering the WhatsApp step. */
  const [confirmStep, setConfirmStep] = useState<{ member: AppUser; date: string; status: AttendanceStatus; markedAt: Date } | null>(null);
  /** WhatsApp step shown after a manual status is applied: prefilled, fully editable message. */
  const [waStep, setWaStep] = useState<{ member: AppUser; date: string; status: AttendanceStatus; message: string } | null>(null);
  const [holidayModal, setHolidayModal] = useState(false);
  const [holidayDate, setHolidayDate] = useState<string>(todayDate());
  const [holidayLabel, setHolidayLabel] = useState<string>("");
  const [savingHoliday, setSavingHoliday] = useState(false);
  const [search, setSearch] = useState("");
  /** Full-time / Part-time filter on the grid (owner, 2026-12-10), tech side only. */
  const [empFilter, setEmpFilter] = useState<"all" | "full_time" | "part_time">("all");

  // Turns over at midnight, so a grid left open overnight marks yesterday the moment it ends.
  const todayStr = useToday();

  useEffect(() => {
    const unsub = onSnapshot(collection(db, "users"), (snap) => {
      setAllUsers(snap.docs.map((d) => ({ uid: d.id, ...d.data() } as AppUser)));
    });
    return () => unsub();
  }, []);

  /** The cycle this label covers: 10th of `month` → 9th of the month after. */
  const period = useMemo(() => payPeriodForMonth(month, payrollConfig.payDayOfMonth), [month, payrollConfig.payDayOfMonth]);

  useEffect(() => {
    // Range-scoped: the cycle straddles two calendar months, and the month-scoped listeners
    // dropped everything from the 1st onwards.
    setReadFailed(false);
    const failed = (error: unknown) => { console.error("[attendance] read failed:", error); setReadFailed(true); };
    const unsubs = [
      watchOverridesInRange(period.start, period.end, setOverrides, failed),
      watchHolidayRecordsInRange(period.start, period.end, setHolidays),
      watchCheckedInDaysInRange(period.start, period.end, setCheckedIn, failed),
    ];
    return () => unsubs.forEach((u) => u());
  }, [period.start, period.end]);

  /**
   * Sales runs the same grid as tech, with one difference: a sales admin does not mark a plain Half Day by hand.
   * A sales member's day isn't split across jobs the way a tech member's is, so a hand-marked half day has
   * nothing to mean — offering it would only invite inconsistent marking.
   *
   * Half-day LEAVE is different (owner, 2026-10-12): it is the member's own request, for both teams, so both editors
   * offer "Half-day leave" (HL). And when a sales member's half-day request is approved past the allowance, the
   * approval itself writes a plain Half Day (H) — so the sales grid and its legend show H and HL like the tech one;
   * only the hand-marking option for H stays hidden.
   */
  const isSalesSide = user?.role === "sales_admin";
  const managedRole = isSalesSide ? "sales_member" : "tech_member";

  /**
   * ── The salary line (owner, 2026-11-09: "show salary count to the tech lead, based on the attendance of the tech
   * team members") ──
   * Under each tech member's totals: the days this period pays and the amount, Payroll's own figures from this very
   * attendance (`utils/teamAttendancePay`), live as a cell is marked — the paid amount once Payroll has paid. Shown on
   * the tech side (the team leader, and the tech / main admin who open the same page); the sales side's pay adds a
   * sales incentive this grid does not know, so a figure there would mislead. View only: no salary, no rate, no pay.
   */
  // A junior team leader switched to "Only attendance" sees no salary, and its records are not even read (2026-12-16).
  const showPay = !isSalesSide && leaderSeesPay(user);
  const [payLines, setPayLines] = useState<Map<string, PayrollLine>>(new Map());
  useEffect(() => {
    if (!showPay) return;
    setPayLines(new Map());
    // One equality listener on the period's payment records. Unreadable → the live figure (never a wrong "paid").
    return watchPayrollLines(month, setPayLines, (error) => console.error("[attendance] payroll lines:", error));
  }, [month, showPay]);
  const statusOptions = useMemo(
    () => (isSalesSide ? STATUS_ORDER.filter((s) => s !== "half") : STATUS_ORDER),
    [isSalesSide],
  );

  // Members whose attendance this admin / lead manages.
  const members = useMemo(() => {
    if (!user) return [];
    const teamAdminUid = user.role === "tech_team_leader" ? user.createdBy : user.uid;
    return allUsers
      .filter((u) => u.role === managedRole && u.createdBy === teamAdminUid && u.isActive !== false && !u.externalCreator)
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [allUsers, user, managedRole]);

  /** Leave approvals are scoped to exactly the members this person manages (never the search). */
  const visibleMemberIds = useMemo(() => new Set(members.map(m => m.uid)), [members]);

  // The grid narrows to whoever matches the search — by name or phone. Leave approvals above stay
  // scoped to the full team, since a search is about finding a row, not changing who's managed.
  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const byType = isSalesSide || empFilter === "all" ? members : members.filter((m) => employmentOf(m.employmentType) === empFilter);
    if (!q) return byType;
    const qDigits = q.replace(/\D/g, "");
    return byType.filter((m) => {
      if (m.name?.toLowerCase().includes(q)) return true;
      if (qDigits && m.phone) {
        const pd = normalizePhone(m.phone).replace(/\D/g, "");
        if (pd.includes(qDigits)) return true;
      }
      return false;
    });
  }, [members, search, empFilter, isSalesSide]);

  // The COMPLETE cycle, 10th → 9th, always.
  const days = useMemo(() => daysBetween(period.start, period.end), [period.start, period.end]);
  const monthHolidays = useMemo(
    () => [...holidays.values()].sort((a, b) => a.date.localeCompare(b.date)),
    [holidays],
  );

  const statusFor = (member: AppUser, date: string): AttendanceStatus | null =>
    resolveStatus({
      override: overrides.get(attendanceKey(member.uid, date)),
      checkedIn: checkedIn.has(attendanceKey(member.uid, date)),
      dateStr: date,
      hasFestivalHoliday: holidays.has(date),
      todayStr,
    });

  const payFor = (member: AppUser) =>
    memberPeriodPay({
      member,
      month,
      period,
      days: days.map((d) => ({ date: d, status: statusFor(member, d) })),
      todayStr,
      config: payrollConfig,
      line: payLines.get(member.uid) ?? null,
    });

  /** For the open editor: is the day a Sunday / holiday (W can be marked), and how many comp-off credits are left. */
  const editingCompOff = useMemo(() => {
    if (!editing) return { holiday: false, left: 0 };
    const holiday = isSunday(editing.date) || holidays.has(editing.date);
    const cycle = summarize(days.map((d) => ({ date: d, status: statusFor(editing.member, d) })), payrollConfig);
    return { holiday, left: cycle.compOffLeft };
  }, [editing, holidays, days, overrides, checkedIn, todayStr, payrollConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyStatus = async (member: AppUser, date: string, status: AttendanceStatus | "auto") => {
    if (!user) return;
    // Overriding a Penalty Absent forgives the late work behind it too, or the nightly check would write it again.
    const wasPenalty = overrides.get(attendanceKey(member.uid, date)) === "penalty_absent" || editing?.current === "penalty_absent";
    try {
      if (status === "auto") {
        await clearAttendanceOverride(member.uid, date);
        if (wasPenalty) await removeCountsOfDay(member.uid, date, { uid: user.uid, name: user.name });
        setEditing(null);
        return;
      }
      await setAttendanceOverride(member, date, status, { uid: user.uid, name: user.name });
      if (wasPenalty) await removeCountsOfDay(member.uid, date, { uid: user.uid, name: user.name });
      // In-app popup/notification to the member about the update. No admin name in the
      // message by design; `meta` carries the structured status/date for UpdatePopup's
      // rich attendance card so it never has to parse the message string.
      sendNotification({
        userId: member.uid,
        type: "attendance_update",
        title: "Attendance Updated",
        message: `Your attendance for ${format(new Date(date), "dd MMM yyyy")} has been updated.`,
        link: member.role === "sales_member" ? "/sales/profile" : "/tech/profile",
        meta: { status, date },
      }).catch(() => {});
      setEditing(null);
      // Show the confirmation popup first — the individual member's date, time-marked, and
      // attendance detail — before offering to share it on WhatsApp.
      setConfirmStep({ member, date, status, markedAt: new Date() });
    } catch {
      toast({ title: "Error", description: "Could not update attendance.", variant: "destructive" });
    }
  };

  /** Build the prefilled WhatsApp message and move from the confirmation popup into the WhatsApp step. */
  const proceedToWhatsApp = (member: AppUser, date: string, status: AttendanceStatus) => {
    const needsReason = status === "half" || status === "absent" || status === "leave" || status === "half_leave";
    setConfirmStep(null);
    setWaStep({
      member,
      date,
      status,
      message: [
        `Attendance Update — ${format(new Date(date), "dd MMM yyyy")}`,
        `Name: ${member.name}`,
        `Status: ${ATTENDANCE_META[status].label}`,
        ...(needsReason ? ["Reason: "] : []),
      ].join("\n"),
    });
  };

  const toggleEmployment = async (member: AppUser) => {
    if (isMyPersonalAccount(member.uid)) {
      toast({ title: "Your own account", description: OWN_ACCOUNT_MESSAGE });
      return;
    }
    const next = employmentOf(member.employmentType) === "full_time" ? "part_time" : "full_time";
    try {
      await setEmploymentType(member.uid, next);
      toast({ title: "Updated", description: `${member.name} → ${EMPLOYMENT_LABELS[next]}.` });
    } catch {
      toast({ title: "Error", description: "Could not update employment type.", variant: "destructive" });
    }
  };

  const handleAnnounceHoliday = async () => {
    if (!user || !holidayDate) return;
    setSavingHoliday(true);
    try {
      await announceHoliday(holidayDate, holidayLabel || "Holiday", { uid: user.uid });
      // Jump to the CYCLE holding the holiday. `holidayDate.slice(0, 7)` is its calendar month, and
      // `month` is a pay month: a holiday on the 5th opened a grid (10th → 9th) that did not contain it.
      setMonth(periodMonthFor(holidayDate, payrollConfig.payDayOfMonth));
      setHolidayLabel("");
      toast({ title: "Holiday announced", description: `${holidayLabel || "Holiday"} on ${format(new Date(holidayDate), "dd MMM yyyy")}.` });
    } catch {
      toast({ title: "Error", description: "Could not announce holiday.", variant: "destructive" });
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleDeleteHoliday = async (dateStr: string) => {
    try {
      await deleteHoliday(dateStr);
      toast({ title: "Holiday removed", description: format(new Date(dateStr), "dd MMM yyyy") });
    } catch {
      toast({ title: "Error", description: "Could not remove holiday.", variant: "destructive" });
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="font-display font-bold text-xl md:text-2xl text-foreground flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-primary" /> Team Attendance
          </h1>
          <p className="text-muted-foreground text-xs md:text-sm mt-1">
            Auto-marked from daily check-ins — Full Day on check-in, Absent otherwise. Click any cell to override.
            {isSalesSide && " Sales days are marked whole — a half day comes only from a half-day leave."}
            {showPay && " Under each name: this period's salary from this attendance, the same figure Payroll pays."}
            {!showPay && !isSalesSide && " Salary is not shown for your login."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setHolidayModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-border bg-card hover:bg-accent text-foreground">
            <PartyPopper className="w-4 h-4 text-amber-500" /> Announce Holiday
          </button>
          <div className="flex items-center gap-1 rounded-lg border border-border bg-card px-1">
            <button onClick={() => setMonth((m) => shiftMonth(m, -1))} className="p-1.5 hover:bg-accent rounded-md"><ChevronLeft className="w-4 h-4" /></button>
            <span className="flex flex-col px-1 min-w-[104px] text-center leading-tight">
              <span className="text-sm font-semibold text-foreground">{format(new Date(`${month}-01`), "MMM yyyy")}</span>
              {/* The span this grid actually covers. Without it a reader assumes 1–31 and
                  miscounts the team's attendance against the payslip. */}
              <span className="text-[10px] text-muted-foreground">
                {format(new Date(`${period.start}T00:00:00`), "dd MMM")} – {format(new Date(`${period.end}T00:00:00`), "dd MMM")}
              </span>
            </span>
            <button onClick={() => setMonth((m) => shiftMonth(m, 1))} disabled={month >= currentPayMonth(payrollConfig.payDayOfMonth)}
              className="p-1.5 hover:bg-accent rounded-md disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {readFailed && (
        <div role="alert" data-test="attendance-read-error" className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground">
          Attendance could not be fully loaded — the marks below may be incomplete. Check the connection and reload before changing anything.
        </div>
      )}

      {/* Leave awaiting a decision — approving writes `leave` onto the grid below and moves
          the member's salary, so it lives right next to the attendance it changes. */}
      <div className="mb-4">
        <LeaveApprovalsPanel visibleMemberIds={visibleMemberIds} />
      </div>

      {/* Every request of this team — who, which days, how many, why, decided how (owner, 2026-12-10). */}
      {members.length > 0 && (
        <div className="mb-4">
          <LeaveHistoryPanel members={members} period={period} />
        </div>
      )}

      {/* Legend + announced holidays. Every mark the grid can show — on the sales side too, where H is not offered
          for hand-marking but an approved half-day leave past the allowance writes one (see `statusOptions`). */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {[...STATUS_ORDER, "work_from_home" as const, "holiday_work" as const, "comp_off" as const, "penalty_absent" as const].map((s) => (
          <span key={s} className={cn("text-[11px] px-2 py-0.5 rounded-full border", ATTENDANCE_META[s].tone)}>
            {/* A Sunday keeps "—"; an announced holiday shows 🎉 (2026-11-09, `techAttendance.dayMark`). */}
            {s === "holiday" ? "— · Sunday" : `${ATTENDANCE_META[s].short} · ${ATTENDANCE_META[s].label}`}
          </span>
        ))}
        <span data-test="legend-holiday" className={cn("text-[11px] px-2 py-0.5 rounded-full border", HOLIDAY_TONE)}>
          {HOLIDAY_MARK} · Holiday
        </span>
        {monthHolidays.map((h) => (
          <span key={h.date} className="text-[11px] px-2 py-0.5 rounded-full border bg-amber-500/10 text-amber-600 border-amber-500/30 inline-flex items-center gap-1">
            <PartyPopper className="w-3 h-3" /> {h.label} · {format(new Date(h.date), "dd MMM")}
          </span>
        ))}
      </div>

      {/* Member search — narrows the grid to a single person on a big team. */}
      {members.length > 0 && !isSalesSide && (
        <div className="mb-3 inline-flex rounded-lg border border-border bg-card p-1" data-test="attendance-emp-filter">
          {(["all", "full_time", "part_time"] as const).map((e) => (
            <button key={e} onClick={() => setEmpFilter(e)} data-test={`attendance-emp-${e}`}
              className={cn("px-3 py-1.5 rounded-md text-xs font-medium min-h-[32px]", empFilter === e ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {e === "all" ? "All" : EMPLOYMENT_LABELS[e]} ({e === "all" ? members.length : members.filter((m) => employmentOf(m.employmentType) === e).length})
            </button>
          ))}
        </div>
      )}
      {members.length > 0 && (
        <div className="relative mb-4 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search member by name or phone…"
            className="h-9 w-full rounded-xl border border-border/70 bg-background pl-9 pr-8 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20"
          />
          {search && (
            <button onClick={() => setSearch("")} aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {members.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm flex flex-col items-center gap-2">
          <Users className="w-8 h-8 opacity-40" /> No team members yet.
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm flex flex-col items-center gap-2">
          <Search className="w-8 h-8 opacity-40" /> No members match “{search.trim()}”.
        </div>
      ) : (
        /* The grid itself is shared with Social Media → Attendance (components/attendance/AttendanceGrid). */
        <AttendanceGrid
          members={filteredMembers}
          days={days}
          todayStr={todayStr}
          isHoliday={(d) => holidays.has(d)}
          statusFor={statusFor}
          isOverride={(m, d) => overrides.has(attendanceKey(m.uid, d))}
          onCellClick={(member, date, current) => (isMyPersonalAccount(member.uid)
            ? toast({ title: "Your own attendance", description: OWN_ACCOUNT_MESSAGE })
            : setEditing({ member, date, current }))}
          onOpenMember={(m) => navigate(user?.role === "tech_team_leader" ? `/team-leader/team/${m.uid}`
            : `/${isSalesSide ? "sales" : "tech"}-admin/team/${m.uid}/profile`)}
          payrollConfig={payrollConfig}
          renderPay={showPay ? (m) => {
            const pay = payFor(m);
            const note = pay.paid
              ? "Paid"
              : pay.running && pay.daysToCome > 0
                ? `Est. · ${pay.daysToCome} day${pay.daysToCome === 1 ? "" : "s"} to go`
                : "Due";
            return (
              <div data-test="grid-pay" className="mt-1.5 pt-1.5 border-t border-border/60 whitespace-nowrap"
                title={pay.paid
                  ? "Paid in Payroll for this period — the amount paid."
                  : pay.running && pay.daysToCome > 0
                    ? `Salary for this period from this attendance. The ${pay.daysToCome} day(s) still to come are counted as worked, as in Payroll.`
                    : "Salary for this period from this attendance — the amount Payroll will pay."}>
                <div className="text-[11px] font-semibold text-foreground tabular-nums" data-test="grid-pay-amount">
                  {pay.noSalary ? <span className="font-normal text-muted-foreground">No salary set</span> : `₹${pay.amount.toLocaleString("en-IN")}`}
                </div>
                <div className="text-[9px] text-muted-foreground tabular-nums" data-test="grid-pay-days">
                  {formatDayCount(pay.payableDays)} / {pay.workingDays} days paid
                </div>
                <div className={cn("text-[9px] font-medium", pay.paid ? "text-emerald-600" : "text-muted-foreground")} data-test="grid-pay-note">
                  {note}
                </div>
              </div>
            );
          } : undefined}
          renderBadge={(m, layout) => {
            const emp = employmentOf(m.employmentType);
            return (
              <button onClick={() => toggleEmployment(m)}
                title={layout === "card" ? "Tap to switch Full-Time / Part-Time" : "Click to switch Full-Time / Part-Time"}
                className={cn("mt-1 text-[10px] px-2 py-0.5 rounded-full border transition-colors",
                  emp === "full_time"
                    ? cn("bg-emerald-500/10 text-emerald-600 border-emerald-500/30", layout === "table" && "hover:bg-emerald-500/20")
                    : cn("bg-violet-500/10 text-violet-600 border-violet-500/30", layout === "table" && "hover:bg-violet-500/20"))}>
                {EMPLOYMENT_LABELS[emp]} ⇄
              </button>
            );
          }}
        />
      )}

      {/* Cell override editor */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setEditing(null)}>
          <div className="w-full max-w-xs rounded-xl border border-border bg-card p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 font-semibold text-foreground">{editing.member.name}</div>
            <div className="mb-3 text-xs text-muted-foreground">{format(new Date(editing.date), "EEEE, dd MMM yyyy")}</div>
            {/* Comp-off (owner, 2026-10-10): a Sunday / holiday can be marked as worked — one credit this cycle;
                a working day can be made Comp Off while a credit is left. */}
            {editingCompOff.holiday ? (
              <button onClick={() => applyStatus(editing.member, editing.date, "holiday_work")} data-test="mark-holiday-work"
                className={cn("mb-2 w-full px-3 py-2 rounded-lg text-xs font-medium border text-left", ATTENDANCE_META.holiday_work.tone,
                  editing.current === "holiday_work" && "ring-2 ring-primary")}>
                {ATTENDANCE_META.holiday_work.label} <span className="font-normal opacity-80">— earns 1 comp off this cycle</span>
              </button>
            ) : (
              <>
                <button onClick={() => applyStatus(editing.member, editing.date, "comp_off")} data-test="mark-comp-off"
                  disabled={editingCompOff.left <= 0 && editing.current !== "comp_off"}
                  title={editingCompOff.left <= 0 && editing.current !== "comp_off" ? "No comp off left — mark a holiday they worked first" : undefined}
                  className={cn("mb-2 w-full px-3 py-2 rounded-lg text-xs font-medium border text-left disabled:opacity-40", ATTENDANCE_META.comp_off.tone,
                    editing.current === "comp_off" && "ring-2 ring-primary")}>
                  {ATTENDANCE_META.comp_off.label} <span className="font-normal opacity-80">— paid · {editingCompOff.left} left this cycle</span>
                </button>
                {/* Work from home (owner, 2026-11-30): a working day worked from home — paid like Present, never leave.
                    Offered on working days only, on the tech and the sales side alike. */}
                <button onClick={() => applyStatus(editing.member, editing.date, "work_from_home")} data-test="mark-work-from-home"
                  className={cn("mb-2 w-full px-3 py-2 rounded-lg text-xs font-medium border text-left", ATTENDANCE_META.work_from_home.tone,
                    editing.current === "work_from_home" && "ring-2 ring-primary")}>
                  {ATTENDANCE_META.work_from_home.label} <span className="font-normal opacity-80">— paid like Present</span>
                </button>
              </>
            )}
            <div className="grid grid-cols-2 gap-2">
              {statusOptions.map((s) => (
                <button key={s} onClick={() => applyStatus(editing.member, editing.date, s)}
                  className={cn("px-3 py-2 rounded-lg text-xs font-medium border text-left", ATTENDANCE_META[s].tone,
                    editing.current === s && "ring-2 ring-primary")}>
                  {ATTENDANCE_META[s].label}
                </button>
              ))}
              <button onClick={() => applyStatus(editing.member, editing.date, "auto")}
                className="px-3 py-2 rounded-lg text-xs font-medium border border-border bg-card hover:bg-accent text-foreground text-left">
                Auto (from check-in)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Attendance recorded — individual member/date/time/status confirmation */}
      <AnimatePresence>
        {confirmStep && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setConfirmStep(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ type: "spring", stiffness: 340, damping: 28 }}
              className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className={cn("px-5 pt-6 pb-5 text-center bg-gradient-to-b", ATTENDANCE_META[confirmStep.status].tone.includes("emerald") ? "from-emerald-500/15 to-transparent" : ATTENDANCE_META[confirmStep.status].tone.includes("amber") ? "from-amber-500/15 to-transparent" : ATTENDANCE_META[confirmStep.status].tone.includes("rose") ? "from-rose-500/15 to-transparent" : ATTENDANCE_META[confirmStep.status].tone.includes("sky") ? "from-sky-500/15 to-transparent" : ATTENDANCE_META[confirmStep.status].tone.includes("indigo") ? "from-indigo-500/15 to-transparent" : "from-slate-400/15 to-transparent")}>
                <motion.div
                  initial={{ scale: 0, rotate: -20 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 18, delay: 0.1 }}
                  className={cn("mx-auto w-14 h-14 rounded-full flex items-center justify-center mb-3 border", ATTENDANCE_META[confirmStep.status].tone)}
                >
                  <CheckCircle2 className="w-7 h-7" />
                </motion.div>
                <h3 className="font-display font-semibold text-foreground text-base">Attendance Recorded</h3>
                <p className="text-xs text-muted-foreground mt-0.5">The update has been saved successfully.</p>
              </div>

              <div className="p-5 space-y-2.5">
                <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5">
                  <User className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-muted-foreground">Member</div>
                    <div className="text-sm font-medium text-foreground truncate">{confirmStep.member.name}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5">
                  <CalendarClock className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] text-muted-foreground">Date</div>
                    <div className="text-sm font-medium text-foreground">{format(new Date(confirmStep.date), "EEEE, dd MMMM yyyy")}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5">
                    <Clock3 className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[10px] text-muted-foreground">Time marked</div>
                      <div className="text-sm font-medium text-foreground">{format(confirmStep.markedAt, "hh:mm a")}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5">
                    <UserCheck className="w-4 h-4 text-muted-foreground shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[10px] text-muted-foreground">Marked by</div>
                      <div className="text-sm font-medium text-foreground truncate">{user?.name || "You"}</div>
                    </div>
                  </div>
                </div>
                <div className={cn("flex items-center justify-between rounded-lg border px-3 py-2.5", ATTENDANCE_META[confirmStep.status].tone)}>
                  <span className="text-xs font-medium">Status</span>
                  <span className="text-sm font-bold">{ATTENDANCE_META[confirmStep.status].label}</span>
                </div>

                <div className="flex gap-2 pt-1">
                  <button onClick={() => setConfirmStep(null)}
                    className="flex-1 py-2.5 rounded-lg text-sm font-medium border border-border bg-background hover:bg-accent text-foreground transition-colors">
                    Done
                  </button>
                  <button
                    onClick={() => proceedToWhatsApp(confirmStep.member, confirmStep.date, confirmStep.status)}
                    className="flex-[2] py-2.5 rounded-lg text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 inline-flex items-center justify-center gap-1.5 transition-colors">
                    <MessageCircle className="w-4 h-4" /> Send WhatsApp Update
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* WhatsApp update step — after a manual status was applied */}
      {waStep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setWaStep(null)}>
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-1">
              <MessageCircle className="w-4 h-4 text-emerald-500" />
              <span className="font-semibold text-foreground">Send WhatsApp update</span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              {waStep.member.name} · {format(new Date(waStep.date), "dd MMM yyyy")} · marked <b>{ATTENDANCE_META[waStep.status].label}</b>. Edit the message (add the reason) and send.
            </p>
            <textarea
              value={waStep.message}
              onChange={(e) => setWaStep({ ...waStep, message: e.target.value })}
              rows={5}
              className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-background text-foreground font-mono leading-relaxed resize-y mb-3"
            />
            {!waStep.member.phone && (
              <p className="text-[11px] rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 px-3 py-2 mb-3">
                This member has no phone number saved — add it in My Team to enable WhatsApp.
              </p>
            )}
            <div className="flex gap-2">
              <button onClick={() => setWaStep(null)}
                className="flex-1 py-2 rounded-lg text-sm font-medium border border-border bg-background hover:bg-accent text-foreground">
                Done
              </button>
              <button
                disabled={!waStep.member.phone}
                onClick={() => { window.open(getWhatsAppUrl(waStep.member.phone, waStep.message), "_blank"); setWaStep(null); }}
                className="flex-[2] py-2 rounded-lg text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 inline-flex items-center justify-center gap-1.5">
                <MessageCircle className="w-4 h-4" /> Send on WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Announce Holiday modal */}
      {holidayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setHolidayModal(false)}>
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-semibold text-foreground flex items-center gap-2">
                <PartyPopper className="w-4 h-4 text-amber-500" /> Announce Holiday
              </h3>
              <button onClick={() => setHolidayModal(false)} className="p-1 rounded-md hover:bg-accent"><X className="w-4 h-4" /></button>
            </div>

            <label className="block text-xs font-medium text-muted-foreground mb-1">Date</label>
            <input type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)}
              className="w-full mb-3 border border-border rounded-lg px-3 py-2 text-sm bg-background text-foreground" />

            <label className="block text-xs font-medium text-muted-foreground mb-1">Holiday name</label>
            <input value={holidayLabel} onChange={(e) => setHolidayLabel(e.target.value)} placeholder="e.g. Diwali"
              className="w-full mb-4 border border-border rounded-lg px-3 py-2 text-sm bg-background text-foreground" />

            <button onClick={handleAnnounceHoliday} disabled={savingHoliday || !holidayDate}
              className="w-full py-2.5 rounded-lg text-sm font-semibold text-white bg-primary hover:opacity-90 disabled:opacity-40">
              {savingHoliday ? "Announcing…" : "Announce Holiday"}
            </button>

            {monthHolidays.length > 0 && (
              <div className="mt-4 pt-3 border-t border-border">
                <div className="text-xs font-medium text-muted-foreground mb-2">Announced this cycle</div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {monthHolidays.map((h) => (
                    <div key={h.date} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-1.5">
                      <span className="text-xs text-foreground truncate">{h.label} · {format(new Date(h.date), "EEE dd MMM")}</span>
                      <button onClick={() => handleDeleteHoliday(h.date)} title="Remove holiday"
                        className="p-1 rounded-md text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
