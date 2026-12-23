import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
  return at > 0 && taught.slice(0, at) === herName() ? taught.slice(at + 1) : "";
};
export const useTaught = (): string => useSyncExternalStore(watch, taughtNow);
export function setTaught(numbers: string): void {
  taught = numbers ? `${herName()}\n${numbers}` : "";
  keep(WAKE, taught);
  tell();
}

/** Closes the ear that is open now. Two microphones at once are none on many phones, so whoever needs it calls this first. */
let close: (() => void) | null = null;
export const quietEar = (): void => { close?.(); close = null; };

/** She listens for her name while `free`: nothing lies over the page, it is not locked, nobody is talking with her. True: she hears now. */
export function useHey(free: boolean, onHeard: () => void): boolean {
  const numbers = useTaught(), on = free && !!numbers;
  const [hears, setHears] = useState(false);
  const heard = useRef(onHeard);
  heard.current = onHeard;
  useEffect(() => {
    if (!on) return;
    let over = false;
    const stop = () => { over = true; setHears(false); };
    let mine = stop;
    // Not there (no internet yet): she is off until the next time, and everything else works.
    import("@/services/nidhi/wake").then(({ listenFor }) => {
      if (over) return;
      const end = listenFor(numbers, () => { quietEar(); heard.current(); }, (yes) => { if (!over || !yes) setHears(yes); });
      close = mine = () => { stop(); end(); };
    }).catch(() => undefined);
    close = stop;
    return () => { mine(); };
  }, [on, numbers]);
  return on && hears;
}
