/**
 * Serial numbers and "copy from – to" on the WhatsApp page (owner, 2026-12-31): she copies 1 to 200, writes to them from her
 * own WhatsApp, then 201 to 400. Nothing here goes through the company's number, so the daily limit has no part in it.
 *
 * Number 1 is the oldest. A client's number comes from the FIRST purchase, so a new sale never moves the others.
 * No React, no Firestore.
 */
export type WaListName = "clients" | "leads";
export interface WaRangePerson { phone: string; name: string; stopped: boolean }
export interface WaCopy { list: WaListName; from: number; to: number; count: number; atMs: number }
/** `log`: the newest first. `phones`: number → when it was last copied. */
export interface WaCopies { log: WaCopy[]; phones: Record<string, number> }

/** What she works through at a time. */
export const RANGE_STEP = 200;

/** The next numbers to copy: from the first one never copied. All copied = from 1 again. */
export function nextRange(people: readonly WaRangePerson[], copied: Record<string, number>): { from: number; to: number } {
  const first = people.findIndex((p) => !p.stopped && !copied[p.phone]);
  const from = Math.max(0, first) + 1;
  return { from, to: Math.min(people.length, from + RANGE_STEP - 1) };
}

/** The people of a range. Those who asked for no more offers are left out and counted. */
export function pickRange(people: readonly WaRangePerson[], from: number, to: number, copied: Record<string, number>) {
  const ok = Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from && to <= people.length;
  const all = ok ? people.slice(from - 1, to) : [];
  const list = all.filter((p) => !p.stopped);
  return { ok, list, stopped: all.length - list.length, before: list.filter((p) => copied[p.phone]).length };
}

export const rangeText = (list: readonly WaRangePerson[], names: boolean): string =>
  list.map((p) => (names && p.name ? `${p.name} - +${p.phone}` : `+${p.phone}`)).join("\n");
