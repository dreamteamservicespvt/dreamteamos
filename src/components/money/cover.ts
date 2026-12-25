import { createContext, useCallback, useContext, useSyncExternalStore } from "react";

/**
 * ── The amounts covered (2026-12-25) ── the eye beside the total, as in a bank's app: the book is opened in a shop, on a bus, beside a client. Every figure ON
 * THE PAGE becomes "₹••••", the same width for ten rupees and ten lakhs; what somebody opens on purpose (an entry, the form, a tool) still shows its own. It stays
 * as it was left, on this phone.
 */
const KEY = "dts.money.covered";
const kept = (): boolean => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };

let covered = kept();
const watchers = new Set<() => void>();
export const setCovered = (on: boolean): void => {
  covered = on;
  try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* private mode: until the app is closed */ }
  watchers.forEach((run) => run());
};
export const useCovered = (): boolean => useSyncExternalStore((run) => { watchers.add(run); return () => { watchers.delete(run); }; }, () => covered);

export const DOTS = "\u2022\u2022\u2022\u2022";
/** Every amount in a text, also inside a sentence, with its sign: a balance below zero says something too. */
export const coverText = (text: string): string => text.replace(/[+\u2212-]?\u20b9\s?\d(?:[\d,.]*\d)?(?:(?:k|L|Cr)\b)?/g, `\u20b9${DOTS}`);

/** Whether the figures around here are covered: the page says so for what lies on it, never for a sheet. */
export const Cover = createContext(false);
/** What is written, as it may be shown here. */
export function useCover(): (text: string) => string {
  const on = useContext(Cover);
  return useCallback((text: string) => (on ? coverText(text) : text), [on]);
}
