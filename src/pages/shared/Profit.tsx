import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, CloudOff, Download } from "lucide-react";
import "@/components/money/money.css";
import "@/components/profit/profit.css";
import Breakdown from "@/components/money/Breakdown";
import { InsightsWait } from "@/components/money/MoneyInsights";
import MonthBars from "@/components/money/MonthBars";
import { Trouble } from "@/components/money/parts";
import PeriodControl from "@/components/money/PeriodControl";
import ThemeSwitch from "@/components/money/ThemeSwitch";
import { periodTitle, shortDay, TWO_COLUMNS, useOnline, useScrolled, useStayInView, useWide } from "@/components/money/screen";
import { HowCounted, StillOpenCard, Teams } from "@/components/profit/ProfitCards";
import ProfitHero from "@/components/profit/ProfitHero";
import { useProfitRecords } from "@/hooks/useProfitRecords";
import { useToday } from "@/hooks/useToday";
import { useAuthStore } from "@/store/authStore";
import { formatMoney } from "@/utils/formatters";
import { moneyRouteOf } from "@/utils/moneyApp";
import { currentCycleMonth, currentMonth, defaultPeriodFilter, periodLabel, type PeriodFilter } from "@/utils/periodFilter";
import { computeProfit } from "@/utils/profitAnalytics";
import { costRows, incomeRows, profitBefore, profitCsv, profitMonths, stillOpen } from "@/utils/profitView";
import { downloadText } from "@/utils/salaryPayout";

/**
 * Profit & Loss: what the company earned, what that cost, and what is left (this look 2026-12-23, the same as Income & Expenses).
 *
 * Every figure is `computeProfit`'s, for the days chosen at the top; `utils/profitView` only splits its totals into lines and asks it for
 * other days. The ads the tech team made are shown against their own salary and never added to what came in: the same rupee would be counted
 * twice, once when it was sold and again when it was made.
 */
export default function Profit() {
  const role = useAuthStore((s) => s.user?.role);
  const today = useToday();
  const online = useOnline();
  const { records, trouble, retry } = useProfitRecords();
  const [period, setPeriod] = useState<PeriodFilter>(() => defaultPeriodFilter("cycle"));

  const all = useMemo(() => records && { ...records, todayStr: today }, [records, today]);
  const profit = useMemo(() => all && computeProfit({ ...all, filter: period }), [all, period]);
  const before = useMemo(() => all && profitBefore(all, period, today), [all, period, today]);
  const income = useMemo(() => (all && profit ? incomeRows(all, period, profit) : []), [all, period, profit]);
  const costs = useMemo(() => (all && profit ? costRows(all, period, profit) : []), [all, period, profit]);
  const open = useMemo(() => (all ? stillOpen(all.leads, period) : null), [all, period]);
  const basis = period.monthBasis ?? "calendar";
  const chartEnd = period.mode === "month" ? period.month : basis === "cycle" ? currentCycleMonth() : currentMonth();
  const months = useMemo(() => (all ? profitMonths(all, chartEnd, 6, basis) : []), [all, chartEnd, basis]);

  const page = useRef<HTMLDivElement>(null);
  const totalRef = useRef<HTMLParagraphElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const wide = useWide(page, TWO_COLUMNS);
  const { scrolled, past } = useScrolled(page, totalRef);
  useStayInView(rail, wide && !trouble);

  const net = profit ? Math.round(profit.netProfit * 100) / 100 : 0;
  const since = period.mode === "career" ? (all?.earliestDate ? `Since the first sale, ${shortDay(all.earliestDate)}` : "") : "Nothing to compare with before these days";
  const exportCsv = () => {
    if (profit && open) downloadText(`dts-profit-${periodLabel(period).replace(/[^\w]+/g, "-").toLowerCase()}.csv`, profitCsv({ days: periodLabel(period), income, costs, profit, open }));
  };

  const hero = (
    <ProfitHero profit={profit} before={before ? before.profit.netProfit : null} beforeDays={before ? periodTitle(before.filter, today) : ""} since={since} totalRef={totalRef}
      period={<PeriodControl value={period} onChange={setPeriod} today={today} />} />
  );
  const lines = (
    <div className="mn-pair">
      {profit ? (
        <>
          <Breakdown title="Where it came from" rows={income} total={profit.totalIncome} empty="Nothing came in during these days." />
          <Breakdown title="Where it went" rows={costs} total={profit.totalCost} empty="Nothing was spent in these days."
            foot={<Link className="mn-link mn-getapp" to={moneyRouteOf(role)} data-test="open-money">Open Income &amp; Expenses<ChevronRight size={15} strokeWidth={2.4} aria-hidden="true" /></Link>} />
        </>
      ) : <InsightsWait titles={["Where it came from", "Where it went"]} />}
    </div>
  );
  const chartTitle = `Last 6 ${basis === "cycle" ? "pay months" : "months"}`;
  const chart = !profit ? <InsightsWait titles={[chartTitle]} /> : months.length > 0 && (
    <MonthBars title={chartTitle} series={months} words={{ income: "Came in", expense: "Costs", net: "Left" }} basis={basis} today={today} empty="Nothing is recorded in these months yet." />
  );
  const teams = profit && <Teams profit={profit} />;
  const unfinished = open && <StillOpenCard open={open} />;

  return (
    <div className="mn mn-page mn-profit" ref={page}>
      <header className="mn-head" data-stuck={scrolled || undefined} data-past={past || undefined}>
        <div className="mn-head-titles">
          <h1 className="mn-h1">Profit &amp; Loss</h1>
          <p className="mn-head-mini mn-num" aria-hidden="true"><b>{profit ? formatMoney(net) : ""}</b>{net < 0 ? "Net loss" : "Net profit"}</p>
        </div>
        <div className="mn-actions">
          <button type="button" className="mn-round" onClick={exportCsv} disabled={!profit} aria-label="Download these figures (CSV)" title="Download these figures (CSV)" data-test="profit-csv"><Download size={18} strokeWidth={2.2} aria-hidden="true" /></button>
          <ThemeSwitch />
        </div>
      </header>
      {/* On a phone the bar above is not drawn (the app's own bar has the title), so its two buttons stand here. */}
      <div className="mn-phone-top">
        <button type="button" className="mn-link mn-getapp" onClick={exportCsv} disabled={!profit}><Download size={16} strokeWidth={2.2} aria-hidden="true" />Download</button>
        <ThemeSwitch />
      </div>
      {!online && <p className="mn-offline" role="status" data-test="offline"><CloudOff size={17} strokeWidth={2.2} aria-hidden="true" /><span><b>No internet.</b> {profit ? "These are the figures the app last had." : "The figures open when it is back."}</span></p>}

      {trouble ? (
        <div className="mn-stack">
          <Trouble title="The figures could not be read" text="Some of the records did not come. No profit is shown, because it would be wrong. Check the internet and try again." onRetry={retry} test="profit-trouble" />
        </div>
      ) : wide ? (
        <div className="mn-cols">
          <div className="mn-stack">{hero}{lines}{teams}<HowCounted /></div>
          <div className="mn-stack mn-rail" ref={rail}>{chart}{unfinished}</div>
        </div>
      ) : <div className="mn-stack">{hero}{lines}{chart}{unfinished}{teams}<HowCounted /></div>}
    </div>
  );
}
