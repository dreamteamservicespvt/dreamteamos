import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarCheck, CalendarDays, CalendarOff, Film, IndianRupee, Loader2, Table2 } from "lucide-react";
import PeriodFilterBar from "@/components/dashboard/PeriodFilterBar";
import { SectionCard } from "@/components/hr/ui";
import { ALL_PARTS, type StatParts, useMemberRecords, statKindOf } from "@/hooks/useMemberRecords";
import { usePayrollConfig } from "@/hooks/usePayrollConfig";
import { useToday } from "@/hooks/useToday";
import { formatCurrency } from "@/utils/formatters";
import { strikeLevels } from "@/utils/lateWork";
import {
  attendanceSpan, attendanceStats, countsAsAsked, inWindow, leaveStats, monthRows, salesStats, workEntries, workStats,
  type AttendanceStats, type CountRow, type LeaveStats, type MonthRow, type SalesStats, type WorkStats,
} from "@/utils/memberStats";
import { dayLabelOf, dayOfStamp, joinedOf, tenureText } from "@/utils/memberTenure";
import { isHalfDayLeave, isWorkFromHome, leaveDaysShown } from "@/services/leave";
import { daysBetween } from "@/services/techAttendance";
import { formatDayCount } from "@/utils/payrollEngine";
import { defaultPeriodFilter, periodBounds, type PeriodFilter } from "@/utils/periodFilter";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";
import type { LeaveRequest } from "@/types/payroll";

type Tone = "plain" | "good" | "warn" | "bad" | "main";
const TONE: Record<Tone, string> = {
  plain: "text-foreground", good: "text-success", warn: "text-warning", bad: "text-destructive", main: "text-primary",
};

function Figure({ label, value, note, tone = "plain", id }: {
  label: string; value: ReactNode; note?: string; tone?: Tone; id?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/40 p-3" data-test={id && `stat-${id}`}>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={`mt-0.5 break-words font-display text-lg font-bold leading-tight tabular-nums ${TONE[tone]}`}>{value}</p>
      {note && <p className="mt-0.5 text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}

const Figures = ({ children }: { children: ReactNode }) =>
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{children}</div>;

function Kinds({ title, rows, money }: { title: string; rows: CountRow[]; money: boolean }) {
  if (!rows.length) return null;
  const most = rows[0].count;
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-foreground">{r.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                <span className="font-semibold text-foreground">{r.count}</span>{money && r.amount > 0 ? ` · ${formatCurrency(r.amount)}` : ""}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${(r.count / most) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");

function WorkFigures({ s, presentDays, money }: { s: WorkStats; presentDays: number; money: boolean }) {
  return (
    <>
      <Figures>
        <Figure id="given" label="Ads given" value={s.given} note={s.running ? `${s.running} social media month${s.running === 1 ? "" : "s"} running` : undefined} />
        <Figure id="done" label="Completed" value={s.done} tone="good" note={s.given ? `${percent(s.done, s.given)} of the ads given` : undefined} />
        <Figure id="verified" label="Verified" value={s.verified} note={s.toVerify ? `${s.toVerify} waiting for approval` : undefined} />
        <Figure id="pending" label="Not finished" value={s.pending} tone={s.pending ? "warn" : "plain"} />
        <Figure id="per-day" label="Ads per working day" value={presentDays ? (s.done / presentDays).toFixed(1) : "—"} note="Completed ads by days present" />
        {money && <Figure id="value" label="Value of the work" value={formatCurrency(s.value)} tone="main" />}
      </Figures>
      <Kinds title="Kinds of work" rows={s.kinds} money={money} />
    </>
  );
}

function SalesFigures({ s }: { s: SalesStats }) {
  return (
    <>
      <Figures>
        <Figure id="revenue" label="Revenue" value={formatCurrency(s.revenue)} tone="main" note="Approved sales" />
        <Figure id="sales" label="Sales" value={s.sales} tone="good" note={s.sales ? `${formatCurrency(s.revenue / s.sales)} on average` : undefined} />
        <Figure id="awaiting" label="Awaiting approval" value={formatCurrency(s.awaiting)} note={`${s.awaitingCount} sale${s.awaitingCount === 1 ? "" : "s"}`} />
        <Figure id="collected" label="Money collected" value={formatCurrency(s.collected)} />
        <Figure id="to-collect" label="Still to collect" value={formatCurrency(s.toCollect)} tone={s.toCollect ? "warn" : "plain"} />
        <Figure id="numbers" label="Numbers given" value={s.numbers} />
        <Figure id="called" label="Called" value={s.called} note={s.numbers ? `${percent(s.called, s.numbers)} of the numbers` : undefined} />
        <Figure id="won" label="Became clients" value={s.won} note={s.called ? `${percent(s.won, s.called)} of those called` : undefined} />
      </Figures>
      <Kinds title="What was sold" rows={s.services} money />
    </>
  );
}

function AttendanceFigures({ s }: { s: AttendanceStats }) {
  return (
    <Figures>
      <Figure id="rate" label="Attendance" value={s.rate === null ? "—" : `${s.rate}%`} tone={s.rate === null ? "plain" : s.rate >= 90 ? "good" : s.rate >= 75 ? "warn" : "bad"}
        note={`${formatDayCount(s.present)} of ${s.workingDays} working days`} />
      <Figure id="absent" label="Absent" value={s.absent} tone={s.absent ? "bad" : "plain"} note={s.penaltyAbsent ? `${s.penaltyAbsent} for late work` : undefined} />
      <Figure id="leave" label="Leave taken" value={formatDayCount(s.leave)} />
      <Figure id="half" label="Half days" value={s.half} />
      <Figure id="wfh" label="Work from home" value={s.workFromHome} />
      <Figure id="holiday-work" label="Holidays worked" value={s.holidayWork} note={s.compOff ? `${s.compOff} comp-off taken` : undefined} />
      <Figure id="hours" label="Hours a day" value={s.hoursPerDay === null ? "—" : s.hoursPerDay.toFixed(1)} note="Check-in to check-out" />
    </Figures>
  );
}

const dayWord = (n: number) => `${formatDayCount(n)} day${n > 1 || n === 0 ? "s" : ""}`;
const REQUESTS_SHOWN = 5;
const STATUS: Record<string, { label: string; tone: string }> = {
  approved: { label: "Approved", tone: "bg-success/15 text-success" },
  pending: { label: "Waiting", tone: "bg-warning/15 text-warning" },
  rejected: { label: "Not approved", tone: "bg-destructive/15 text-destructive" },
};

/** What they asked for: the figures, then every request in the period with its dates and reason. */
function Leaves({ s, requests }: { s: LeaveStats; requests: LeaveRequest[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? requests : requests.slice(0, REQUESTS_SHOWN);
  return (
    <SectionCard title="Leaves applied" icon={<CalendarOff size={15} className="text-primary" />}>
      <Figures>
        <Figure id="leave-requests" label="Times applied" value={s.requests} note={s.requests ? `${dayWord(s.days)} in all` : undefined} />
        <Figure id="leave-approved" label="Approved" value={dayWord(s.approved)} tone="good" note={s.unpaid ? `${dayWord(s.unpaid)} past the paid leaves` : undefined} />
        <Figure id="leave-refused" label="Not approved" value={dayWord(s.refused)} note={s.waiting ? `${dayWord(s.waiting)} waiting` : undefined} />
        <Figure id="leave-wfh" label="Work from home asked" value={dayWord(s.workFromHome)} />
      </Figures>
      {shown.length > 0 && (
        <ul className="mt-4 divide-y divide-border/60" data-test="leave-list">
          {shown.map((r) => {
            const status = STATUS[r.status] ?? { label: r.status, tone: "bg-muted text-muted-foreground" };
            return (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {dayLabelOf(r.fromDate)}{r.toDate && r.toDate !== r.fromDate ? ` – ${dayLabelOf(r.toDate)}` : ""}
                  </p>
                  <p className="break-words text-xs text-muted-foreground">
                    {isWorkFromHome(r) ? "Work from home" : isHalfDayLeave(r) ? "Half day" : "Leave"} · {dayWord(leaveDaysShown(r))}{r.reason ? ` · ${r.reason}` : ""}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.tone}`}>{status.label}</span>
              </li>
            );
          })}
        </ul>
      )}
      {requests.length > REQUESTS_SHOWN && (
        <button onClick={() => setAll((v) => !v)} className="mt-2 h-9 w-full rounded-lg border border-border text-xs font-medium text-foreground hover:bg-accent">
          {all ? "Show fewer" : `Show all ${requests.length} requests`}
        </button>
      )}
    </SectionCard>
  );
}

const MONTHS_SHOWN = 6;
const monthName = (r: MonthRow) => `${dayLabelOf(r.from).slice(0, -5)} – ${dayLabelOf(r.to)}`;

/** One line per month; a stack of small cards on a phone, where a seven-column table cannot be read. */
function Months({ rows, tech, money, today }: { rows: MonthRow[]; tech: boolean; money: boolean; today: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, MONTHS_SHOWN);
  const columns: { label: string; of: (r: MonthRow) => ReactNode }[] = [
    ...(tech ? [
      { label: "Ads given", of: (r: MonthRow) => r.work?.given ?? 0 },
      { label: "Completed", of: (r: MonthRow) => r.work?.done ?? 0 },
      ...(money ? [{ label: "Value", of: (r: MonthRow) => formatCurrency(r.work?.value ?? 0) }] : []),
    ] : [
      { label: "Numbers", of: (r: MonthRow) => r.sales?.numbers ?? 0 },
      { label: "Sales", of: (r: MonthRow) => r.sales?.sales ?? 0 },
      { label: "Revenue", of: (r: MonthRow) => formatCurrency(r.sales?.revenue ?? 0) },
    ]),
    { label: "Present", of: (r) => (r.attendance ? formatDayCount(r.attendance.present) : "—") },
    { label: "Absent", of: (r) => (r.attendance ? r.attendance.absent : "—") },
    { label: "Leave taken", of: (r) => (r.attendance ? formatDayCount(r.attendance.leave) : "—") },
    { label: "Leaves applied", of: (r) => formatDayCount(r.leave.days) },
  ];
  const running = (r: MonthRow) => r.from <= today && r.to >= today;
  return (
    <SectionCard title="Month by month" icon={<Table2 size={15} className="text-primary" />}>
      <div className="hidden md:block" data-test="months-table">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th className="py-2 text-left font-medium">Month (10th to 9th)</th>
              {columns.map((c) => <th key={c.label} className="px-2 py-2 text-right font-medium">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.month} className="border-b border-border/50 last:border-0">
                <td className="py-2.5 text-foreground">{monthName(r)}{running(r) && <span className="ml-2 text-[11px] text-primary">Running</span>}</td>
                {columns.map((c) => <td key={c.label} className="px-2 py-2.5 text-right tabular-nums text-foreground">{c.of(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-border/60 md:hidden" data-test="months-cards">
        {shown.map((r) => (
          <li key={r.month} className="py-3 first:pt-0 last:pb-0">
            <p className="text-xs font-semibold text-foreground">{monthName(r)}{running(r) && <span className="ml-2 font-normal text-primary">Running</span>}</p>
            <div className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2">
              {columns.map((c) => (
                <div key={c.label} className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">{c.label}</p>
                  <p className="break-words text-sm font-semibold tabular-nums text-foreground">{c.of(r)}</p>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {rows.length > MONTHS_SHOWN && (
        <button onClick={() => setAll((v) => !v)} className="mt-3 h-9 w-full rounded-lg border border-border text-xs font-medium text-foreground hover:bg-accent">
          {all ? "Show fewer" : `Show all ${rows.length} months`}
        </button>
      )}
    </SectionCard>
  );
}

/**
 * Everything one member did since they joined (owner, 2026-12-29). One component for every admin and the team leader,
 * so nobody sees another figure for the same person; `showMoney` is off for a team leader (no ₹ on their screens).
 */
export default function MemberStatistics({ member, profile, showMoney, parts = ALL_PARTS }: {
  member: AppUser;
  profile?: EmployeeProfile | null;
  showMoney: boolean;
  /** What this viewer may see; the rest is neither read nor shown. */
  parts?: StatParts;
}) {
  const today = useToday();
  const config = usePayrollConfig();
  const kind = statKindOf(member.role);
  const { records, loading, failed } = useMemberRecords(member, today, parts);
  const [filter, setFilter] = useState<PeriodFilter>(() => ({ ...defaultPeriodFilter("cycle"), mode: "career" }));

  const joined = joinedOf(member, profile);
  const made = dayOfStamp(member.createdAt);
  const notBefore = [joined?.day, made].filter(Boolean).sort()[0] as string | undefined;
  const active = member.isActive !== false;

  const entries = useMemo(() => workEntries(member.uid, records.assignments, records.orders), [member.uid, records.assignments, records.orders]);
  const attendance = useMemo(() => ({
    marks: records.marks, checkins: records.checkins, holidays: records.holidays, today, active, notBefore,
  }), [records.marks, records.checkins, records.holidays, today, active, notBefore]);

  const shown = useMemo(() => {
    const w = periodBounds(filter);
    const levels = strikeLevels(records.late);
    const late = records.late.filter((s) => !s.removed && inWindow(s.date, w));
    return {
      work: workStats(entries, w),
      sales: salesStats(records.leads, w),
      attendance: attendanceStats(attendance, w, config),
      leave: leaveStats(records.leaves, w),
      requests: records.leaves.filter((r) => countsAsAsked(r) && (!w || (r.fromDate <= w.to && (r.toDate || r.fromDate) >= w.from))),
      late: late.length,
      lateTrial: late.filter((s) => levels.get(s.id)?.kind === "trial").length,
    };
  }, [filter, entries, records.leads, records.late, records.leaves, attendance, config]);
  const overall = useMemo(() => ({ attendance: attendanceStats(attendance, null, config), leave: leaveStats(records.leaves, null) }),
    [attendance, records.leaves, config]);

  const months = useMemo(() => monthRows({
    entries: parts.work && kind === "tech" ? entries : null, leads: parts.work && kind === "sales" ? records.leads : null,
    attendance: parts.attendance ? attendance : null, leaves: records.leaves, today, config,
  }), [kind, entries, records.leads, records.leaves, attendance, today, config, parts.work, parts.attendance]);
  const span = useMemo(() => attendanceSpan(attendance), [attendance]);

  const joinedCard = (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-border bg-card p-4" data-test="stats-joined">
      <CalendarDays size={22} className="shrink-0 text-primary" />
      {joined ? (
        <>
          <div>
            <p className="text-[11px] text-muted-foreground">{joined.source === "account" ? "Login made on" : joined.day > today ? "Joins on" : "Joined on"}</p>
            <p className="font-display text-lg font-bold text-foreground">{dayLabelOf(joined.day)}</p>
          </div>
          {tenureText(joined.day, today) && active && (
            <div>
              <p className="text-[11px] text-muted-foreground">With us for</p>
              <p className="font-display text-lg font-bold text-foreground">{joined.day === today ? "Since today" : tenureText(joined.day, today)}</p>
            </div>
          )}
          {joined.day < today && active && (
            <div data-test="total-days">
              <p className="text-[11px] text-muted-foreground">Total days</p>
              <p className="font-display text-lg font-bold tabular-nums text-foreground">{daysBetween(joined.day, today).length - 1}</p>
            </div>
          )}
          {kind !== "none" && parts.attendance && !loading && !failed && (
            <>
              <div data-test="overall-present">
                <p className="text-[11px] text-muted-foreground">Days worked</p>
                <p className="font-display text-lg font-bold tabular-nums text-success">{overall.attendance ? formatDayCount(overall.attendance.present) : "—"}</p>
              </div>
              <div data-test="overall-leave">
                <p className="text-[11px] text-muted-foreground">Leaves applied</p>
                <p className="font-display text-lg font-bold tabular-nums text-foreground">{dayWord(overall.leave.days)}</p>
              </div>
              <div data-test="overall-absent">
                <p className="text-[11px] text-muted-foreground">Absent</p>
                <p className="font-display text-lg font-bold tabular-nums text-foreground">{overall.attendance ? overall.attendance.absent : "—"}</p>
              </div>
            </>
          )}
          {joined.source === "account" && (
            <p className="w-full text-xs text-muted-foreground">No joining date is saved for this person, so this is the day their login was made.</p>
          )}
        </>
      ) : <p className="text-sm text-muted-foreground">Joining date not set</p>}
    </div>
  );

  if (kind === "none") {
    return (
      <div className="space-y-4" data-test="member-statistics">
        {joinedCard}
        <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          This is an admin login. Work, sales and attendance are kept for team members only.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-test="member-statistics">
      {joinedCard}
      {failed ? (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-foreground" role="alert" data-test="stats-failed">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-destructive" />
          <p>The statistics could not be read, so no figures are shown. Check the connection and open the page again.</p>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center py-16" role="status" aria-label="Loading statistics">
          <Loader2 size={26} className="animate-spin text-primary" />
        </div>
      ) : (
        <>
          <PeriodFilterBar value={filter} onChange={setFilter} />
          {!parts.work ? null : kind === "tech" ? (
            <SectionCard title="Work" icon={<Film size={15} className="text-primary" />}>
              <WorkFigures s={shown.work} presentDays={shown.attendance?.present ?? 0} money={showMoney} />
            </SectionCard>
          ) : (
            <SectionCard title="Sales" icon={<IndianRupee size={15} className="text-primary" />}>
              <SalesFigures s={shown.sales} />
            </SectionCard>
          )}
          {parts.attendance && <SectionCard title="Attendance" icon={<CalendarCheck size={15} className="text-primary" />}>
            {shown.attendance && span ? (
              <>
                <AttendanceFigures s={shown.attendance} />
                {kind === "tech" && (
                  <p className="mt-3 text-xs text-foreground" data-test="stat-late">
                    Late work counts: <span className="font-semibold">{shown.late}</span>
                    {shown.lateTrial > 0 && <span className="text-muted-foreground"> ({shown.lateTrial} in the trial)</span>}
                  </p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  Counted from the first attendance record, {dayLabelOf(span.from)}{active ? "" : `, to the last one, ${dayLabelOf(span.to)}`}.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                No attendance record.{member.role === "tech_team_leader" && !member.personalUid ? " This Team Lead login is not linked to a personal account." : ""}
              </p>
            )}
          </SectionCard>}
          {parts.attendance && <Leaves s={shown.leave} requests={shown.requests} />}
          {parts.work && parts.attendance && months.length > 0 && <Months rows={months} tech={kind === "tech"} money={showMoney} today={today} />}
        </>
      )}
    </div>
  );
}
