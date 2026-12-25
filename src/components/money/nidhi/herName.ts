import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isQuiet } from "@/components/money/nidhi/say";
import type { EarState } from "@/services/nidhi/wake";
import { HER_NAME, cleanHerName } from "@/utils/nidhi";

/**
 * What she is called on this phone, and whether she listens for it ("Hey Nidhi", 2026-12-23; the owner: "let me give her a name, and when I say Hey and that
 * name she must wake up"). Small, because the page's first file carries it: what really listens (`services/nidhi/wake`, `utils/wakeWord`) is fetched only
 * when the switch is on.
 */
const NAME = "dts.money.nidhi.name", WAKE = "dts.money.nidhi.wake";
const read = (key: string): string => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
const keep = (key: string, value: string) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* until the page is closed */ } };

let name: string | null = null;
/** The name that was taught, a line break, and the numbers of it (`wakeWord.packed`); "" = she does not listen. */
let taught: string | null = null;
const watchers = new Set<() => void>();
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
const tell = () => watchers.forEach((w) => w());

export const herName = (): string => (name ??= cleanHerName(read(NAME)));
export const useHerName = (): string => useSyncExternalStore(watch, herName);
/** Another name has to be said three times too: until then she does not listen. */
export function setHerName(next: string): void {
  const clean = cleanHerName(next);
  if (clean === herName()) return;
  name = clean;
  keep(NAME, clean === HER_NAME ? "" : clean);
  setTaught("");
}

/** The numbers of "Hey <her name>", as they are kept; "" when it is off. */
export const taughtNow = (): string => {
  taught ??= read(WAKE);
  const at = taught.indexOf("\n");
  // Numbers of the first way of listening (until 2026-12-24) say nothing to this one: it has to be taught once more.
  return at > 0 && taught.slice(0, at) === herName() && taught.startsWith('{"v":2,', at + 1) ? taught.slice(at + 1) : "";
};
/** It was on, and has to be taught again. */
export const taughtBefore = (): boolean => !taughtNow() && !!taught;
export const useTaught = (): string => useSyncExternalStore(watch, taughtNow);
export function setTaught(numbers: string): void {
  taught = numbers ? `${herName()}\n${numbers}` : "";
  keep(WAKE, taught);
  tell();
}

/** Closes the ear that is open now. Two microphones at once are none on many phones, so whoever needs it calls this first. */
let close: (() => void) | null = null;
export const quietEar = (): void => { close?.(); close = null; };
/** Whoever closed it needs the microphone no more: she listens again, if she may. Without this she stayed deaf when nothing else on the page had changed. */
let round = 0;
export const letEar = (): void => { round++; tell(); };
const roundNow = () => round;

/** Told once that she can be called by her name. */
const OFFERED = "dts.money.nidhi.heyOffered";
let offered: boolean | null = null;
const offerOpen = (): boolean => !(offered ??= read(OFFERED) === "2") && !taughtNow();
export const useHeyOffer = (): boolean => useSyncExternalStore(watch, offerOpen);
/** It is on the screen now: it stays for this visit and does not come back at the next, whether it was answered or not. It covers the page's first lines, and "Hey" waits in her menu. */
export const heyShown = (): void => keep(OFFERED, "2");
export function heyOffered(): void { offered = true; keep(OFFERED, "2"); tell(); }

/** She listens for her name while `free`: the page is not locked, nobody is talking with her or writing. What it says is on her bar; "" = off. */
export function useHey(free: boolean, onHeard: () => void): EarState | "" {
  const numbers = useTaught(), on = free && !!numbers, turn = useSyncExternalStore(watch, roundNow);
  const [hears, setHears] = useState<EarState | "">("");
  const heard = useRef(onHeard);
  heard.current = onHeard;
  useEffect(() => {
    if (!on) return;
    let over = false, later: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { over = true; clearTimeout(later); setHears(""); };
    let mine = stop;
    const fetchIt = () => import("@/services/nidhi/wake").then(({ listenFor, chime }) => {
      if (over) return;
      const end = listenFor(numbers, () => { quietEar(); if (!isQuiet()) chime(); heard.current(); }, (state) => { if (!over) setHears(state); });
      close = mine = () => { stop(); end(); };
    }).catch(() => { if (!over) { setHears("trying"); later = setTimeout(() => void fetchIt(), 8_000); } });
    void fetchIt();
    close = stop;
    return () => { mine(); };
  }, [on, numbers, turn]);
  return on ? hears : "";
}
