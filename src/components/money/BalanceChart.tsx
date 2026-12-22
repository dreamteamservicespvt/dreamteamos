import { useId, useMemo, useRef } from "react";
import { formatMoney } from "@/utils/formatters";
import { dayName, softLine } from "@/components/money/chartMath";
import { shortDay } from "@/components/money/screen";
import type { BalancePoint } from "@/utils/moneyAccounts";

/**
 * The balance, day by day. Point at it, drag a finger along it or use the arrow keys: the big figure above becomes that day's
 * balance (`onActive`), so there is no tooltip to chase and nothing covers the line.
 *
 * The scale runs from the lowest to the highest balance shown, not from zero: the question here is how the balance moved,
 * and the exact amounts are read above. The line's colour says up or down since the first point; the signed change is
 * written beside it, so the colour is never alone.
 */

export default function BalanceChart({ points, active, onActive, today }: {
  points: BalancePoint[]; active: number | null; onActive: (index: number | null) => void; today: string;
}) {
  const fill = `mn-area-${useId().replace(/:/g, "")}`;
  const plot = useRef<HTMLDivElement>(null);
  const last = points.length - 1;

  const { line, area, at, still } = useMemo(() => {
    let low = Infinity, high = -Infinity;
    for (const p of points) { low = Math.min(low, p.balance); high = Math.max(high, p.balance); }
    const spread = high - low;
    const at = (i: number) => ({ x: last ? (i / last) * 100 : 0, y: spread ? 8 + (1 - (points[i].balance - low) / spread) * 80 : 50 });
    const line = softLine(points.map((_, i) => at(i)));
    return { line, area: `${line}L100 100L0 100Z`, at, still: spread === 0 };
  }, [points, last]);

  const change = points[last].balance - points[0].balance;
  const tone = change > 0 ? "up" : change < 0 ? "down" : "flat";
  const end = at(last);
  const spot = active === null ? null : at(active);

  const point = (e: React.PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box?.width) return;
    onActive(Math.min(last, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * last))));
  };
  const leave = () => onActive(null);
  const onKey = (e: React.KeyboardEvent) => {
    const now = active ?? last;
    const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, PageDown: now - 7, PageUp: now + 7, Home: 0, End: last }[e.key];
    if (e.key === "Escape" && active !== null) { onActive(null); return; }
    if (to === undefined) return;
    e.preventDefault();
    onActive(Math.min(last, Math.max(0, to)));
  };

  return (
    <div data-test="balance-chart">
      <div className="mn-chart" data-tone={tone} tabIndex={0} role="slider" aria-label="Balance day by day" aria-valuemin={0} aria-valuemax={last} aria-valuenow={active ?? last}
        aria-valuetext={`${dayName(points, active ?? last, today)}: ${formatMoney(points[active ?? last].balance)}`}
        onPointerDown={(e) => { if (e.pointerType !== "mouse") point(e); }} onPointerMove={point} onPointerLeave={leave} onPointerUp={(e) => { if (e.pointerType !== "mouse") leave(); }} onPointerCancel={leave}
        onKeyDown={onKey} onBlur={leave}>
        {/* A new line draws itself in; the key is what makes it new (another account, another period). */}
        <div className="mn-chart-plot" ref={plot} key={`${points[0].date}${last}`}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--mark)" stopOpacity=".2" /><stop offset="1" stopColor="var(--mark)" stopOpacity="0" /></linearGradient></defs>
            {/* A balance that never moved is one quiet line: filled in, it is a grey slab. */}
            {!still && <path d={area} fill={`url(#${fill})`} />}
            <path d={line} fill="none" stroke="var(--mark)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          {spot
            ? <><i className="mn-chart-rest" style={{ left: `${spot.x}%` }} /><i className="mn-chart-hair" style={{ left: `${spot.x}%` }} /><i className="mn-dot is-big" style={{ left: `${spot.x}%`, top: `${spot.y}%` }} /></>
            : <i className="mn-dot" style={{ left: `${end.x}%`, top: `${end.y}%` }} />}
        </div>
      </div>
      <div className="mn-axis" aria-hidden="true"><span>{shortDay(points[0].date)}</span><span>{points[last].date === today ? "Today" : shortDay(points[last].date)}</span></div>
    </div>
  );
}
