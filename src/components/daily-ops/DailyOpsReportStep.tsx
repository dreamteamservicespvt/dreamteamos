import { useEffect, useState } from "react";
import { format } from "date-fns";
import { ListChecks, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { saveDailyReport, type DailyOpsDay } from "@/services/dailyOps";
import { buildReportMessage, longDate, reportCount, reportReady, usableItems, type DailyOpsItem } from "@/utils/dailyOps";
import type { AppUser } from "@/types";
import { closeDay, type CloseResult } from "@/services/dailyStreak";
import { MessageCopy, ReportEditor } from "./DailyOpsParts";
import { StreakResult } from "./StreakParts";

/**
 * The end-of-day report (2026-12-05): the morning's plan back, each work Completed / Not completed with
 * remarks, then the WhatsApp message with Copy. Used as the first step of a member's check-out and on the
 * Daily Operations page (a team leader has no check-out).
 */
export function DailyOpsReportForm({ user, day, onDone, onSkip, skipLabel = "Skip", doneLabel = "Done" }: {
  user: AppUser;
  day: DailyOpsDay;
  onDone: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  doneLabel?: string;
}) {
  const { toast } = useToast();
  const [items, setItems] = useState<DailyOpsItem[]>(() => usableItems(day.items));
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [streak, setStreak] = useState<CloseResult | "later" | null>(null);
  useEffect(() => { if (!sent) setItems(usableItems(day.items)); }, [day.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only today can still count; a report written later for a past day is just the record.
  const isToday = day.date === format(new Date(), "yyyy-MM-dd");
  const ready = reportReady(items);
  const { done, total } = reportCount(items);

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      await saveDailyReport(user, day.date, items);
      setSent(buildReportMessage(user.name, day.date, items));
      // The report is saved either way; a day the server could not count now is counted by its nightly run.
      if (isToday) closeDay(user.uid).then(setStreak, () => setStreak("later"));
    } catch {
      toast({ title: "Not saved", description: "Check the connection and try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (sent) {
    return (
      <div className="space-y-3" data-test="daily-ops-report-sent">
        {isToday && <StreakResult result={streak} />}
        <p className="text-sm font-semibold text-foreground">Report saved — copy it to WhatsApp</p>
        <MessageCopy text={sent} />
        <button type="button" onClick={onDone} className="h-10 w-full rounded-lg bg-foreground text-sm font-semibold text-background hover:opacity-90">{doneLabel}</button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{longDate(day.date)}</span>
        <span className="font-semibold">{done} of {total} completed</span>
      </div>
      <ReportEditor items={items} onChange={setItems} />
      {!ready && <p className="text-[11px] text-muted-foreground">Mark every work; a work not completed needs its reason, which the Tech Lead verifies.</p>}
      <div className="flex gap-2">
        {onSkip && <button type="button" onClick={onSkip} className="h-10 flex-1 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted">{skipLabel}</button>}
        <button type="button" onClick={submit} disabled={!ready || saving}
          className="flex h-10 flex-[2] items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {saving && <Loader2 size={14} className="animate-spin" />} Submit
        </button>
      </div>
    </div>
  );
}

/** The check-out's first step (a member with today's plan not yet reported). */
export default function DailyOpsReportStep({ user, day, onDone, onClose }: { user: AppUser; day: DailyOpsDay; onDone: () => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-xl border border-border bg-card p-5" onClick={(e) => e.stopPropagation()} data-test="checkout-daily-ops-step">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><ListChecks size={20} /></div>
          <div>
            <h3 className="font-display text-lg font-bold text-foreground">How did today's plan go?</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Mark each work from your Daily Operations, then continue to check out.</p>
          </div>
        </div>
        <DailyOpsReportForm user={user} day={day} onDone={onDone} onSkip={onDone} doneLabel="Continue to check-out" />
      </div>
    </div>
  );
}
