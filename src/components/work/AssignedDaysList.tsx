import { useMemo, useState } from 'react';
import { Check, X, CalendarClock } from 'lucide-react';
import { assignedDayLabel, groupByAssignedDay, isFinished } from '@/utils/assignmentDays';
import { isSmmMonthJob } from '@/utils/smmPackage';
import { useToday } from '@/hooks/useToday';
import type { WorkAssignment } from '@/types';

/**
 * A member's ads, date by date, under the arrow of their Work Assign card (owner, 2026-12-23): the date,
 * and below it what was assigned that day, each with a tick (the member marked it complete) or a cross
 * (not yet).
 *
 * A social-media month's card stays open for the whole month by design, so it carries neither mark but
 * "Monthly": a cross would say the member forgot something every day until the month ended.
 */

/** Days shown first, and how many more each "Show older days" adds. */
const DAYS_STEP = 5;

const nameOf = (a: WorkAssignment) => a.businessName || a.clientName || a.displayTitle || a.uniqueId || 'Unnamed ad';

function Mark({ a }: { a: WorkAssignment }) {
  if (isFinished(a)) {
    return (
      <span title="Completed" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-green-500/15 text-green-600 dark:text-green-400">
        <Check className="h-3 w-3" strokeWidth={3} aria-label="Completed" />
      </span>
    );
  }
  if (isSmmMonthJob(a)) {
    return (
      <span title="Social media month, runs until the month ends" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <CalendarClock className="h-3 w-3" aria-label="Monthly work" />
      </span>
    );
  }
  return (
    <span title="Not completed" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
      <X className="h-3 w-3" strokeWidth={3} aria-label="Not completed" />
    </span>
  );
}

function noteOf(a: WorkAssignment): string | null {
  if (a.saleDeleted) return 'Sale deleted';
  if (a.status === 'completed') return 'To verify';
  if (a.status === 'editing') return 'Edits';
  if (!isFinished(a) && isSmmMonthJob(a)) return 'Monthly';
  return null;
}

export default function AssignedDaysList({ assignments, onOpenAll }: {
  assignments: WorkAssignment[];
  /** Opens the member's own page, where the ads can be edited, moved or verified. */
  onOpenAll: () => void;
}) {
  const today = useToday();
  const [shown, setShown] = useState(DAYS_STEP);
  const days = useMemo(() => groupByAssignedDay(assignments), [assignments]);
  const hidden = days.length - shown;

  return (
    <div data-test="assigned-days" className="border-t border-border/60">
      <div className="max-h-80 space-y-3 overflow-y-auto px-3 py-2.5">
        {days.slice(0, shown).map(({ day, items }) => {
          const ads = items.filter(a => !isSmmMonthJob(a));
          return (
            <section key={day || 'none'}>
              <h4 className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-foreground">
                <span>{assignedDayLabel(day, today)}</span>
                {ads.length > 0 && (
                  <span className="font-normal tabular-nums text-muted-foreground">{ads.filter(isFinished).length} of {ads.length} done</span>
                )}
              </h4>
              <ul className="mt-1 space-y-1">
                {items.map(a => {
                  const note = noteOf(a);
                  return (
                    <li key={a.id} className="flex items-center gap-2 text-xs">
                      <Mark a={a} />
                      <span className="min-w-0 flex-1 truncate text-foreground" title={nameOf(a)}>{nameOf(a)}</span>
                      {note && <span className="shrink-0 text-[10px] text-muted-foreground">{note}</span>}
                      {a.uniqueId && <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{a.uniqueId}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-1.5">
        {hidden > 0 ? (
          <button type="button" onClick={() => setShown(n => n + DAYS_STEP)}
            className="min-h-[28px] text-[11px] font-medium text-primary hover:underline">Show older days ({hidden})</button>
        ) : <span />}
        <button type="button" onClick={onOpenAll}
          className="min-h-[28px] text-[11px] font-medium text-primary hover:underline">Open all ads</button>
      </div>
    </div>
  );
}
