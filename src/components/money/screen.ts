import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { format } from "date-fns";
import { periodBounds, type PeriodFilter } from "@/utils/periodFilter";

/** What the money screen's pieces share that draws nothing: how wide is it, where was the keyboard, how is a figure or a day written. */

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const check = () => setOn(m.matches);
    check();
    m.addEventListener("change", check);
    return () => m.removeEventListener("change", check);
  }, [query]);
  return on;
}

/**
 * Is the element at least this wide? The page asks itself, not the window: the app's sidebar opens and closes beside it, so
 * one window width gives two different page widths. Measured before the first paint, so the layout never jumps.
 */
export function useWide(ref: React.RefObject<HTMLElement>, min: number): boolean {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setWide(el.offsetWidth >= min);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, min]);
  return wide;
}

/** Where the keyboard was when each open sheet or alert was opened, the latest last. */
const cameFrom: HTMLElement[] = [];

/**
 * Hands the keyboard back when a sheet or an alert has gone, so Tab goes on from there and not from the top of the page. A sheet
 * opened from another one ("Edit" in the details) goes back past it, to the row: the button it came from is gone by then.
 */
export function useGiveFocusBack(): (e: Event) => void {
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (at instanceof HTMLElement && at !== document.body) cameFrom.push(at);
  }, []);
  return (e) => {
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) return; // already somewhere else
    let to = cameFrom.pop();
    while (to && (!to.isConnected || to.closest("[inert]"))) to = cameFrom.pop();
    to?.focus({ preventScroll: true });
  };
}

/**
 * Escape, for a sheet, an alert or a menu. Radix gives the key to the newest layer only, and the word after saving ("Expense
 * added") is a layer too: for the five seconds it shows, the first Escape would close that and nothing else.
 */
export const onEscape = (run: () => void) => (e: React.KeyboardEvent) => {
  if (e.key !== "Escape" || e.defaultPrevented) return; // prevented: Radix has already done it
  e.preventDefault();
  run();
};

/** Where a finger was and when, from the moment it touched: one pull's own events. */
export type Trail = { at: number; pos: number }[];

/**
 * How fast the finger was going as it lifted, in px per ms, over its last tenth of a second. Not from its last two events: the very
 * last one is often a hair's breadth, and a flick would be missed. And a finger that came to rest first throws nothing.
 */
export function liftSpeed(trail: Trail, at: number): number {
  let from = trail[0];
  for (const p of trail) if (at - p.at >= 100) from = p;
  return from ? (trail[trail.length - 1].pos - from.pos) / Math.max(1, at - from.at) : 0;
}

export interface Question { title: string; text: string; action: string }
export type OpenQuestion = Question & { answer: (yes: boolean) => void };

/** "Are you sure?", asked in one line: `if (!(await ask({ … }))) return;`. `MoneyAlert` draws it. */
export function useQuestion(): { ask: (q: Question) => Promise<boolean>; question: OpenQuestion | null } {
  const [question, setQuestion] = useState<OpenQuestion | null>(null);
  const ask = useCallback((q: Question) => new Promise<boolean>((resolve) => {
    setQuestion({ ...q, answer: (yes) => { resolve(yes); setQuestion(null); } });
  }), []);
  return { ask, question };
}

/**
 * How wide a figure is, in ems, so the stylesheet can set it as big as its box allows (`--ems`): another lakh never runs off
 * the card, on any screen. A comma is under half a digit; `paise` is the size of the paise beside the rupees.
 */
export const emsOf = (text: string, paise = 1): number => {
  const width = (part: string) => [...part].reduce((sum, c) => sum + (c === "," || c === "." ? 0.27 : 0.62), 0);
  const point = text.indexOf(".");
  return point < 0 ? width(text) : width(text.slice(0, point)) + width(text.slice(point)) * paise;
};
export const fitVars = (ems: number): React.CSSProperties => ({ "--ems": Math.max(1, ems).toFixed(2) }) as React.CSSProperties;

/** A share in whole percents. "0%" and "100%" are said only when it is exactly that: next to other rows they would be wrong. */
export const shareText = (pct: number): string => (pct > 0 && pct < 1 ? "under 1%" : pct > 99 && pct < 100 ? "over 99%" : `${Math.round(pct)}%`);

/** "12 Dec"; the year is added only when it is not this one, so a mistyped year is seen too. */
export const shortDay = (day: string, thisYear = format(new Date(), "yyyy")): string => {
  const d = new Date(`${day}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "Pick a day" : format(d, day.startsWith(thisYear) ? "d MMM" : "d MMM yyyy");
};

/**
 * "10 Dec – 9 Jan". A year is said only when it is not this one, for each end on its own: a year ago the same pay month was called
 * the same. The running one says none, also with New Year inside it.
 */
export function periodTitle(value: PeriodFilter, today: string): string {
  const bounds = periodBounds(value);
  if (!bounds) return "All time";
  const { from, to } = bounds, year = today.slice(0, 4), fromYear = from.slice(0, 4), toYear = to.slice(0, 4);
  if (from === to) return shortDay(from, year);
  const running = value.mode === "month" && from <= today && today <= to;
  return `${shortDay(from, running || fromYear === toYear ? fromYear : year)} – ${shortDay(to, running ? toYear : year)}`;
}

/** "125000" → "1,25,000" as it is typed; the paise are left exactly as written. */
export const groupDigits = (raw: string): string => {
  const minus = raw.startsWith("-") ? "\u2212" : "";
  const [whole = "", ...rest] = raw.replace(/^-/, "").split(".");
  const grouped = whole.length > 3 ? `${whole.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",")},${whole.slice(-3)}` : whole;
  return minus + grouped + (rest.length ? `.${rest.join("")}` : "");
};

/** Digits and one point only, at most two paise digits; a leading minus when an overdraft is allowed. */
export const cleanAmount = (typed: string, allowMinus = false): string => {
  const minus = allowMinus && /^\s*[-\u2212]/.test(typed) ? "-" : "";
  const [whole, ...rest] = typed.replace(/[^\d.]/g, "").split(".");
  return minus + whole.replace(/^0+(?=\d)/, "") + (rest.length ? `.${rest.join("").slice(0, 2)}` : "");
};
