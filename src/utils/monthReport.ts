/**
 * One person's month in Daily Operations (2026-12-30, `orders-work.md` §9.29): what was planned each day, what was
 * completed, and which days were holidays. Pure; drawn by `MonthReport` and `monthReportArt`.
 */
import { usableItems, type DailyOpsItem } from "@/utils/dailyOps";
import { addDay, isSunday, mondayOf } from "@/utils/dailyStreak";

/** `before` = earlier than the person's first day in Daily Operations; `none` = a working day with no plan. */
export type ReportKind = "worked" | "holiday" | "sunday" | "leave" | "none" | "ahead" | "before";

export interface ReportDay {
  date: string; kind: ReportKind;
  /** The holiday's name, also on a holiday somebody worked. */
  holiday: string | null;
  items: DailyOpsItem[]; done: number; total: number; reported: boolean; kept: boolean; removed: string[];
}
export interface MonthReport {
  month: string; days: ReportDay[];
  planned: number; works: number; completed: number; percent: number; kept: number; missed: number;
}
export interface SourceDay { date: string; items: DailyOpsItem[]; reportSubmittedAt?: unknown; removed?: string[] }

export const monthDays = (month: string): string[] => {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
};

export const shiftMonth = (month: string, n: number): string => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** The month as weeks from Monday; null where another month's day would stand. */
export function monthGrid(month: string): (string | null)[] {
  const days = monthDays(month);
  const lead = Math.round((Date.parse(days[0]) - Date.parse(mondayOf(days[0]))) / 86_400_000);
  const cells: (string | null)[] = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function buildMonthReport(month: string, source: readonly SourceDay[], today: string, holidays: ReadonlyMap<string, string>, streak: { days: Record<string, number>; off: string[] } | null): MonthReport {
  const byDate = new Map(source.map((d) => [d.date, d]));
  const first = source.filter((d) => usableItems(d.items).length).reduce((a, d) => (d.date < a ? d.date : a), "9999");
  const days = monthDays(month).map((date): ReportDay => {
    const d = byDate.get(date);
    const items = d ? usableItems(d.items) : [];
    const holiday = holidays.get(date) ?? null;
    const kind: ReportKind = items.length ? "worked" : holiday !== null ? "holiday" : isSunday(date) ? "sunday" : streak?.off.includes(date) ? "leave"
      : date >= today ? "ahead" : date < first ? "before" : "none";
    return { date, kind, holiday, items, done: items.filter((i) => i.status === "done").length, total: items.length, reported: !!d?.reportSubmittedAt, kept: !!streak && date in streak.days, removed: d?.removed || [] };
  });
  const worked = days.filter((d) => d.kind === "worked");
  const works = worked.reduce((n, d) => n + d.total, 0);
  const completed = worked.reduce((n, d) => n + d.done, 0);
  return { month, days, planned: worked.length, works, completed, percent: works ? Math.round((completed / works) * 100) : 0, kept: days.filter((d) => d.kept).length, missed: days.filter((d) => d.kind === "none").length };
}

/** The next announced holidays, today included. */
export const nextHolidays = (holidays: ReadonlyMap<string, string>, today: string, n = 4): { date: string; label: string }[] =>
  [...holidays].filter(([d]) => d >= today).sort(([a], [b]) => a.localeCompare(b)).slice(0, n).map(([date, label]) => ({ date, label }));

/** How far ahead holidays are read. */
export const holidaysUntil = (today: string): string => addDay(today, 200);

export const KIND_WORDS: Record<Exclude<ReportKind, "worked">, string> = {
  holiday: "Holiday", sunday: "Sunday", leave: "On leave", none: "No plan written", ahead: "Still to come", before: "Before the first plan",
};
export const statusWords = (i: DailyOpsItem): string => (i.status === "done" ? "Completed" : i.status === "not_done" ? "Not completed" : "Not reported");
/** The remark; for a work left, with what became of the reason. */
export const remarkWords = (i: DailyOpsItem): string => `${i.remark || ""}${i.remark && i.reasonMark ? { genuine: " (genuine reason)", not_genuine: " (reason not genuine)", waiting: " (reason being verified)" }[i.reasonMark] : ""}`;
