/**
 * ── What somebody asked to be reminded of (2026-12-23) ──
 *
 * "20th na GST gurthu cheyyi": Nidhi notes it. It is kept in the person's own `notification_state` document (`moneyNews.BELL`), which nobody else can
 * open. On its day it stands on the page until it is done or put off, and the phone is told once (`api/money`). Pure: read by the server too.
 */
export interface Reminder {
  what: string;
  /** yyyy-MM-dd. */
  date: string;
  /** When it was noted, in ms. */
  at: number;
  /** The day the phone was told of it. */
  told?: string;
}
export interface KeptReminder extends Reminder { id: string }

/** The nearest first. */
export function remindersIn(bell: { moneyReminders?: unknown } | undefined | null): KeptReminder[] {
  const all = bell?.moneyReminders;
  if (!all || typeof all !== "object") return [];
  return Object.entries(all as Record<string, Partial<Reminder> | null>)
    .flatMap(([id, r]): KeptReminder[] => (r && typeof r.what === "string" && r.what.trim() && typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date)
      ? [{ id, what: r.what.trim(), date: r.date, at: typeof r.at === "number" ? r.at : 0, ...(r.told ? { told: r.told } : {}) }] : []))
    .sort((a, b) => (a.date === b.date ? a.at - b.at : a.date < b.date ? -1 : 1));
}

export const isDue = (r: Pick<Reminder, "date">, today: string): boolean => r.date <= today;

/** What the phone still has to say: those whose day has come and that it was not told of. */
export const toTell = (all: KeptReminder[], today: string): KeptReminder[] => all.filter((r) => isDue(r, today) && !r.told);
