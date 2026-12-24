import { Clock } from "lucide-react";
import { useNow } from "@/hooks/useNow";
import { promiseDueMs, deadlineState, formatRemaining } from "@/utils/promiseSla";
import type { ClientHold, PromiseDeadline } from "@/types";

/**
 * Live delivery-promise countdown chip. Colours by state (ok / near / overdue) and ticks every
 * 30s. Shown on Orders cards, WorkAssign cards, and the tech member's MyWork cards.
 *
 * An extended promise says so. Without it a 48-hour countdown is indistinguishable from a job that
 * was always given two days, and "was this late, or did we give them longer?" — the question asked
 * whenever a client complains — has no answer on the card.
 *
 * While the job waits for the client (`hold`, 2026-12-24) the clock stands still at what was left then.
 */
export default function DeadlineChip({ promise, hold, className = "" }: {
  promise?: PromiseDeadline | null; hold?: ClientHold | null; className?: string;
}) {
  const clock = useNow(30000);
  const now = hold?.since ? Math.min(clock, hold.since) : clock;
  if (!promise) return null;
  const due = promiseDueMs(promise);
  if (!due) return null;
  const state = deadlineState(due, now);
  const styles =
    state === "overdue"
      ? "bg-destructive/15 text-destructive border-destructive/30"
      : state === "near"
        ? "bg-warning/15 text-warning border-warning/30"
        : "bg-muted text-muted-foreground border-border";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] md:text-xs font-medium border ${styles} ${className}`}
      title={promise.extension
        ? `Delivery promise: ${promise.label}. Extended by ${promise.extension.byName || "someone"}${promise.extension.reason ? ` — ${promise.extension.reason}` : ""}`
        : `Delivery promise: ${promise.label}`}
    >
      <Clock size={11} /> {formatRemaining(due, now)}
      {hold?.since && <span className="opacity-70">· stopped</span>}
      {promise.extension && <span className="opacity-70">· extended</span>}
    </span>
  );
}
