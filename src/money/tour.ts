import { useCallback, useEffect, useMemo, useState } from "react";
import { kept, passing } from "@/money/device";

/**
 * ── The first time on this phone (owner, 2026-12-23: "app lo first time onboarding pettu") ──
 *
 * Nidhi receives the person: who she is and the three ways to tell her something, then the login, the lock, the notifications, her voice and the
 * microphone, one screen with one button each; for a book that has not begun the first balances (`StartSheet`); and on the page itself the first entry,
 * where she only points. What this phone has already is not asked again, so somebody who has used the app for a while meets her, chooses a voice, and is
 * back in the book.
 *
 * This file is the small part that every opening needs: is there a welcome to give, and how far is it? What is seen and heard is `Welcome.tsx`, fetched only
 * for it. Without it (no internet) the app opens as it always did, and she receives them the next time.
 */

/** Her screens in their order. `hello`: before the first tap; `hi`: she greets; `start`: what the bank and the cash box hold, asked once in the life of a book. */
export type TourStep = "hello" | "hi" | "sign" | "lock" | "news" | "voice" | "start";
/** The ones that set something up: what the bar at the top counts. */
export const TOUR_STEPS: TourStep[] = ["sign", "lock", "news", "voice"];

/** `hello` → `steps` (greeted, the screens) → `page` (on the page she points at the next thing) → `over`. */
type Phase = "hello" | "steps" | "page" | "over";
const KEY = "dts.money.welcomed", BEGUN = "dts.money.tour", TOLD = "dts.money.told";
const phaseNow = (): Phase => { const had = kept.get(KEY); return had === "page" ? "page" : had ? "over" : passing.get(BEGUN) ? "steps" : "hello"; };

export interface Tour {
  phase: Phase;
  /** She has greeted: on to the first thing that is not set up yet. */
  begin: () => void;
  /** The screens are done: the page. */
  toPage: () => void;
  /** "Not now": the page, where she shows her place and says nothing aloud. */
  later: () => void;
  /** Everything was shown. */
  end: () => void;
  /** Once more from the start, out of the settings. */
  again: () => void;
  /** How often that was asked for since the app was opened. */
  asked: number;
}

/**
 * What she says on the page is heard once on this phone; after that it is there to be read. (It came after every unlock and every opening, in the middle of
 * a meeting too.) True: now is the time.
 */
export function firstTime(line: string): boolean {
  const told = (kept.get(TOLD) ?? "").split(",").filter(Boolean);
  if (told.includes(line) || told.includes("all")) return false;
  kept.set(TOLD, [...told, line].join(","));
  return true;
}

export function useTour(): Tour {
  const [phase, setPhase] = useState(phaseNow);
  const [asked, setAsked] = useState(0);
  const begin = useCallback(() => { passing.set(BEGUN, "1"); setPhase("steps"); }, []);
  const toPage = useCallback(() => { kept.set(KEY, "page"); setPhase("page"); }, []);
  const later = useCallback(() => { kept.set(TOLD, "all"); toPage(); }, [toPage]);
  const end = useCallback(() => { kept.set(KEY, "1"); setPhase("over"); }, []);
  const again = useCallback(() => { kept.set(KEY, null); kept.set(TOLD, null); passing.set(BEGUN, null); setPhase("hello"); setAsked((n) => n + 1); }, []);
  return useMemo(() => ({ phase, begin, toPage, later, end, again, asked }), [phase, begin, toPage, later, end, again, asked]);
}

export type TourPart = typeof import("./Welcome");
/** Slower than this, and the app goes on without her. */
const PATIENCE_MS = 7000;

/** Her screens: on their way (null), here, or not to be had this time ("gone"). */
export function useTourPart(on: boolean, asked: number): TourPart | "gone" | null {
  const [part, setPart] = useState<TourPart | "gone" | null>(null);
  useEffect(() => { if (asked) setPart((p) => (p === "gone" ? null : p)); }, [asked]);
  useEffect(() => {
    if (!on || part) return;
    const late = setTimeout(() => setPart("gone"), PATIENCE_MS);
    let left = false;
    import("./Welcome").then((came) => { if (!left) setPart(came); }, () => { if (!left) setPart("gone"); });
    return () => { left = true; clearTimeout(late); };
  }, [on, part]);
  return part;
}

// ── Where she stands now: every guided screen says it for as long as it is there (`Gate`), and she stays while the screens under her change (`Welcome.Host`) ──
let at: TourStep | null = null;
const watchers = new Set<() => void>();
const move = (to: TourStep | null) => { at = to; watchers.forEach((w) => w()); };
export const stepNow = (): TourStep | null => at;
export const watchStep = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
export const standAt = (step: TourStep) => { move(step); return () => { if (at === step) move(null); }; };
