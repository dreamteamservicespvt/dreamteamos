import { useEffect, useMemo, useState } from "react";
import { format, subMonths } from "date-fns";
import { ChevronDown, Download, History } from "lucide-react";
import { isHalfDayLeave, isWorkFromHome, leaveDurationLabel, requestWorkingDates, watchLeaveRequestsInRange } from "@/services/leave";
import { formatDayCount } from "@/utils/payrollEngine";
import { downloadText, toCsv } from "@/utils/salaryPayout";
import type { AppUser } from "@/types";
import type { LeaveRequest } from "@/types/payroll";
import { cn } from "@/lib/utils";

/**
 * Leave history (owner, 2026-12-10: "after leave is applied and approved, the tech lead and the tech admin
 * must be able to see who applied, which day, how many days, the reason"). Every request of the people this
 * person manages — pending, approved, rejected, withdrawn, work-from-home included — for this pay period or
 * the last 3 / 12 months (one range listener on `leave_requests.fromDate`), newest first, filtered by member and
 * status, with the days counted the way approval counts them (`requestWorkingDates`; a half day is ½) and a
 * CSV download. Read only: decisions stay in the approvals panel above.
 */
type Range = "period" | "3m" | "12m";
const STATUS_LABEL: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", cancelled: "Withdrawn" };
const STATUS_TONE: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-600", approved: "bg-emerald-500/10 text-emerald-600",
  rejected: "bg-red-500/10 text-red-600", cancelled: "bg-muted text-muted-foreground",
};

const daysOf = (r: LeaveRequest): number =>
  isHalfDayLeave(r) ? 0.5 : requestWorkingDates(r).length;

const shortDate = (d: string) => format(new Date(`${d}T00:00:00`), "dd MMM yyyy");

const appliedOn = (r: LeaveRequest): string => {
  const t = r.createdAt as { toDate?: () => Date } | undefined;
  try { return t?.toDate ? format(t.toDate(), "dd MMM yyyy") : ""; } catch { return ""; }
};

export default function LeaveHistoryPanel({ members, period }: { members: AppUser[]; period: { start: string; end: string } }) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<Range>("period");
  const [memberId, setMemberId] = useState("");
  const [status, setStatus] = useState("");
  const [requests, setRequests] = useState<LeaveRequest[]>([]);

  const bounds = useMemo(() => {
    if (range === "period") return period;
    const today = format(new Date(), "yyyy-MM-dd");
    return { start: format(subMonths(new Date(), range === "3m" ? 3 : 12), "yyyy-MM-dd"), end: today > period.end ? today : period.end };
  }, [range, period]);

  // Listen only while open — a closed panel costs no reads.
  useEffect(() => {
    if (!open) return;
    return watchLeaveRequestsInRange(bounds.start, bounds.end, setRequests);
  }, [open, bounds.start, bounds.end]);

  const ids = useMemo(() => new Set(members.map(m => m.uid)), [members]);
  const shown = useMemo(() => requests
    .filter(r => ids.has(r.memberId))
    .filter(r => !memberId || r.memberId === memberId)
    .filter(r => !status || r.status === status)
    .sort((a, b) => b.fromDate.localeCompare(a.fromDate)), [requests, ids, memberId, status]);

  const approvedDays = shown.filter(r => r.status === "approved" && !isWorkFromHome(r)).reduce((s, r) => s + daysOf(r), 0);

  const download = () => {
    const rows = shown.map(r => [
      r.memberName, appliedOn(r), r.fromDate, r.toDate, leaveDurationLabel(r), daysOf(r), r.reason ?? "",
      STATUS_LABEL[r.status] ?? r.status, r.reviewedByName ?? "", r.reviewNote ?? "",
    ]);
    downloadText(`leave-history-${bounds.start}-to-${bounds.end}.csv`,
      toCsv([["Member", "Applied on", "From", "To", "Type", "Days", "Reason", "Status", "Decided by", "Note"], ...rows]));
  };

  return (
    <div className="rounded-xl border border-border bg-card" data-test="leave-history">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left">
        <span className="flex items-center gap-2 font-semibold text-foreground"><History className="w-4 h-4 text-primary" /> Leave history</span>
        <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-4 pb-4">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <select value={range} onChange={e => setRange(e.target.value as Range)} className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm" data-test="leave-range">
              <option value="period">This pay period</option>
              <option value="3m">Last 3 months</option>
              <option value="12m">Last 12 months</option>
            </select>
            <select value={memberId} onChange={e => setMemberId(e.target.value)} className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm" data-test="leave-member">
              <option value="">Everyone</option>
              {members.map(m => <option key={m.uid} value={m.uid}>{m.name}</option>)}
            </select>
            <select value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm">
              <option value="">All statuses</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <span className="text-xs text-muted-foreground" data-test="leave-summary">
              {shown.length} requests · {formatDayCount(approvedDays)} leave days approved
            </span>
            <button type="button" onClick={download} disabled={shown.length === 0}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border border-border hover:bg-accent disabled:opacity-50">
              <Download className="w-4 h-4" /> Download
            </button>
          </div>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground py-3">No leave requests in this range.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b border-border">
                    <th className="py-2 pr-3">Member</th><th className="pr-3">Applied</th><th className="pr-3">Dates</th>
                    <th className="pr-3">Type</th><th className="pr-3 text-right">Days</th><th className="pr-3">Reason</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(r => (
                    <tr key={r.id} className="border-b border-border/50 align-top" data-test="leave-row">
                      <td className="py-2 pr-3 font-medium text-foreground whitespace-nowrap">{r.memberName}</td>
                      <td className="pr-3 whitespace-nowrap text-xs text-muted-foreground">{appliedOn(r)}</td>
                      <td className="pr-3 whitespace-nowrap">{r.fromDate === r.toDate ? shortDate(r.fromDate) : `${shortDate(r.fromDate)} – ${shortDate(r.toDate)}`}</td>
                      <td className="pr-3 whitespace-nowrap text-xs">{leaveDurationLabel(r)}</td>
                      <td className="pr-3 text-right tabular-nums">{formatDayCount(daysOf(r))}</td>
                      <td className="pr-3 min-w-[160px] text-xs">{r.reason}</td>
                      <td className="whitespace-nowrap">
                        <span className={cn("text-[11px] px-2 py-0.5 rounded-full", STATUS_TONE[r.status] ?? "bg-muted")}>{STATUS_LABEL[r.status] ?? r.status}</span>
                        {r.reviewedByName && <div className="text-[10px] text-muted-foreground mt-0.5">by {r.reviewedByName}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
