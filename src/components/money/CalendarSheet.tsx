import "@/components/money/tools/tools.css";
import "@/components/money/days.css";
import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { CategoryTile } from "@/components/money/parts";
import { lineTile, lineTitle, lineWhat, type NameOf } from "@/components/money/lineWords";
import { formatMoney, formatRupeeAxis } from "@/utils/formatters";
import { dayHeading, signOf, type LedgerLine } from "@/utils/moneyAccounts";
import { daySums, heatOf, monthGrid, monthStep } from "@/utils/moneyDays";

/** Where the calendar stands: kept by the page, so it is the same day again after an entry was looked at or added. */
export interface CalendarAt { id: number; month: string; day: string }

const WEEK = ["S", "M", "T", "W", "T", "F", "S"];

/** A month at one look: what went out on each day, the dearer the stronger. A day tapped shows its entries, and takes one that was forgotten. */
export default function CalendarSheet({ at, onAt, lines, of, today, since, nameOfAccount, canEdit, onOpen, onAdd, onClose }: {
  at: CalendarAt;
  onAt: (at: CalendarAt) => void;
  lines: LedgerLine[];
  /** The account that is looked at, or none for all of them. */
  of?: string;
  today: string;
  /** The first day of the book: nothing is before it. */
  since: string | null;
  nameOfAccount: NameOf;
  canEdit: boolean;
  onOpen: (l: LedgerLine) => void;
  onAdd: (day: string) => void;
  onClose: () => void;
}) {
  const sums = useMemo(() => daySums(lines), [lines]);
  const cells = useMemo(() => monthGrid(at.month), [at.month]);
  const total = useMemo(() => cells.reduce((t, d) => { const s = d ? sums.get(d) : undefined; return s ? { out: t.out + s.out, in: t.in + s.in, most: Math.max(t.most, s.out) } : t; }, { out: 0, in: 0, most: 0 }), [cells, sums]);
  const day = useMemo(() => lines.filter((l) => l.date === at.day), [lines, at.day]), sum = sums.get(at.day);
  const thisMonth = today.slice(0, 7), first = (since ?? lines[lines.length - 1]?.date ?? today).slice(0, 7);
  const [from, setFrom] = useState<"left" | "right" | undefined>();
  const go = (by: number) => {
    const month = monthStep(at.month, by);
    if (month > thisMonth || month < first) return;
    setFrom(by > 0 ? "right" : "left");
    // The day that says the most about a month: today, or the last one with something in it.
    const last = month === thisMonth ? today : lines.find((l) => l.date.startsWith(month))?.date;
    onAt({ ...at, month, day: last ?? `${month}-01` });
  };
  // A stroke across the month turns it, like a page.
  const start = useRef<{ x: number; y: number } | null>(null);
  const title = new Date(`${at.month}-01T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const early = !!since && at.day < since;

  return (
    <MoneySheet title={of ? `Calendar · ${of}` : "Calendar"} onClose={onClose}>
      <div className="dy-cal" data-test="calendar-sheet">
        <div className="dy-month">
          <button type="button" className="mn-round" onClick={() => go(-1)} disabled={at.month <= first} aria-label="Month before" data-test="cal-before"><ChevronLeft size={19} strokeWidth={2.5} /></button>
          <div aria-live="polite"><b>{title}</b><small className="mn-num" data-test="cal-sums">{total.out > 0 || total.in > 0 ? [total.out > 0 && `Out ${formatMoney(total.out)}`, total.in > 0 && `In ${formatMoney(total.in)}`].filter(Boolean).join(" · ") : "Nothing in this month"}</small></div>
          <button type="button" className="mn-round" onClick={() => go(1)} disabled={at.month >= thisMonth} aria-label="Month after" data-test="cal-after"><ChevronRight size={19} strokeWidth={2.5} /></button>
        </div>
        <div className="dy-letters" aria-hidden="true">{WEEK.map((w, i) => <span key={i}>{w}</span>)}</div>
        <div className="dy-grid" key={at.month} data-from={from} role="group" aria-label={title}
          onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const s = start.current; start.current = null;
            if (s && Math.abs(e.clientX - s.x) > 56 && Math.abs(e.clientX - s.x) > 1.6 * Math.abs(e.clientY - s.y)) go(e.clientX < s.x ? 1 : -1);
          }}>
          {cells.map((d, i) => {
            if (!d) return <span key={`lead-${i}`} />;
            const s = sums.get(d), name = new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
            return (
              <button type="button" key={d} data-heat={heatOf(s?.out ?? 0, total.most)} data-today={d === today || undefined} aria-pressed={d === at.day} disabled={d > today} onClick={() => onAt({ ...at, day: d })} data-test={`day-${d}`}
                aria-label={`${name}: ${s ? [s.out > 0 && `${formatMoney(s.out)} out`, s.in > 0 && `${formatMoney(s.in)} in`].filter(Boolean).join(", ") || "only transfers" : "nothing"}`}>
                <b className="mn-num">{Number(d.slice(8))}</b>
                <small className="mn-num">{s && s.out > 0 ? formatRupeeAxis(s.out).slice(1) : s && s.in === 0 ? "·" : ""}</small>
                {s && s.in > 0 && <i aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <p className="dy-key" aria-hidden="true"><i data-heat="1" /><i data-heat="2" /><i data-heat="3" /><i data-heat="4" />Money out<i data-dot />Money in</p>
      </div>

      <div className="dy-day">
        <div className="mn-day-head"><h3>{dayHeading(at.day, today)}</h3>{sum && (sum.out > 0 || sum.in > 0) && <span className="mn-num">{[sum.in > 0 && `+${formatMoney(sum.in)}`, sum.out > 0 && `\u2212${formatMoney(sum.out)}`].filter(Boolean).join("  ")}</span>}
          {canEdit && !early && day.length > 0 && <button type="button" className="dy-add" onClick={() => onAdd(at.day)} aria-label="Add one for this day" data-test="cal-add"><Plus size={18} strokeWidth={2.6} aria-hidden="true" /></button>}</div>
        {day.length > 0 && (
          <ul className="mt-rows" data-test="cal-lines">
            {day.map((l) => {
              const sign = signOf(l);
              return (
                <li key={l.key}>
                  <button type="button" className="mt-row" onClick={() => onOpen(l)} data-test="cal-line">
                    <CategoryTile category={lineTile(l)} size="small" />
                    <span className="mt-row-text"><b>{lineTitle(l, nameOfAccount)}</b><small>{[l.kind === "transfer" ? "" : nameOfAccount(l.accountId), lineWhat(l, nameOfAccount)].filter(Boolean).join(" · ")}</small></span>
                    <span className={`mt-row-sum mn-num${sign > 0 ? " mn-in" : ""}`}>{sign < 0 ? "\u2212" : sign > 0 ? "+" : ""}{formatMoney(l.amount)}</span>
                    <ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {day.length === 0 && <p className="dy-none">{early ? "The count began later than this day." : at.day === today ? "Nothing written down yet today." : "Nothing was written down for this day."}</p>}
        {canEdit && !early && day.length === 0 && <button type="button" className="mn-btn is-big mn-block" style={{ width: "100%" }} onClick={() => onAdd(at.day)} data-test="cal-add"><Plus size={18} strokeWidth={2.6} aria-hidden="true" /> {at.day === today ? "Add an expense" : "Add one for this day"}</button>}
      </div>
    </MoneySheet>
  );
}
