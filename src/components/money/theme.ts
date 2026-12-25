import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useTheme } from "next-themes";
import { useMedia } from "@/components/money/screen";

/**
 * Light or dark for the money pages only (owner, 2026-12-22: "only this page, apart from the whole OS"). The switch at the top of Income
 * & Expenses, Profit & Loss and the DTS Money app changes these pages and nothing else. Until somebody chooses, they go with the app's
 * own theme; DTS Money, which has none, is light (owner, 2026-12-25), also on a dark phone: it goes with the phone only for who asked for
 * "Automatic".
 *
 * The stylesheet reads `data-mn` on <html> and not on the page: sheets, menus and messages are drawn outside the page. It is never taken
 * away again, because a message can still be on the screen when the page has been left.
 */
export type MoneyTheme = "light" | "dark";
/** "auto" = with DTS-OS, or with the phone. Kept as a word: nothing kept means nobody has chosen. */
export type MoneyLook = MoneyTheme | "auto";

/** `money.html` reads the same key before anything is drawn. */
const KEY = "dts.money.theme";
const stored = (): MoneyLook | null => {
  try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" || v === "auto" ? v : null; } catch { return null; }
};

let choice = stored();
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((run) => run());
/** Chosen in another tab, it changes here too. */
const fromOutside = (e: StorageEvent) => { if (e.key === KEY || e.key === null) { choice = stored(); tell(); } };

function watch(run: () => void) {
  if (watchers.size === 0) { choice = stored(); window.addEventListener("storage", fromOutside); }
  watchers.add(run);
  return () => {
    watchers.delete(run);
    if (watchers.size === 0) window.removeEventListener("storage", fromOutside);
  };
}

/** One look melts into the other. Without it (an older browser, or somebody who asked for less motion) it simply changes. */
function softly(change: () => void) {
  const page = document as Document & { startViewTransition?: (run: () => void) => unknown };
  if (!page.startViewTransition || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) change();
  else page.startViewTransition(() => flushSync(change));
}

export function useMoneyTheme() {
  /** What was chosen here; null = nobody has chosen yet. */
  const own = useSyncExternalStore(watch, () => choice);
  const { resolvedTheme } = useTheme();
  const phoneIsDark = useMedia("(prefers-color-scheme: dark)");
  const around: MoneyTheme = resolvedTheme ? (resolvedTheme === "light" ? "light" : "dark") : own === "auto" && phoneIsDark ? "dark" : "light";
  const theme = own === "light" || own === "dark" ? own : around;
  useLayoutEffect(() => { document.documentElement.dataset.mn = theme; }, [theme]);

  const setTheme = useCallback((next: MoneyLook) => softly(() => {
    choice = next;
    try { localStorage.setItem(KEY, next); } catch { /* private mode: until the page is closed */ }
    tell();
  }), []);
  return { theme, own, setTheme };
}

// ── The strip behind the phone's clock ──
const strip = () => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
let under = "", over = "";
/** It has the colour of the page … */
export function pageUnderClock(colour: string): void {
  under = colour;
  if (!over) strip()?.setAttribute("content", colour);
}
/** … or of what covers the page up to its top edge, for as long as that is there. "" = nothing does. */
export function useOverClock(colour: string): void {
  useEffect(() => {
    const el = strip();
    if (!colour || !el) return;
    under ||= el.content; // inside DTS-OS nobody says it: the colour its own page has
    over = colour;
    el.content = colour;
    return () => { over = ""; el.content = under; };
  }, [colour]);
}
