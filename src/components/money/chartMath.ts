import { shortDay } from "@/components/money/screen";
import { dayHeading, type BalancePoint } from "@/utils/moneyAccounts";

/**
 * A soft line through every point that never rises above or falls below its neighbours on the way (a monotone cubic): it looks
 * calm, and still never draws a balance nobody held.
 */
export function softLine(points: { x: number; y: number }[]): string {
  const at = (p: { x: number; y: number }) => `${p.x.toFixed(3)} ${p.y.toFixed(2)}`;
  const rise = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x || 1));
  const slope = points.map((_, i) => {
    const before = rise[i - 1] ?? rise[i] ?? 0, after = rise[i] ?? before;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points.slice(1).reduce((path, p, i) => {
    const from = points[i], third = (p.x - from.x) / 3;
    return `${path}C${at({ x: from.x + third, y: from.y + third * slope[i] })} ${at({ x: p.x - third, y: p.y - third * slope[i + 1] })} ${at(p)}`;
  }, `M${at(points[0])}`);
}

/** What a point on the balance line is called: as that day is in the activity. The first is what was held before that day's money moved. */
export const dayName = (points: BalancePoint[], i: number, today: string): string => (i === 0 ? `Start of ${shortDay(points[0].date)}` : dayHeading(points[i].date, today));

/** The words under the two ends of the line. One day alone (the first day of the count, or one picked) would be the same date twice. */
export function axisEnds(points: BalancePoint[], today: string): [string, string] {
  const from = points[0].date, to = points[points.length - 1].date;
  if (from === to) return ["Start of day", to === today ? "Now" : "End of day"];
  return [shortDay(from), to === today ? "Today" : shortDay(to)];
}

/** A round figure at or just above the tallest bar, close enough that the bars fill the chart. Half of each is round too: it labels the middle line. */
export function niceTop(max: number): number {
  if (max <= 0) return 0;
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map((n) => n * unit).find((n) => n >= max) ?? 10 * unit;
}
