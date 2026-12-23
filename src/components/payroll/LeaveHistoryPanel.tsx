import { useEffect, useMemo, useState } from "react";
import { format, subMonths } from "date-fns";
import { ChevronDown, Download, History, Loader2, Undo2 } from "lucide-react";
import { isImpossibleLeave, isWorkFromHome, leaveDaysShown, leaveDurationLabel, printDay, undoLeaveDecision, watchLeaveRequestsInRange } from "@/services/leave";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { isMyPersonalAccount } from "@/services/ownAccount";
import { useConfirm } from "@/hooks/useConfirm";
import { formatDayCount } from "@/utils/payrollEngine";
import { downloadText, toCsv } from "@/utils/salaryPayout";
import type { AppUser } from "@/types";
import type { LeaveRequest } from "@/types/payroll";
import { cn } from "@/lib/utils";

/**
 * Leave history (owner, 2026-12-10: "after leave is applied and approved, the tech lead and the tech admin
 * must be able to see who applied, which day, how many days, the reason"). Every request of the people this
 * person manages — pending, approved, rejected, withdrawn, work-from-home included — for this pay period or
 * the last 3 / 12 months (one range listener, every request that touches the range), newest first, filtered by member and
 * status, with the days counted the way approval counts them (`leaveDaysShown`; a half day is ½) and a
 * CSV download. Decisions are made in the approvals panel above; an approved one can be taken back here.
 *
 * ── Undo on an approved request (2026-12-23) ──
 * The approvals panel offers Undo only for the decision just made. A request approved with a wrong year put Absent on
 * months of a member's checked-in days, and by the next day nothing in the app could take it back. Undo here removes the
 * marks that approval wrote (each day returns to its check-in, or to another approved request's mark) and the request waits for a
 * decision again. Dates that cannot be a real leave are shown in red.
 */
type Range = "period" | "3m" | "12m";
const STATUS_LABEL: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", cancelled: "Withdrawn" };
const STATUS_TONE: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-600", approved: "bg-emerald-500/10 text-emerald-600",
  rejected: "bg-red-500/10 text-red-600", cancelled: "bg-muted text-muted-foreground",
};

const shortDate = (d: string) => printDay(d, "dd MMM yyyy");

const datesOf = (r: LeaveRequest) =>
  r.fromDate === r.toDate ? shortDate(r.fromDate) : `${shortDate(r.fromDate)} – ${shortDate(r.toDate)}`;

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

  const user = useAuthStore(s => s.user);
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const [undoingId, setUndoingId] = useState<string | null>(null);

  const handleUndo = async (r: LeaveRequest) => {
    if (!user || undoingId) return;
    const { confirmed } = await confirm({
      title: `Undo ${r.memberName}'s approved ${isWorkFromHome(r) ? "work from home" : "leave"}?`,
      description: `${datesOf(r)}. Its marks come off the attendance: each day goes back to the member's check-in, and their salary follows. Days changed by hand since stay as they are. The request waits for a decision again.`,
      confirmText: "Undo approval",
      variant: "destructive",
    });
    if (!confirmed) return;
    setUndoingId(r.id);
    try {
      const n = await undoLeaveDecision(r, { uid: user.uid, name: user.name });
      toast({ title: "Approval undone", description: `${r.memberName} · ${n} day${n === 1 ? "" : "s"} put back. The request is waiting again.` });
    } catch (error) {
      console.error("Failed to undo an approved leave:", error);
      toast({ title: "Could not undo all of it", description: "Check the connection and press Undo again.", variant: "destructive" });
    } finally {
      setUndoingId(null);
    }
  };

  const approvedDays = shown.filter(r => r.status === "approved" && !isWorkFromHome(r)).reduce((s, r) => s + leaveDaysShown(r), 0);

  const download = () => {
    const rows = shown.map(r => [
      r.memberName, appliedOn(r), r.fromDate, r.toDate, leaveDurationLabel(r), leaveDaysShown(r), r.reason ?? "",
      STATUS_LABEL[r.status] ?? r.status, r.reviewedByName ?? "", r.reviewNote ?? "",
    ]);
    downloadText(`leave-history-${bounds.start}-to-${bounds.end}.csv`,
      toCsv([["Member", "Applied on", "From", "To", "Type", "Days", "Reason", "Status", "Decided by", "Note"], ...rows]));
  };

  return (
    <div className="rounded-xl border border-border bg-card" data-test="leave-history">
      {ConfirmDialog}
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
                      <td className={cn("pr-3 whitespace-nowrap", isImpossibleLeave(r) && "text-destructive font-semibold")}>
                        {datesOf(r)}
                        {isImpossibleLeave(r) && <div className="text-[10px] font-normal">These dates look wrong</div>}
                      </td>
                      <td className="pr-3 whitespace-nowrap text-xs">{leaveDurationLabel(r)}</td>
                      <td className="pr-3 text-right tabular-nums">{formatDayCount(leaveDaysShown(r))}</td>
                      <td className="pr-3 min-w-[160px] text-xs">{r.reason}</td>
                      <td className="whitespace-nowrap py-1.5">
                       <div className="flex items-center justify-between gap-3">
                        <div>
                        <span className={cn("text-[11px] px-2 py-0.5 rounded-full", STATUS_TONE[r.status] ?? "bg-muted")}>{STATUS_LABEL[r.status] ?? r.status}</span>
                        {r.reviewedByName && <div className="text-[10px] text-muted-foreground mt-0.5">by {r.reviewedByName}</div>}
                        </div>
                        {r.status === "approved" && !isMyPersonalAccount(r.memberId) && (
                          <button type="button" onClick={() => handleUndo(r)} disabled={!!undoingId} data-test="leave-undo"
                            className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50">
                            {undoingId === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />} Undo
                          </button>
                        )}
                       </div>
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
