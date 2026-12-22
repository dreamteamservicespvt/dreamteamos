import { useState } from "react";
import { niceTop } from "@/components/money/chartMath";
import { Rupees } from "@/components/money/parts";
import { periodTitle } from "@/components/money/screen";
import { formatMoney, formatRupeeAxis } from "@/utils/formatters";
import type { MonthPoint } from "@/utils/moneyBook";
import { defaultPeriodFilter, type MonthBasis } from "@/utils/periodFilter";

/** Two bars a month, in and out, and the figures of the month that is chosen (the latest one at first). Income & Expenses and Profit & Loss. */
export default function MonthBars({ title, series, words, basis, today, empty }: {
  title: string;
  series: MonthPoint[];
  words: { income: string; expense: string; net: string };
  basis: MonthBasis;
  today: string;
  empty: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const at = series.find((p) => p.month === (over ?? picked)) ?? series[series.length - 1];
  const top = niceTop(Math.max(...series.map((p) => Math.max(p.income, p.expense))));
  const height = (n: number) => (top && n > 0 ? `max(3px, ${(n / top) * 100}%)` : "0");
  const mark = (color: string) => ({ "--mark": `var(${color})` }) as React.CSSProperties;
  return (
    <section className="mn-panel mn-card">
      <div className="mn-card-head"><h3>{title}</h3></div>
      {top === 0 ? <p className="mn-sub">{empty}</p> : (
        <>
          <p className="mn-sub">{periodTitle({ ...defaultPeriodFilter(basis), month: at.month }, today)}</p>
          <dl className="mn-legend" aria-live="polite">
            <div><dt><i style={mark("--mn-up-mark")} />{words.income}</dt><dd><Rupees value={at.income} /></dd></div>
            <div><dt><i style={mark("--mn-out-mark")} />{words.expense}</dt><dd><Rupees value={at.expense} /></dd></div>
            <div><dt>{words.net}</dt><dd><Rupees value={at.net} /></dd></div>
          </dl>
          <div className="mn-bars" role="group" aria-label="Choose a month" onPointerLeave={() => setOver(null)}>
            <div className="mn-bars-grid" aria-hidden="true"><span style={{ top: 0 }}><b>{formatRupeeAxis(top)}</b></span><span style={{ top: "50%" }}><b>{formatRupeeAxis(top / 2)}</b></span><span style={{ top: "100%" }} /></div>
            {series.map((p) => (
              <button type="button" key={p.month} aria-pressed={p === at} aria-label={`${p.fullLabel}: ${words.income} ${formatMoney(p.income)}, ${words.expense} ${formatMoney(p.expense)}, ${words.net} ${formatMoney(p.net)}`}
                onClick={() => setPicked(p.month)} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOver(p.month); }}>
                <span><i style={{ ...mark("--mn-up-mark"), height: height(p.income) }} /><i style={{ ...mark("--mn-out-mark"), height: height(p.expense) }} /></span>
                <em>{p.label}</em>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
