import { format, intervalToDuration } from "date-fns";

/**
 * When did this person join, and how long have they been with us? (owner, 2026-12-29: "when each person joined must
 * be clear" on every member card.)
 *
 * ── Two sources, and the screen says which ──
 * The joining date an admin set in the HR record is the real one. Many members have none, so the day their login was
 * made stands in for it, and is called that ("login made"), never passed off as a confirmed joining date.
 */

export interface Joined {
  /** `yyyy-MM-dd` */
  day: string;
  source: "hr" | "account";
}

/** The local `yyyy-MM-dd` of a Firestore timestamp in any of the shapes the app meets; undefined when there is none. */
export function dayOfStamp(stamp: unknown): string | undefined {
  const t = stamp as { toMillis?: () => number; toDate?: () => Date; seconds?: number } | null | undefined;
  if (!t) return undefined;
  const ms = typeof t.toMillis === "function" ? t.toMillis()
    : typeof t.toDate === "function" ? t.toDate().getTime()
    : typeof t.seconds === "number" ? t.seconds * 1000
    : NaN;
  return Number.isFinite(ms) ? format(new Date(ms), "yyyy-MM-dd") : undefined;
}

/** A real calendar day in a believable year: "2026-02-31" and "0206-05-01" are typing mistakes, not dates. */
function isRealDay(day: unknown): day is string {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return y >= 2000 && y <= 2100 && date.getMonth() === m - 1 && date.getDate() === d;
}

export function joinedOf(
  member: { createdAt?: unknown } | null | undefined,
  profile?: { joiningDate?: string | null } | null,
): Joined | null {
  if (isRealDay(profile?.joiningDate)) return { day: profile!.joiningDate as string, source: "hr" };
  const made = dayOfStamp(member?.createdAt);
  return made ? { day: made, source: "account" } : null;
}

export const dayLabelOf = (day: string): string => format(new Date(`${day}T00:00:00`), "d MMM yyyy");

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "4 months 17 days", "1 year 1 month 25 days", "today"; a day still to come gives "" (the line says "Joins" instead). */
export function tenureText(day: string, today: string): string {
  if (day > today) return "";
  if (day === today) return "today";
  const { years = 0, months = 0, days = 0 } = intervalToDuration({
    start: new Date(`${day}T00:00:00`), end: new Date(`${today}T00:00:00`),
  });
  return [years ? count(years, "year") : "", months ? count(months, "month") : "", days ? count(days, "day") : ""]
    .filter(Boolean).join(" ");
}
