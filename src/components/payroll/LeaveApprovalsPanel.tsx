import { useEffect, useState } from "react";
import { Check, Clock3, Loader2, Undo2, X } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { isMyPersonalAccount } from "@/services/ownAccount";
import { useConfirm } from "@/hooks/useConfirm";
import {
  approveLeaveRequest, approveWorkFromHome, isHalfDayLeave, isImpossibleLeave, isWorkFromHome, leaveDurationLabel, rejectLeaveRequest,
  printDay, requestWorkingDates, undoLeaveDecision, watchPendingLeaveRequests,
} from "@/services/leave";
import { splitLeaveDays, describeLeaveSplit, isWholeDaySplit } from "@/utils/leaveAllowance";
import { formatDays } from "@/utils/payrollEngine";
import type { LeaveRequest } from "@/types/payroll";

/**
 * Pending leave, for whoever can decide — tech admin or team lead.
 *
 * Approving writes onto those attendance days, which immediately moves the employee's salary.
 * That makes it a money decision, so the panel states up front how the request will actually
 * settle — two paid leave days per pay period, everything past them an absence — and every
 * decision is reversible from here.
 *
 * The warning on a row is a FLOOR, not a forecast — see `splitFor`. The binding split is computed
 * at approval against the member's live record, and reported back in the toast.
 *
 * Each row says Full day or Half day (2026-10-12): a half day is one date, takes half a day of the allowance, and is
 * written as Half-day leave (paid in full) or — past the allowance — as a half day.
 *
 * A work-from-home request (2026-11-30) is a row too, chip "Work from home": approving writes W on its day (paid like a
 * normal day, no allowance) and is refused when the member already has two W days in that pay period.
 */

interface LeaveApprovalsPanelProps {
  /** Restrict to these member ids (a team lead sees only their own team). Omit for everyone. */
  visibleMemberIds?: Set<string>;
}

export default function LeaveApprovalsPanel({ visibleMemberIds }: LeaveApprovalsPanelProps) {
  const user = useAuthStore(s => s.user);
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();

  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastDecision, setLastDecision] = useState<LeaveRequest | null>(null);

  useEffect(() => watchPendingLeaveRequests(setRequests), []);

  /**
   * The absence this request causes ON ITS OWN — a floor, never the final figure.
   *
   * This panel watches PENDING requests only, so it cannot see what the member has already had
   * approved in the same pay period. Estimating from what it holds would therefore under-report,
   * and quietly: an approver would be shown "all paid" for somebody with no allowance left. So the
   * panel claims only what a request proves by itself — more than two days in one period must
   * produce an absence whatever the history — and says "at least".
   *
   * The real split is computed at approval, which reads the member's live record, and both the
   * toast and the employee's notification report it.
   */
  const splitFor = (request: LeaveRequest) => splitLeaveDays({
    requestedDates: requestWorkingDates(request),
    duration: isHalfDayLeave(request) ? "half_day" : "full_day",
  });

  const visible = visibleMemberIds
    ? requests.filter(r => visibleMemberIds.has(r.memberId))
    : requests;

  const handleApprove = async (request: LeaveRequest) => {
    if (!user) return;
    setBusyId(request.id);
    try {
      if (isWorkFromHome(request)) {
        await approveWorkFromHome(request, { uid: user.uid, name: user.name });
        setLastDecision({ ...request, status: "approved" });
        toast({
          title: "Work from home approved",
          description: `${request.memberName} · ${day(request.fromDate)} counts as a full working day`,
        });
        return;
      }
      // The split the approval actually wrote — not this panel's floor estimate, which said "all
      // paid" for a request that had just become absences because of leave taken earlier.
      const split = await approveLeaveRequest(request, { uid: user.uid, name: user.name });
      setLastDecision({ ...request, status: "approved", leaveDates: split.leaveDates, absentDates: split.absentDates });
      toast({
        title: isHalfDayLeave(request) ? "Half-day leave approved" : "Leave approved",
        description: `${request.memberName} · ${describeLeaveSplit(split)}`,
      });
    } catch (error) {
      console.error("Failed to approve leave:", error);
      // Says why — e.g. the member already has two work-from-home days this period.
      toast({
        title: "Could not approve",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (request: LeaveRequest) => {
    if (!user) return;
    const { confirmed, inputValue } = await confirm({
      title: `Reject ${request.memberName}'s ${isWorkFromHome(request) ? "work from home" : isHalfDayLeave(request) ? "half-day leave" : "leave"}?`,
      description: "They'll be notified. A short reason helps them plan.",
      confirmText: "Reject",
      variant: "destructive",
      withInput: true,
      inputPlaceholder: "Reason (optional)",
    });
    if (!confirmed) return;

    setBusyId(request.id);
    try {
      await rejectLeaveRequest(request, inputValue || "", { uid: user.uid, name: user.name });
      setLastDecision({ ...request, status: "rejected" });
      toast({ title: isWorkFromHome(request) ? "Work from home rejected" : "Leave rejected", description: request.memberName });
    } catch (error) {
      console.error("Failed to reject leave:", error);
      toast({ title: "Could not reject", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  /** Undo the most recent decision — clears any attendance days the approval wrote. */
  const handleUndo = async () => {
    if (!user || !lastDecision) return;
    setBusyId(lastDecision.id);
    try {
      await undoLeaveDecision(lastDecision, { uid: user.uid, name: user.name });
      toast({ title: "Decision undone", description: `${lastDecision.memberName}'s request is pending again.` });
      setLastDecision(null);
    } catch (error) {
      console.error("Failed to undo leave decision:", error);
      toast({ title: "Could not undo", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const day = (d: string) => printDay(d);

  if (visible.length === 0 && !lastDecision) return null;

  return (
    <section className="overflow-hidden rounded-2xl border border-warning/30 bg-warning/5">
      {ConfirmDialog}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/20 px-4 py-3 md:px-5">
        <div className="flex items-center gap-2">
          <Clock3 className="h-4 w-4 text-warning" />
          <h2 className="font-display text-sm font-semibold text-foreground">
            Leave requests
            {visible.length > 0 && (
              <span className="ml-1.5 rounded-full bg-warning/20 px-2 py-0.5 text-[11px] font-bold text-warning">
                {visible.length}
              </span>
            )}
          </h2>
        </div>
        {lastDecision && (
          <button
            onClick={handleUndo}
            disabled={busyId === lastDecision.id}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
          >
            <Undo2 className="h-3 w-3" />
            Undo {lastDecision.status} · {lastDecision.memberName}
          </button>
        )}
      </header>

      {visible.length === 0 ? (
        <p className="px-4 py-5 text-center text-xs text-muted-foreground md:px-5">
          Nothing waiting for a decision.
        </p>
      ) : (
        <div className="divide-y divide-warning/10">
          {visible.map(request => {
            const half = isHalfDayLeave(request);
            const wfh = isWorkFromHome(request);
            // A year typed wrong (2026-12-23): nothing is counted, Approve is off, and the full dates say what is wrong.
            const impossible = isImpossibleLeave(request);
            const days = impossible ? [] : requestWorkingDates(request);
            // Work from home uses no allowance, so it has no paid / unpaid split to warn about.
            const split = wfh || impossible ? null : splitFor(request);
            const busy = busyId === request.id;
            return (
              <div key={request.id} data-test="leave-approval-row" className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5">
                {/* Full width on a phone, so Reject / Approve drop below it: beside them the text had 91px at 390px. */}
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <p className="text-sm font-semibold text-foreground">
                    {request.memberName}
                    {/* Full day or half day — the first thing an approver needs to know about the request. */}
                    <span data-test="leave-duration"
                      className={`ml-2 inline-block rounded-full border px-2 py-px align-middle text-[10px] font-semibold ${
                        wfh ? "border-pink-500/30 bg-pink-500/10 text-pink-600 dark:text-pink-300"
                          : half ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300" : "border-border bg-background text-muted-foreground"
                      }`}>
                      {leaveDurationLabel(request)}
                    </span>
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {/* One unit: at 390px the duration chip pushed "13 Oct" onto two lines (browser check, 2026-10-13). */}
                      <span className="whitespace-nowrap">
                        {day(request.fromDate)}
                        {!half && !wfh && request.toDate !== request.fromDate && ` – ${day(request.toDate)}`}
                      </span>
                      {wfh ? " · works from home that day" : half ? " · one half of the day off" : impossible ? null : <>{" · "}{days.length} working day{days.length === 1 ? "" : "s"}</>}
                      {split && split.unpaidDays > 0 && (
                        <>
                          {" · "}
                          <span data-test="leave-absence-warning"
                            title="Two paid leave days per pay period. Leave already taken this period will push more of these into absence."
                            className="font-semibold text-warning">
                            {/* Whole days keep their old words; anything with a half says it in days. */}
                            {isWholeDaySplit(split) ? `at least ${split.absentDates.length} absence` : `at least ${formatDays(split.unpaidDays)} unpaid`}
                          </span>
                        </>
                      )}
                    </span>
                  </p>
                  {impossible && (
                    <p data-test="leave-impossible" className="mt-0.5 text-xs font-semibold text-destructive">
                      The dates look wrong: {request.fromDate} to {request.toDate}. Reject it and ask for a new request.
                    </p>
                  )}
                  {request.reason && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{request.reason}</p>
                  )}
                </div>

                {isMyPersonalAccount(request.memberId) ? (
                  <p className="text-xs font-medium text-muted-foreground" data-test="own-leave-request">Your own request. The Tech Admin decides it.</p>
                ) : (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => handleReject(request)} disabled={busy}
                    className="flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                  <button
                    onClick={() => handleApprove(request)} disabled={busy || impossible}
                    className="flex h-9 items-center gap-1.5 rounded-xl bg-success px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    Approve
                  </button>
                </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
