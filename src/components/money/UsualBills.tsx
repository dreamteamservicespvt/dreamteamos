import { useCallback, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { CategoryTile } from "@/components/money/parts";
import { shortDay } from "@/components/money/screen";
import { setBillAside } from "@/services/moneyAccounts";
import { useCover } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import type { MoneyAccount } from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";
import { asideKey, billsAside, billsDue, everAside, type Bill } from "@/utils/moneyRepeat";

/**
 * "Not this month" is said for the company, not for one phone (2026-12-24): it stands on an account (`MoneyAccount.billsAside`, which only the four admins
 * can read: a bill's name is the book's), for the other admins and for the morning notice too. Kept on the device as well, for the time without internet.
 */
const ASIDE_KEY = "dts.money.notThisMonth";
interface Aside { month: string; keys: string[] }
function readAside(month: string): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(ASIDE_KEY) ?? "null") as Aside | null;
    return kept?.month === month && Array.isArray(kept.keys) ? kept.keys : [];
  } catch { return []; }
}

/** The usual bills of this month that nobody has added yet (`utils/moneyRepeat`), without those put aside. */
export function useUsualBills(entries: MoneyEntry[], accounts: MoneyAccount[], today: string, since: string, on: boolean) {
  const month = today.slice(0, 7);
  const [aside, setAside] = useState<Aside>(() => ({ month, keys: readAside(month) }));
  const hidden = useMemo(() => [...billsAside(accounts, month), ...(aside.month === month ? aside.keys : [])], [aside, accounts, month]);
  const bills = useMemo(() => (on ? billsDue(entries, today, since, everAside(accounts)).filter((b) => !hidden.includes(b.key)) : []), [entries, today, since, accounts, on, hidden]);
  const put = useCallback((bill: Bill, away: boolean) => {
    const keys = readAside(month).filter((k) => k !== bill.key).concat(away ? [bill.key] : []);
    try { localStorage.setItem(ASIDE_KEY, JSON.stringify({ month, keys })); } catch { /* private mode: until the page is opened again */ }
    setAside({ month, keys });
    void setBillAside(asideKey(month, bill.key), away, accounts).catch(() => undefined);
  }, [month, accounts]);
  return { bills, hidden, put };
}

/** Two are read at a glance; the others are one tap away. */
const FIRST = 2;

/**
 * Rent, current, internet: added last month and not yet this month. One tap opens the form with last month's words, amount and account in it.
 * A bill nobody typed is the usual reason why the app says more than the bank.
 */
export default function UsualBills({ bills, onAdd, onSkip, innerRef }: { bills: Bill[]; onAdd: (bill: Bill) => void; onSkip: (bill: Bill) => void; innerRef?: React.Ref<HTMLElement> }) {
  const cover = useCover();
  const [all, setAll] = useState(false);
  if (bills.length === 0) return null;
  const shown = all || bills.length <= FIRST + 1 ? bills : bills.slice(0, FIRST);
  return (
    <section className="mn-bills" aria-label="Usual bills" data-test="usual-bills" ref={innerRef}>
      <ul>
        {shown.map((b) => (
          <li className="mn-row-wrap" key={b.key}>
            <div className="mn-bill">
              <CategoryTile category={b.last.category} />
              <div className="mn-row-text">
                <p className="mn-row-title"><span>{b.title}</span></p>
                <p className="mn-row-sub mn-num">Usual bill · {cover(formatMoney(b.last.amount))} on {shortDay(b.last.date)}</p>
              </div>
              <button type="button" className="mn-btn is-short" onClick={() => onAdd(b)} aria-label={`Add ${b.title}`} data-test="bill-add"><Plus size={16} strokeWidth={2.6} aria-hidden="true" />Add</button>
              <button type="button" className="mn-round is-small is-bare" onClick={() => onSkip(b)} aria-label={`${b.title}: not this month`} title="Not this month" data-test="bill-skip"><X size={16} strokeWidth={2.4} aria-hidden="true" /></button>
            </div>
          </li>
        ))}
        {shown.length < bills.length && <li className="mn-row-wrap"><button type="button" className="mn-more-row" onClick={() => setAll(true)}>{bills.length - shown.length} more usual bills</button></li>}
      </ul>
    </section>
  );
}
