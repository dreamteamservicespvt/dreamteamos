import { hasSense } from "@/components/money/feel";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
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

/** A page needs this much for two columns: less, and its rows would wrap. */
export const TWO_COLUMNS = 980;

/** What scrolls the page that `el` lies on. */
export function paneOf(el: HTMLElement): Element | null {
  let pane = el.parentElement;
  while (pane && !(/auto|scroll/.test(getComputedStyle(pane).overflowY) && pane.scrollHeight > pane.clientHeight)) pane = pane.parentElement;
  return pane ?? document.scrollingElement;
}

/** Has the page moved at all (the bar turns to glass), and has the big balance gone under the bar (the bar then says it)? */
export function useScrolled(page: React.RefObject<HTMLElement>, total: React.RefObject<HTMLElement>) {
  const [state, setState] = useState({ scrolled: false, past: false });
  useEffect(() => {
    const pane = page.current?.closest("main");
    if (!pane) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const box = total.current?.getBoundingClientRect();
      const scrolled = pane.scrollTop > 4, past = scrolled && !!box && box.bottom < pane.getBoundingClientRect().top + 64;
      setState((s) => (s.scrolled === scrolled && s.past === past ? s : { scrolled, past }));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(check); };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => { pane.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [page, total]);
  return state;
}

/** A side column taller than the window scrolls until its end shows, then stays: a long activity never leaves an empty space beside it. */
export function useStayInView(column: React.RefObject<HTMLElement>, on: boolean) {
  useLayoutEffect(() => {
    const el = column.current, pane = el?.closest("main");
    if (!on || !el || !pane || typeof ResizeObserver === "undefined") return;
    // Both numbers are from main's padding (24px), where a sticky box is measured from.
    const place = () => { el.style.top = `${Math.min(60, pane.clientHeight - el.offsetHeight - 48)}px`; };
    const watch = new ResizeObserver(place);
    watch.observe(el);
    watch.observe(pane);
    return () => watch.disconnect();
  }, [column, on]);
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

export interface Question {
  title: string;
  text: string;
  action: string;
  /** Nothing is lost by saying yes, so the button is not red. */
  calm?: boolean;
}
export type OpenQuestion = Question & { answer: (yes: boolean) => void };

/** "Are you sure?", asked in one line: `if (!(await ask({ … }))) return;`. `MoneyAlert` draws it. */
export function useQuestion(): { ask: (q: Question) => Promise<boolean>; question: OpenQuestion | null } {
  const [question, setQuestion] = useState<OpenQuestion | null>(null);
  const ask = useCallback((q: Question) => new Promise<boolean>((resolve) => {
    setQuestion({ ...q, answer: (yes) => { resolve(yes); setQuestion(null); } });
  }), []);
  return { ask, question };
}

/** A short tap of the phone when something was done (Android; an iPhone has none for web apps). */
export const buzz = (): void => { if (hasSense("trembles")) try { navigator.vibrate?.(12); } catch { /* not allowed here */ } };

/** Is there internet, as far as the device knows? */
export const useOnline = (): boolean => useSyncExternalStore((tell) => {
  window.addEventListener("online", tell);
  window.addEventListener("offline", tell);
  return () => { window.removeEventListener("online", tell); window.removeEventListener("offline", tell); };
}, () => navigator.onLine !== false);

/** How much of the page an open keyboard covers: a phone does not tell the page, so what stands at the bottom asks for `--mn-kb`. */
export function useKeyboardRoom(): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => document.documentElement.style.setProperty("--mn-kb", `${Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop))}px`);
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
      document.documentElement.style.removeProperty("--mn-kb");
    };
  }, []);
}

/** One press of the phone's back button (or its swipe from the edge), given to the page instead of leaving it. Chrome only. */
interface BackPress { onclose: (() => void) | null; destroy: () => void }
let backIsOff = false;
const backers = new Set<() => void>();
/** While the app is locked, back means what it always does: leave the app. What is open behind the lock must not close unseen. */
export const holdBack = (off: boolean): void => { backIsOff = off; backers.forEach((run) => run()); };

/**
 * Back closes what is open, as in every app on the phone; without this it would leave the whole page, with a half-typed entry on it. Not on
 * a computer, where the same thing listens to Escape, which has its own way here (`onEscape`).
 */
export function useBackCloses(run: () => void, on = true): void {
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  const off = useSyncExternalStore((tell) => { backers.add(tell); return () => { backers.delete(tell); }; }, () => backIsOff);
  useEffect(() => {
    const Press = (window as unknown as { CloseWatcher?: new () => BackPress }).CloseWatcher;
    if (!on || off || !Press || !window.matchMedia?.("(pointer: coarse)").matches) return;
    let press: BackPress | null = null, over = false;
    const wait = () => {
      try { press = new Press(); } catch { return; }
      // Each of them hears one press. A sheet that is saving, or has only gone one step back, waits for the next.
      press.onclose = () => { latest.current(); if (!over) wait(); };
    };
    wait();
    return () => { over = true; press?.destroy(); };
  }, [on, off]);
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

/** "DTS, Nova and Cash". */
export const inWords = (list: string[]): string => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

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
