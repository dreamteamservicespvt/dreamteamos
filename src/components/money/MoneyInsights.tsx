import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { AccountSkin } from "@/components/money/accountStyle";
import Breakdown, { type BreakdownRow } from "@/components/money/Breakdown";
import MonthBars from "@/components/money/MonthBars";
import { Swatch } from "@/components/money/parts";
import { useCover } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import { categoryBreakdown, monthSeries, type MoneyKind } from "@/utils/moneyBook";
import { asEntries, byPerson, ledgerTotals, type AccountFigures, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import { namesOf, type NameShare } from "@/utils/moneyNames";
import type { MonthBasis } from "@/utils/periodFilter";

const count = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);

/** What came in and what went out, of the two only what there is: "+₹0 −₹0" says nothing. */
const InOut = ({ into, out }: { into: number; out: number }) => {
  const cover = useCover();
  return (
  <span className="mn-line-val mn-num">
    {into > 0 && <span className="mn-in">+{cover(formatMoney(into))}</span>}
    {out > 0 && (into > 0 ? <small>{"\u2212"}{cover(formatMoney(out))}</small> : <>{"\u2212"}{cover(formatMoney(out))}</>)}
    {!into && !out && <small>No change</small>}
  </span>
  );
};

/** Where the money went and came from, how this period compares, and who wrote it down. Beside the activity on a desktop, behind a tab on a phone. */
export default function MoneyInsights({ accounts, skins, figures, periodLines, allLines, basis, chartEnd, today, nameOfUser, onPick, onName, showAccounts }: {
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
  /** Everything with one name. */
  onName: (key: string) => void;
  showAccounts: boolean;
}) {
  const [out, came] = useMemo(() => {
    const entries = asEntries(periodLines);
    return (["expense", "income"] as const).map((kind) => categoryBreakdown(entries, kind).map((r): BreakdownRow => ({ name: r.category, note: count(r.count), total: r.total, pct: r.pct })));
  }, [periodLines]);
  const totals = useMemo(() => ledgerTotals(periodLines), [periodLines]);
  const people = useMemo(() => byPerson(periodLines), [periodLines]);
  const [paid, payers] = useMemo(() => [namesOf(periodLines, "expense"), namesOf(periodLines, "income")], [periodLines]);
  const months = useMemo(() => monthSeries(asEntries(allLines), chartEnd, 6, basis), [allLines, chartEnd, basis]);
  return (
    <>
      <Breakdown title="Where it went" rows={out} total={totals.expense} empty="No money went out in this period." onPick={(name) => onPick("expense", name)} />
      <Breakdown title="Where it came from" rows={came} total={totals.income} empty="No money came in during this period." onPick={(name) => onPick("income", name)} />
      <MonthBars title={`Last 6 ${basis === "cycle" ? "pay months" : "months"}`} series={months} words={{ income: "Money in", expense: "Money out", net: "Left over" }} basis={basis} today={today} empty="Nothing is recorded in these months yet." />
      <Names title="Paid the most to" rows={paid} onName={onName} test="names-paid" />
      <Names title="Got the most from" rows={payers} onName={onName} test="names-got" />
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
                  <Initials name={name} />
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

const Initials = ({ name }: { name: string }) => <span className="mn-initial" aria-hidden="true">{name.split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase()}</span>;

const FIRST = 5;

/** Who the money went to, or came from. A tap shows everything with that name. */
function Names({ title, rows, onName, test }: { title: string; rows: NameShare[]; onName: (key: string) => void; test: string }) {
  const cover = useCover();
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  return (
    <section className="mn-panel mn-card" data-test={test}>
      <div className="mn-card-head"><h3>{title}</h3></div>
      <ul className="mn-lines" style={{ marginTop: 8 }}>
        {(all ? rows : rows.slice(0, FIRST)).map((r) => (
          <li key={r.key}>
            <button type="button" className="mn-line" onClick={() => onName(r.key)} aria-label={`${r.name}, ${cover(formatMoney(r.total))}. Show everything with this name.`}>
              <Initials name={r.name} />
              <span className="mn-line-name"><span>{r.name}</span><small>{count(r.count)}</small></span>
              <span className="mn-line-val mn-num">{cover(formatMoney(r.total))}</span>
              <ChevronRight size={15} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {rows.length > FIRST && <div className="mn-card-foot"><button type="button" className="mn-link" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? "Show fewer" : `Show all ${rows.length}`}</button></div>}
    </section>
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
