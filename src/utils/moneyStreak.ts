import { addDays, format } from "date-fns";
import type { LedgerLine } from "@/utils/moneyAccounts";

/**
 * ── "Written down 5 days in a row" (2026-12-25, owner: "satisfying") ──
 *
 * A quiet pat on the back for a book that is kept, never a scolding. A day counts when somebody wrote something down for it by hand (sales and
 * salaries come by themselves and say nothing about it). Today with nothing in it yet is still open, and a Sunday without an entry is a Sunday.
 */
export interface WrittenDay { date: string; state: "written" | "open" | "rest" | "none" }
export interface Streak { days: number; /** The last seven days, today last. */ week: WrittenDay[] }

const dayFrom = (date: string, by: number): string => format(addDays(new Date(`${date}T12:00:00`), by), "yyyy-MM-dd");
const isSunday = (date: string): boolean => new Date(`${date}T12:00:00`).getDay() === 0;
/** Nobody reads further back than this. */
const MOST = 400;

export function writtenStreak(lines: Pick<LedgerLine, "date" | "entry" | "transfer">[], today: string): Streak {
  const written = new Set(lines.filter((l) => l.entry || l.transfer).map((l) => l.date));
  const stateOf = (date: string): WrittenDay["state"] => (written.has(date) ? "written" : date === today ? "open" : isSunday(date) ? "rest" : "none");
  let days = 0;
  for (let back = 0; back < MOST; back++) {
    const state = stateOf(dayFrom(today, -back));
    if (state === "none") break;
    if (state === "written") days++;
  }
  return { days, week: Array.from({ length: 7 }, (_, i) => { const date = dayFrom(today, i - 6); return { date, state: stateOf(date) }; }) };
}
