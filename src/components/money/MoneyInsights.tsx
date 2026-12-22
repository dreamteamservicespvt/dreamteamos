import { useMemo } from "react";
import type { AccountSkin } from "@/components/money/accountStyle";
import Breakdown, { type BreakdownRow } from "@/components/money/Breakdown";
import MonthBars from "@/components/money/MonthBars";
import { Swatch } from "@/components/money/parts";
import { formatMoney } from "@/utils/formatters";
import { categoryBreakdown, monthSeries, type MoneyKind } from "@/utils/moneyBook";
import { asEntries, byPerson, ledgerTotals, type AccountFigures, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import type { MonthBasis } from "@/utils/periodFilter";

const count = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);

/** What came in and what went out, of the two only what there is: "+₹0 −₹0" says nothing. */
const InOut = ({ into, out }: { into: number; out: number }) => (
  <span className="mn-line-val mn-num">
    {into > 0 && <span className="mn-in">+{formatMoney(into)}</span>}
    {out > 0 && (into > 0 ? <small>{"\u2212"}{formatMoney(out)}</small> : <>{"\u2212"}{formatMoney(out)}</>)}
    {!into && !out && <small>No change</small>}
  </span>
);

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
  const [out, came] = useMemo(() => {
    const entries = asEntries(periodLines);
    return (["expense", "income"] as const).map((kind) => categoryBreakdown(entries, kind).map((r): BreakdownRow => ({ name: r.category, note: count(r.count), total: r.total, pct: r.pct })));
  }, [periodLines]);
  const totals = useMemo(() => ledgerTotals(periodLines), [periodLines]);
  const people = useMemo(() => byPerson(periodLines), [periodLines]);
  const months = useMemo(() => monthSeries(asEntries(allLines), chartEnd, 6, basis), [allLines, chartEnd, basis]);
  return (
    <>
      <Breakdown title="Where it went" rows={out} total={totals.expense} empty="No money went out in this period." onPick={(name) => onPick("expense", name)} />
      <Breakdown title="Where it came from" rows={came} total={totals.income} empty="No money came in during this period." onPick={(name) => onPick("income", name)} />
      <MonthBars title={`Last 6 ${basis === "cycle" ? "pay months" : "months"}`} series={months} words={{ income: "Money in", expense: "Money out", net: "Left over" }} basis={basis} today={today} empty="Nothing is recorded in these months yet." />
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
                  <InOut into={f?.inflow ?? 0} out={f?.outflow ?? 0} />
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
                  <InOut into={p.income} out={p.expense} />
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
export function InsightsWait({ titles = ["Where it went", "Where it came from"] }: { titles?: string[] }) {
  return (
    <>
      {titles.map((title) => (
        <section className="mn-panel mn-card" key={title} aria-busy="true">
          <div className="mn-card-head"><h3>{title}</h3></div>
          <div className="mn-skel" style={{ height: 10, margin: "14px 0 6px", borderRadius: 5 }} />
          {[46, 34, 40].map((w) => <div className="mn-line" style={{ paddingInline: 0 }} key={w}><div className="mn-skel" style={{ width: 30, height: 30, borderRadius: 8.5 }} /><div className="mn-skel" style={{ width: `${w}%`, height: 13 }} /></div>)}
        </section>
      ))}
    </>
  );
}
