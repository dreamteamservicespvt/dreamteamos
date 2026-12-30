import { useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { saveDailyTicks, type DailyOpsDay } from "@/services/dailyOps";
import { sendProgressUpdate } from "@/services/dailyStreak";
import { usableItems } from "@/utils/dailyOps";
import { dayPercent, doneCount, itemPercent } from "@/utils/dailyStreak";

/** The bar of a day. */
export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2.5 overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none", percent === 100 ? "bg-success" : "bg-primary")} style={{ width: `${percent}%` }} />
    </div>
  );
}

/**
 * Today's works while the day runs (2026-12-30): tick what is completed, or write what moved and the AI says how far
 * each work is. The reminders go by this.
 */
export default function ProgressCard({ day, onEnd }: { day: DailyOpsDay; onEnd: () => void }) {
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const items = usableItems(day.items);
  const percent = dayPercent(items, day.progress);
  const { done, total } = doneCount(items);

  const tick = async (id: string) => {
    try {
      await saveDailyTicks(day.id, items.map((i) => (i.id === id ? { ...i, status: i.status === "done" ? null : "done" } : i)));
    } catch {
      toast({ title: "Not saved", description: "Check the connection and try again.", variant: "destructive" });
    }
  };
  const send = async () => {
    if (text.trim().length < 3 || reading) return;
    setReading(true);
    try {
      await sendProgressUpdate(day.uid, text);
      setText("");
    } catch (e) {
      toast({ title: "Update not read", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="space-y-4" data-test="daily-progress">
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="font-display text-2xl font-bold tabular-nums text-foreground" data-test="daily-percent">{percent}%</span>
          <span className="text-xs text-muted-foreground">{done} of {total} completed</span>
        </div>
        <ProgressBar percent={percent} label="Today's progress" />
      </div>

      <ul className="space-y-1">
        {items.map((it) => {
          const p = itemPercent(it, day.progress);
          const isDone = it.status === "done";
          const note = !isDone && day.progress?.items?.[it.id]?.note;
          return (
            <li key={it.id}>
              <button type="button" role="checkbox" aria-checked={isDone} onClick={() => tick(it.id)}
                className="flex min-h-[44px] w-full items-start gap-3 rounded-xl px-2 py-2 text-left hover:bg-muted">
                <span className={cn("mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", isDone ? "border-success bg-success text-success-foreground" : "border-muted-foreground/40")}>
                  {isDone && <Check size={13} strokeWidth={3} aria-hidden />}
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className={cn("block break-words", isDone ? "text-muted-foreground line-through" : "text-foreground")}>{it.text}</span>
                  {note && <span className="block text-xs text-muted-foreground">{note}</span>}
                </span>
                {!isDone && p > 0 && <span className="shrink-0 text-xs font-semibold tabular-nums text-primary">{p}%</span>}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="rounded-xl border border-border bg-background p-3">
        {day.progress?.line && (
          <div className="mb-3 flex gap-2 text-sm" data-test="ai-line">
            <Sparkles size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
            <p className="min-w-0 text-foreground">{day.progress.line}{day.progress.next && <span className="block text-muted-foreground">Next: {day.progress.next}</span>}</p>
          </div>
        )}
        <label htmlFor="progress-update" className="text-xs font-semibold text-foreground">What moved since your last update?</label>
        <textarea id="progress-update" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2}
          placeholder="Silks reel finished, poster half done"
          className="mt-1.5 w-full resize-y rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary" />
        <button type="button" onClick={send} disabled={reading || text.trim().length < 3}
          className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-full border border-primary/50 text-sm font-semibold text-primary hover:bg-primary/10 disabled:opacity-50">
          {reading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} {reading ? "Reading your update…" : "Check my progress"}
        </button>
      </div>

      <button type="button" onClick={onEnd} data-test="end-my-day"
        className={cn("h-11 w-full rounded-full text-sm font-semibold", done === total ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border text-foreground hover:bg-muted")}>
        {done === total ? "All completed. Send the report" : "End my day and send the report"}
      </button>
    </div>
  );
}
