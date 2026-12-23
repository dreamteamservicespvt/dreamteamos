/**
 * The attendance card of somebody who asked for leave today (2026-12-23). They are not asked to check in.
 *
 * A request still waiting can be taken back here: people do turn up after all. An approved one is on the attendance
 * record and on the salary, so only the admin changes it.
 */
import { useState } from "react";
import { CalendarOff, Loader2 } from "lucide-react";
import { cancelLeaveRequest, printDay } from "@/services/leave";
import { useConfirm } from "@/hooks/useConfirm";
import { useToast } from "@/hooks/use-toast";
import type { AppUser } from "@/types";
import type { LeaveRequest } from "@/types/payroll";

export default function OnLeaveToday({ person, request, onWorking }: {
  person: AppUser;
  /** Null when only the attendance record says so (marked by an admin). */
  request: LeaveRequest | null;
  /** The request is withdrawn: check in now. */
  onWorking: () => Promise<void>;
}) {
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const waiting = request?.status === "pending";
  const days = request && request.toDate !== request.fromDate ? `${printDay(request.fromDate)} to ${printDay(request.toDate)}` : "";

  const workToday = async () => {
    if (!request || busy) return;
    const { confirmed } = await confirm({
      title: "Working today?",
      description: days
        ? `Your leave request for ${days} is withdrawn, all of its days. Apply again for the days you still need.`
        : "Today's leave request is withdrawn and you are checked in.",
      confirmText: "Withdraw and check in",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await cancelLeaveRequest(request, { uid: person.uid, name: person.name });
      await onWorking();
    } catch {
      toast({ title: "Not done", description: "Check the connection and try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-between gap-5 text-center sm:flex-row sm:text-left" data-test="on-leave-card">
      {ConfirmDialog}
      <div>
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white">
          <CalendarOff size={12} /> {waiting ? "Waiting for approval" : "Day off"}
        </div>
        <h2 className="font-display text-2xl font-bold text-white">{waiting ? "You asked for leave today" : "You are off today"}</h2>
        <p className="mt-1 text-sm text-white/80">
          {waiting ? (days ? `Leave for ${days}. No check-in needed.` : "No check-in needed.") : "Working after all? Ask the Tech Admin to change it."}
        </p>
      </div>
      {waiting && (
        <button type="button" onClick={workToday} disabled={busy} data-test="working-today"
          className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-white/15 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/25 disabled:opacity-60">
          {busy && <Loader2 size={16} className="animate-spin" />} I'm working today
        </button>
      )}
    </div>
  );
}
