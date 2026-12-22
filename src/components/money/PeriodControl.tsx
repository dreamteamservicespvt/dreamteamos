import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { format } from "date-fns";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { DateField } from "@/components/money/parts";
import { onEscape, periodTitle, useBackCloses } from "@/components/money/screen";
import { currentCycleMonth, currentMonth, periodBounds, reachesToday, stepPeriod, type PeriodFilter, type PeriodMode } from "@/utils/periodFilter";

/**
 * Which days the figures are for: one pill that says the dates, a step either side, and the four choices behind it. The same
 * four spans as the app's `PeriodFilterBar` (Career / This month / Day / Range), so "this month" means the same 10th → 9th.
 */

const asDate = (day: string) => new Date(`${day}T00:00:00`);

export default function PeriodControl({ value, onChange, today }: { value: PeriodFilter; onChange: (next: PeriodFilter) => void; today: string }) {
  const [open, setOpen] = useState(false);
  useBackCloses(() => setOpen(false), open);
  const steps = value.mode === "month" || value.mode === "day";
  const cycle = value.monthBasis === "cycle";
  const month = periodBounds({ ...value, mode: "month" })!;
  const range = periodBounds({ ...value, mode: "range" }) ?? { from: month.from, to: month.to < today ? month.to : today };
  const setRange = (from: string, to: string) => onChange({ ...value, mode: "range", range: { from: asDate(from), to: asDate(to) } });

  const choices: { key: PeriodMode; label: string; note?: string }[] = [
    { key: "month", label: "Month", note: cycle ? "10th to 9th" : undefined },
    { key: "day", label: "One day" },
    { key: "range", label: "From – to" },
    { key: "career", label: "All time" },
  ];
  const choose = (mode: PeriodMode) => {
    if (mode === "range") { setRange(range.from, range.to); return; }
    // "Month" again always means the running one: it is also the way back after stepping far into the past.
    if (mode === "month") onChange({ ...value, mode, month: cycle ? currentCycleMonth() : currentMonth() });
    else onChange({ ...value, mode, day: mode === "day" ? today : value.day });
    if (mode !== "day") setOpen(false);
  };

  return (
    <div className="mn-period" role="group" aria-label="Dates shown">
      {steps && <button type="button" className="mn-period-step" onClick={() => onChange(stepPeriod(value, -1))} aria-label={value.mode === "day" ? "Day before" : "Month before"}><ChevronLeft size={19} strokeWidth={2.4} /></button>}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button type="button" className="mn-period-now mn-num" data-test="period">{periodTitle(value, today)}<ChevronDown size={15} strokeWidth={2.6} aria-hidden="true" /></button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="mn mn-pop" sideOffset={8} collisionPadding={12} aria-label="Choose the dates" onKeyDown={onEscape(() => setOpen(false))}>
            <ul>
              {choices.map((c) => (
                <li key={c.key}>
                  <button type="button" onClick={() => choose(c.key)} aria-pressed={value.mode === c.key}>
                    <span>{c.label}</span>
                    {c.note && <small>{c.note}</small>}
                    {value.mode === c.key ? <Check size={17} strokeWidth={2.8} aria-hidden="true" /> : <svg aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
            {value.mode === "day" && (
              <div className="mn-pop-dates">
                <DateField value={value.day} max={today} label="Day" onChange={(day) => onChange({ ...value, day })}>{format(asDate(value.day), "EEE, d MMM yyyy")}</DateField>
              </div>
            )}
            {value.mode === "range" && (
              <div className="mn-pop-dates">
                <DateField value={range.from} max={today} label="From" onChange={(from) => setRange(from, from > range.to ? from : range.to)} />
                <span>to</span>
                <DateField value={range.to} min={range.from} max={today} label="To" onChange={(to) => setRange(to < range.from ? to : range.from, to)} />
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {steps && <button type="button" className="mn-period-step" onClick={() => onChange(stepPeriod(value, 1))} disabled={reachesToday(value, today)} aria-label={value.mode === "day" ? "Day after" : "Month after"}><ChevronRight size={19} strokeWidth={2.4} /></button>}
    </div>
  );
}
