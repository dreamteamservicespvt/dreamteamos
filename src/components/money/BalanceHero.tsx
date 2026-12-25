import { useEffect, useMemo, useState } from "react";
import { Archive, ArrowDown, ArrowDownRight, ArrowLeftRight, ArrowUp, ArrowUpRight, ChevronRight, Eye, EyeOff, Handshake } from "lucide-react";
import BalanceChart from "@/components/money/BalanceChart";
import { RollingRupees, Rupees, Swatch, Waiting } from "@/components/money/parts";
import { dayName } from "@/components/money/chartMath";
import { emsOf, fitVars, shortDay } from "@/components/money/screen";
import type { AccountSkin } from "@/components/money/accountStyle";
import { setCovered, useCover, useCovered } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import type { BalancePoint, LedgerTotals } from "@/utils/moneyAccounts";

/**
 * What the accounts hold now, how that moved over the period, and the money in and out behind it. While a day on the line is
 * pointed at, the figure, its label and the change are that day's.
 */

const entries = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);
/** Room for the widest of these figures, in ems. */
const widest = (figures: number[], paise?: number) => Math.max(...figures.map((n) => emsOf(formatMoney(n), paise)));

export default function BalanceHero({ label, skin, value, now, points, change, totals, moved, lent, span, today, loading, chartNote, viewOnly, period, foot, totalRef, onFlow }: {
  label: string;
  /** The chosen account's card; none for all accounts together. */
  skin?: AccountSkin;
  value: number;
  /** The period is over and `value` is today's: the label says so, or it would read as what was held at the end of the line. */
  now: boolean;
  points: BalancePoint[];
  /** How much the balance moved in the period, transfers included. Null before the first account: `value` is that same figure. */
  change: number | null;
  totals: LedgerTotals;
  /**
   * The part of `change` that is neither income nor expense: transfers in or out of the chosen account. For all of them together: what went
   * through accounts that are archived by now, so it is in the list and not in the total.
   */
  moved: number;
  /** All accounts together: what was given to people (below zero) or came back from them in the period. In `change`, not in `moved`. */
  lent: number;
  /** "in this period", "today" … said after the change. */
  span: string;
  today: string;
  loading: boolean;
  /** Why there is no line to draw (the period is before the books opened). */
  chartNote: string | null;
  viewOnly: boolean;
  period: React.ReactNode;
  /** Whether the bank says the same, for one account. */
  foot?: React.ReactNode;
  totalRef: React.RefObject<HTMLParagraphElement>;
  /** Show what the money in (or out) is made of. */
  onFlow: (kind: "income" | "expense") => void;
}) {
  const cover = useCover(), covered = useCovered();
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => setActive(null), [points]);

  const spot = active !== null && points[active] ? active : null;
  const shown = spot === null ? value : points[spot].balance;
  const delta = spot === null ? change ?? 0 : points[spot].balance - points[0].balance;
  // Each is sized for the widest figure on the line, so pointing along it never changes the size of the digits.
  const ems = useMemo(() => widest([value, ...points.map((p) => p.balance)], 0.6), [value, points]);
  const since = points.length ? `since ${shortDay(points[0].date)}` : "";
  const changeEms = useMemo(() => widest([change ?? 0, ...points.map((p) => p.balance - points[0].balance)]) + Math.max(span.length, since.length) * 0.5, [change, points, span, since]);
  const flowEms = widest([totals.income, totals.expense, moved, lent], 0.6);
  const words = (kind: "income" | "expense", name: string) => (loading ? name
    : <button type="button" onClick={() => onFlow(kind)} aria-label={`${name}: show these entries`} data-test={`flow-${kind}`}>{name}<ChevronRight size={14} strokeWidth={2.6} aria-hidden="true" /></button>);
  const Trend = delta < 0 ? ArrowDownRight : ArrowUpRight;

  return (
    <section className="mn-panel mn-hero" aria-label={label} aria-busy={loading || undefined} data-test="hero">
      <div className="mn-hero-label">
        {skin && <Swatch skin={skin} />}
        <span>{label}{spot !== null ? ` · ${dayName(points, spot, today)}` : now && " · now"}</span>
        <button type="button" className="mn-eye" onClick={() => setCovered(!covered)} aria-pressed={covered} aria-label="Cover the amounts" title={covered ? "Show the amounts" : "Cover the amounts"} data-test="cover">{covered ? <EyeOff size={18} strokeWidth={2.1} aria-hidden="true" /> : <Eye size={18} strokeWidth={2.1} aria-hidden="true" />}</button>
        {viewOnly && <span className="mn-pill">View only</span>}
      </div>
      {period}

      {loading ? (
        <div className="mn-box" style={fitVars(1)}><p className="mn-total"><Waiting /></p><p className="mn-change"><Waiting /></p></div>
      ) : (
        <div className="mn-box">
          <p ref={totalRef} className={`mn-total${shown < 0 && !covered ? " mn-minus" : ""}`} style={fitVars(ems)} data-test="hero-total">
            <RollingRupees value={shown} still={spot !== null} />
          </p>
          <p className="mn-change" style={fitVars(changeEms)} data-tone={delta > 0 ? "up" : delta < 0 ? "down" : undefined}>
            {delta !== 0 && <Trend size={16} strokeWidth={2.6} aria-hidden="true" color={delta > 0 ? "var(--mn-up)" : "var(--mn-down)"} />}
            {delta !== 0 && <b className="mn-num">{cover(`${delta > 0 ? "+" : ""}${formatMoney(delta)}`)}</b>}
            <span>{change === null ? "Money in less money out " : delta === 0 && "No change "}{spot === null ? span : since}</span>
          </p>
        </div>
      )}

      {loading ? <div className="mn-skel mn-chart-wait" aria-hidden="true" />
        : points.length > 1 && points.some((p) => p.balance !== 0) ? <BalanceChart points={points} active={spot} onActive={setActive} today={today} />
          : chartNote ? <p className="mn-note">{chartNote}</p> : null}

      <dl className="mn-flows" style={fitVars(flowEms)}>
        <div className="mn-flow">
          <dt><i data-in><ArrowDown size={13} strokeWidth={3} aria-hidden="true" /></i>{words("income", "Money in")}</dt>
          <dd data-test="total-income">{loading ? <Waiting /> : <Rupees value={totals.income} />}</dd>
          <dd>{loading ? <Waiting /> : entries(totals.incomeCount)}</dd>
        </div>
        <div className="mn-flow">
          <dt><i><ArrowUp size={13} strokeWidth={3} aria-hidden="true" /></i>{words("expense", "Money out")}</dt>
          <dd data-test="total-expense">{loading ? <Waiting /> : <Rupees value={totals.expense} />}</dd>
          <dd>{loading ? <Waiting /> : entries(totals.expenseCount)}</dd>
        </div>
        {!loading && lent !== 0 && (
          <div className="mn-flow">
            <dt><i><Handshake size={13} strokeWidth={2.4} aria-hidden="true" /></i>Given and owed</dt>
            <dd data-test="total-lent"><Rupees value={lent} plus /></dd>
            <dd>{lent > 0 ? "came from people" : "went to people"}</dd>
          </div>
        )}
        {!loading && moved !== 0 && (
          <div className="mn-flow">
            <dt><i>{skin ? <ArrowLeftRight size={12} strokeWidth={2.8} aria-hidden="true" /> : <Archive size={12} strokeWidth={2.6} aria-hidden="true" />}</i>{skin ? "Transfers" : "Archived"}</dt>
            <dd data-test="total-moved"><Rupees value={moved} plus /></dd>
            <dd>{skin ? (moved > 0 ? "came in" : "went out") : "not in the total"}</dd>
          </div>
        )}
      </dl>
      {foot}
    </section>
  );
}
