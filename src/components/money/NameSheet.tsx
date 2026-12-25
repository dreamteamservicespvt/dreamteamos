import "@/components/money/tools/tools.css";
import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import MonthBars from "@/components/money/MonthBars";
import { CategoryTile } from "@/components/money/parts";
import { lineTitle, lineWhat, type NameOf } from "@/components/money/lineWords";
import { emsOf, fitVars, shortDay } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import { asEntries, type LedgerLine } from "@/utils/moneyAccounts";
import { monthSeries } from "@/utils/moneyBook";
import type { NameBook } from "@/utils/moneyNames";
import type { MonthBasis } from "@/utils/periodFilter";

const FIRST = 6;
const times = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);

/** Everything with one name: what was paid to it and got from it in all, the last six months, and the latest entries. */
export default function NameSheet({ book, basis, month, today, nameOfAccount, onOpen, onAll, onBack, onClose }: {
  book: NameBook; basis: MonthBasis;
  /** The month of today, where the bars end. */
  month: string; today: string; nameOfAccount: NameOf;
  onOpen: (l: LedgerLine) => void; onAll: () => void; onBack?: () => void; onClose: () => void;
}) {
  const { income, expense, incomeCount, expenseCount, lines } = book;
  const months = useMemo(() => monthSeries(asEntries(lines), month, 6, basis), [lines, month, basis]);
  const both = incomeCount > 0 && expenseCount > 0, figure = formatMoney(expenseCount > 0 ? expense : income);
  const first = lines[lines.length - 1], year = today.slice(0, 4);
  return (
    <MoneySheet title={book.name} onClose={onClose} onBack={onBack}>
      <div className="mt-top" style={fitVars(emsOf(figure))} data-test="name-sheet">
        <small>{expenseCount > 0 ? "Paid in all" : "Received in all"}</small>
        <b className="mn-num" data-test="name-total">{figure}</b>
        <dl>
          {both ? <div><dt>Received from them</dt><dd className="mn-num" data-test="name-income">{formatMoney(income)}</dd></div>
            : <div><dt>Entries</dt><dd className="mn-num">{lines.length}</dd></div>}
          <div><dt>{lines.length > 1 ? "Since" : "On"}</dt><dd className="mn-num">{shortDay(first.date, year)}</dd></div>
        </dl>
      </div>
      {lines.length > 1 && (
        <div className="mt-months mn-block">
          <MonthBars title={`Last 6 ${basis === "cycle" ? "pay months" : "months"}`} series={months} words={{ income: "Received", expense: "Paid", net: "Difference" }} basis={basis} today={today} empty="Nothing in these months." only={both ? undefined : expenseCount > 0 ? "expense" : "income"} />
        </div>
      )}
      <p className="mn-cap mn-block">{lines.length > FIRST ? "The latest" : times(lines.length)}</p>
      <ul className="mt-rows">
        {lines.slice(0, FIRST).map((l) => {
          // The name stands above: here it is what it was for.
          const what = l.auto ? lineWhat(l, nameOfAccount) : lineTitle(l, nameOfAccount);
          return (
            <li key={l.key}>
              <button type="button" className="mt-row" onClick={() => onOpen(l)} data-test="name-line">
                <CategoryTile category={l.category} size="small" />
                <span className="mt-row-text"><b>{what}</b><small>{shortDay(l.date, year)} · {nameOfAccount(l.accountId)}</small></span>
                <span className={`mt-row-sum mn-num${l.kind === "income" ? " mn-in" : ""}`}>{l.kind === "income" ? "+" : "\u2212"}{formatMoney(l.amount)}</span>
                <ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {lines.length > FIRST && <button type="button" className="mn-btn is-big mn-block" style={{ width: "100%" }} onClick={onAll} data-test="name-all">Show all {lines.length} in the list</button>}
    </MoneySheet>
  );
}
