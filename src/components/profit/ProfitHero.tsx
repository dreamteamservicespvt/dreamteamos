import { useMemo } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { RollingRupees, Rupees, Waiting } from "@/components/money/parts";
import { emsOf, fitVars } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { ProfitBreakdown } from "@/utils/profitAnalytics";
import { keepsText } from "@/utils/profitView";

const exact = (n: number): number => Math.round(n * 100) / 100;

/** What is left when every cost is taken from what came in; under it the two on one scale, so that the gap between them is the profit. */
export default function ProfitHero({ profit, before, beforeDays, since, period, totalRef }: {
  /** Null while the records load. */
  profit: ProfitBreakdown | null;
  /** The profit of as many days before, and which days they are; null when there is nothing to set it against. */
  before: number | null;
  beforeDays: string;
  /** Said when there is nothing to compare with. */
  since: string;
  period: React.ReactNode;
  totalRef: React.RefObject<HTMLParagraphElement>;
}) {
  const net = exact(profit?.netProfit ?? 0), income = exact(profit?.totalIncome ?? 0), cost = exact(profit?.totalCost ?? 0);
  const diff = before === null ? 0 : exact(net - before);
  // "Better", not "more": more of a loss would read as the opposite.
  const words = before === null ? since : diff === 0 ? `The same as ${beforeDays}` : `${diff > 0 ? "better" : "worse"} than ${beforeDays}`;
  const ems = useMemo(() => emsOf(formatMoney(net), 0.6), [net]);
  const Trend = diff < 0 ? ArrowDownRight : ArrowUpRight;
  const label = net < 0 ? "Net loss" : "Net profit";
  const keeps = profit ? keepsText(profit) : "";
  /** One scale for both, so their lengths can be compared; the 2px between two parts comes out of the longer one. */
  const part = (n: number) => `${(n / Math.max(income, cost, 1)) * 100}%`;
  const both = Math.min(income, cost), rest = Math.abs(exact(income - cost));

  return (
    <section className="mn-panel mn-hero" aria-label={label} aria-busy={!profit || undefined} data-test="profit-hero">
      <div className="mn-hero-label"><span>{label}</span></div>
      {period}
      {profit ? (
        <div className="mn-box">
          <p ref={totalRef} className={`mn-total${net < 0 ? " mn-minus" : ""}`} style={fitVars(ems)} data-test="net-profit"><RollingRupees value={net} still={false} /></p>
          <p className="mn-change" style={fitVars(emsOf(formatMoney(Math.abs(diff))) + words.length * 0.5)} data-tone={diff > 0 ? "up" : diff < 0 ? "down" : undefined} data-test="profit-change">
            {diff !== 0 && <Trend size={16} strokeWidth={2.6} aria-hidden="true" color={diff > 0 ? "var(--mn-up)" : "var(--mn-down)"} />}
            {diff !== 0 && <b className="mn-num">{formatMoney(Math.abs(diff))}</b>}
            <span>{words}</span>
          </p>
        </div>
      ) : <div className="mn-box" style={fitVars(1)}><p className="mn-total"><Waiting /></p><p className="mn-change"><Waiting /></p></div>}

      {!profit ? <div className="mn-skel mn-chart-wait" aria-hidden="true" /> : income === 0 && cost === 0 ? <p className="mn-note">Nothing was sold, received or spent in these days.</p> : (
        <>
          <dl className="mn-versus">
            <div>
              <dt>Came in</dt><dd className="mn-num" data-test="came-in"><Rupees value={income} /></dd>
              <dd className="mn-track" aria-hidden="true"><i data-part="in" style={{ width: part(income) }} /></dd>
            </div>
            <div>
              <dt>Costs</dt><dd className="mn-num" data-test="costs"><Rupees value={cost} /></dd>
              <dd className="mn-track" aria-hidden="true">
                {both > 0 && <i data-part="cost" style={{ width: part(both) }} />}
                {rest > 0 && <i data-part={income > cost ? "left" : "over"} style={{ width: `calc(${part(rest)} - ${both > 0 ? 2 : 0}px)` }} />}
              </dd>
            </div>
          </dl>
          {keeps && <p className="mn-keeps" data-over={net < 0 || undefined} data-test="keeps">{rest > 0 && <i aria-hidden="true" />}<span>{keeps}</span></p>}
        </>
      )}
    </section>
  );
}
