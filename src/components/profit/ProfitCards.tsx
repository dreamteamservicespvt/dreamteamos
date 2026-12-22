import { Clock, Equal, HandCoins, TrendingDown, TrendingUp } from "lucide-react";
import { Rupees } from "@/components/money/parts";
import { emsOf, fitVars } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { ProfitBreakdown } from "@/utils/profitAnalytics";
import { teamMark, type StillOpen, type TeamMark } from "@/utils/profitView";

const MARKS: Record<TeamMark, { word: string; icon: typeof Equal }> = {
  good: { word: "Good", icon: TrendingUp }, even: { word: "Just enough", icon: Equal }, low: { word: "Low", icon: TrendingDown },
};
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : more}`;

function Line({ name, note, value, minus }: { name: string; note?: string; value: number; minus?: boolean }) {
  return (
    <li className="mn-line">
      <span className="mn-line-name"><span>{name}</span>{note && <small>{note}</small>}</span>
      <span className="mn-line-val mn-num"><Rupees value={minus ? -value : value} /></span>
    </li>
  );
}

/** What one team brings for every rupee it costs. `ratio` is in percent, as `computeProfit` gives it; null when the team cost nothing. */
function Team({ title, ratio, say, none, children, note, test }: { title: string; ratio: number | null; say: string; none: string; children: React.ReactNode; note?: string; test: string }) {
  const mark = ratio === null ? null : MARKS[teamMark(ratio)], Icon = mark?.icon ?? Equal;
  const each = (ratio ?? 0) / 100;
  return (
    <section className="mn-panel mn-card" data-test={test}>
      <div className="mn-card-head"><h3>{title}</h3>{mark && <span className="mn-mark" data-mark={teamMark(ratio!)}><Icon size={14} strokeWidth={2.6} aria-hidden="true" />{mark.word}</span>}</div>
      {ratio === null ? <p className="mn-team-say" style={{ marginTop: 6 }}>{none}</p> : (
        <>
          <p className="mn-team-fig mn-num" style={fitVars(emsOf(formatMoney(each)))}><Rupees value={each} /></p>
          <p className="mn-team-say">{say}</p>
        </>
      )}
      <ul className="mn-lines">{children}</ul>
      {note && <p className="mn-team-note">{note}</p>}
    </section>
  );
}

export function Teams({ profit }: { profit: ProfitBreakdown }) {
  return (
    <div className="mn-pair">
      <Team title="Sales team" test="team-sales" ratio={profit.salesRevenueRatio} say="sold for every ₹1 the team cost" none="The team cost nothing in these days.">
        <Line name="Sold" note={many(profit.salesCount, "approved sale")} value={profit.salesRevenue} />
        <Line name="Salaries" value={profit.salesSalary} minus />
        <Line name="Incentives" value={profit.salesCommission} minus />
      </Team>
      <Team title="Tech team" test="team-tech" ratio={profit.techRevenueRatio} say="of ads made for every ₹1 of salary" none="No salary fell in these days."
        note="Ads made are the work behind the sales, so they are not added to what came in.">
        <Line name="Ads made" note={many(profit.techVideosDelivered, "job")} value={profit.techDeliveredValue} />
        <Line name="Salaries" value={profit.techSalary} minus />
      </Team>
    </div>
  );
}

/** Sales of these days that are not finished. Nothing at all when every one is. */
export function StillOpenCard({ open }: { open: StillOpen }) {
  const rows = [
    { key: "awaiting", name: "Waiting for approval", note: `${many(open.awaitingCount, "sale")}, not counted yet`, value: open.awaiting, on: open.awaitingCount > 0, icon: Clock, hue: "#AF7800" },
    { key: "collect", name: "Still to collect", note: `${many(open.toCollectCount, "sale")}, counted in full above`, value: open.toCollect, on: open.toCollectCount > 0, icon: HandCoins, hue: "#0D8BBE" },
  ].filter((r) => r.on);
  if (rows.length === 0) return null;
  return (
    <section className="mn-panel mn-card" data-test="still-open">
      <div className="mn-card-head"><h3>Still open</h3></div>
      <ul className="mn-lines" style={{ marginTop: 8 }}>
        {rows.map(({ key, name, note, value, icon: Icon, hue }) => (
          <li className="mn-line" key={key}>
            <span className="mn-tile is-small" style={{ "--hue": hue } as React.CSSProperties} aria-hidden="true"><Icon size={16} /></span>
            <span className="mn-line-name"><span>{name}</span><small>{note}</small></span>
            <span className="mn-line-val mn-num"><Rupees value={value} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const HowCounted = () => (
  <p className="mn-fine" data-test="how-counted">
    <b>How this is counted.</b> A sale counts in full on the day it was made, once it is approved. A salary that is paid counts as it was paid; one not
    paid yet counts only for the days gone by. Incentives count on the money collected, once the member has reached 75% of the target.
  </p>
);
