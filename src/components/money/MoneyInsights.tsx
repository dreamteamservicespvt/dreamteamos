import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { shortCategory, categoryLook } from "@/components/money/categoryStyle";
import { CategoryTile, Rupees, Swatch } from "@/components/money/parts";
import { niceTop } from "@/components/money/chartMath";
import { periodTitle, shareText } from "@/components/money/screen";
import type { AccountSkin } from "@/components/money/accountStyle";
import { formatMoney, formatRupeeAxis } from "@/utils/formatters";
import { categoryBreakdown, monthSeries, type MoneyKind } from "@/utils/moneyBook";
import { asEntries, byPerson, ledgerTotals, type AccountFigures, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import { defaultPeriodFilter, type MonthBasis } from "@/utils/periodFilter";

/** Where the money went and came from, how this period compares, and who wrote it down. Beside the activity on a desktop, behind a tab on a phone. */
export default function MoneyInsights({ accounts, skins, figures, periodLines, allLines, basis, chartEnd, today, nameOfUser, onPick, showAccounts }: {
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  figures: Map<string, AccountFigures>;
  periodLines: LedgerLine[];
  allLines: LedgerLine[];
  basis: MonthBasis;
  chartEnd: string;
  today: string;
  nameOfUser: (uid: string | undefined) => string;
  /** Show one category's entries in the activity. */
  onPick: (kind: MoneyKind, category: string) => void;
  showAccounts: boolean;
}) {
  const entries = useMemo(() => asEntries(periodLines), [periodLines]);
  const totals = useMemo(() => ledgerTotals(periodLines), [periodLines]);
  const people = useMemo(() => byPerson(periodLines), [periodLines]);
  const count = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);
  return (
    <>
      <Breakdown title="Where it went" kind="expense" rows={useMemo(() => categoryBreakdown(entries, "expense"), [entries])} total={totals.expense} empty="No money went out in this period." onPick={onPick} />
      <Breakdown title="Where it came from" kind="income" rows={useMemo(() => categoryBreakdown(entries, "income"), [entries])} total={totals.income} empty="No money came in during this period." onPick={onPick} />
      <Periods lines={allLines} basis={basis} chartEnd={chartEnd} today={today} />
      {showAccounts && accounts.length > 0 && (
        <section className="mn-panel mn-card">
          <div className="mn-card-head"><h3>By account</h3></div>
          <ul className="mn-lines" style={{ marginTop: 8 }}>
            {accounts.map((a) => {
              const f = figures.get(a.id);
              return (
                <li className="mn-line" key={a.id}>
                  <Swatch skin={skins.get(a.id)} />
                  <span className="mn-line-name"><span>{a.name}</span></span>
                  <span className="mn-line-val mn-num"><span className="mn-in">+{formatMoney(f?.inflow ?? 0)}</span><small>{"\u2212"}{formatMoney(f?.outflow ?? 0)}</small></span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {people.length > 0 && (
        <section className="mn-panel mn-card">
          <div className="mn-card-head"><h3>Who added it</h3></div>
          <ul className="mn-lines" style={{ marginTop: 8 }}>
            {people.map((p) => {
              const name = nameOfUser(p.uid);
              return (
                <li className="mn-line" key={p.uid}>
                  <span className="mn-initial" aria-hidden="true">{name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>
                  <span className="mn-line-name"><span>{name}</span><small>{count(p.count)}</small></span>
                  <span className="mn-line-val mn-num">{p.income > 0 && <span className="mn-in">+{formatMoney(p.income)}</span>}{p.expense > 0 && (p.income > 0 ? <small>{"\u2212"}{formatMoney(p.expense)}</small> : <>{"\u2212"}{formatMoney(p.expense)}</>)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

/** In the insights' place while the book loads: "no money went out" would not be true yet. */
export function InsightsWait() {
  return (
    <>
      {["Where it went", "Where it came from"].map((title) => (
        <section className="mn-panel mn-card" key={title} aria-busy="true">
          <div className="mn-card-head"><h3>{title}</h3></div>
          <div className="mn-skel" style={{ height: 10, margin: "14px 0 6px", borderRadius: 5 }} />
          {[46, 34, 40].map((w) => <div className="mn-line" style={{ paddingInline: 0 }} key={w}><div className="mn-skel" style={{ width: 30, height: 30, borderRadius: 8.5 }} /><div className="mn-skel" style={{ width: `${w}%`, height: 13 }} /></div>)}
        </section>
      ))}
    </>
  );
}

const FIRST = 5;

function Breakdown({ title, kind, rows, total, empty, onPick }: {
  title: string; kind: MoneyKind; rows: ReturnType<typeof categoryBreakdown>; total: number; empty: string; onPick: (kind: MoneyKind, category: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <section className="mn-panel mn-card">
      <div className="mn-card-head"><h3>{title}</h3>{total > 0 && <span className="mn-num"><Rupees value={total} /></span>}</div>
      {rows.length === 0 ? <p className="mn-sub">{empty}</p> : (
        <>
          <div className="mn-share" aria-hidden="true">{rows.map((r) => <i key={r.category} style={{ flex: `${r.pct} 0 0`, "--hue": categoryLook(r.category).hue } as React.CSSProperties} />)}</div>
          <ul className="mn-lines">
            {shown.map((r) => (
              <li key={r.category}>
                <button type="button" className="mn-line" onClick={() => onPick(kind, r.category)} aria-label={`${r.category}, ${formatMoney(r.total)}, ${shareText(r.pct)}. Show these entries.`}>
                  <CategoryTile category={r.category} size="small" />
                  <span className="mn-line-name"><span>{shortCategory(r.category)}</span><small>{r.count === 1 ? "1 entry" : `${r.count} entries`}</small></span>
                  <span className="mn-line-val mn-num"><Rupees value={r.total} /><small>{shareText(r.pct)}</small></span>
                  <ChevronRight size={15} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {rows.length > FIRST && <button type="button" className="mn-link" style={{ margin: "4px 0 -6px" }} onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
        </>
      )}
    </section>
  );
}

function Periods({ lines, basis, chartEnd, today }: { lines: LedgerLine[]; basis: MonthBasis; chartEnd: string; today: string }) {
  const series = useMemo(() => monthSeries(asEntries(lines), chartEnd, 6, basis), [lines, chartEnd, basis]);
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const at = series.find((p) => p.month === (over ?? picked)) ?? series[series.length - 1];
  const top = niceTop(Math.max(...series.map((p) => Math.max(p.income, p.expense))));
  const height = (n: number) => (top && n > 0 ? `max(3px, ${(n / top) * 100}%)` : "0");
  const mark = (color: string) => ({ "--mark": `var(${color})` }) as React.CSSProperties;
  return (
    <section className="mn-panel mn-card">
      <div className="mn-card-head"><h3>Last 6 {basis === "cycle" ? "pay months" : "months"}</h3></div>
      {top === 0 ? <p className="mn-sub">Nothing is recorded in these months yet.</p> : (
        <>
          <p className="mn-sub">{periodTitle({ ...defaultPeriodFilter(basis), month: at.month }, today)}</p>
          <dl className="mn-legend" aria-live="polite">
            <div><dt><i style={mark("--mn-up-mark")} />Money in</dt><dd><Rupees value={at.income} /></dd></div>
            <div><dt><i style={mark("--mn-out-mark")} />Money out</dt><dd><Rupees value={at.expense} /></dd></div>
            <div><dt>Left over</dt><dd><Rupees value={at.net} /></dd></div>
          </dl>
          <div className="mn-bars" role="group" aria-label="Choose a month" onPointerLeave={() => setOver(null)}>
            <div className="mn-bars-grid" aria-hidden="true"><span style={{ top: 0 }}><b>{formatRupeeAxis(top)}</b></span><span style={{ top: "50%" }}><b>{formatRupeeAxis(top / 2)}</b></span><span style={{ top: "100%" }} /></div>
            {series.map((p) => (
              <button type="button" key={p.month} aria-pressed={p === at} aria-label={`${p.fullLabel}: in ${formatMoney(p.income)}, out ${formatMoney(p.expense)}`}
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
