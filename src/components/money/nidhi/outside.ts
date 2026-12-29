import { useState } from "react";
import { voiceNow } from "@/components/money/nidhi/clips";
import { useTaught } from "@/components/money/nidhi/herName";
import { ANDROID_APP, canHaveApp, heyScreen, HOW_TO_INSTALL, inAndroidApp, kept, oldAndroidApp } from "@/money/device";

/**
 * "Hey Nidhi" while the app is closed takes three things: the Android app in its newest version, her name taught, and its switch turned on. All three stood
 * only in the menu of her room, and an owner who missed one of them heard nothing and was told nothing (2026-12-29). So Home says the next one, with its
 * button, until all are done; put away, it is quiet for some days.
 */
export type OutsideStep = "get" | "update" | "teach" | "open";
const QUIET = "dts.money.hey.quietUntil", OPENED = "dts.money.hey.openedFor", OPENED_AT = "dts.money.hey.openedAt", DONE = "dts.money.hey.done", DAY = 86_400_000;
/** Which voice the app's switch was opened with: another one has to be handed over again. */
const markOf = (numbers: string): string => `${numbers.length}:${numbers.slice(-40)}`;

export function outsideStep(taught: string): OutsideStep | null {
  if (canHaveApp()) return "get";
  if (!inAndroidApp()) return null;
  if (oldAndroidApp()) return "update";
  if (!taught) return "teach";
  if (kept.get(OPENED) !== markOf(taught)) return "open";
  // Opened is not turned on, and the page cannot see it: with no call after a day it is said once more. A call, or putting it away then, ends it.
  return kept.get(DONE) || Date.now() - Number(kept.get(OPENED_AT) ?? 0) < DAY ? null : "open";
}
const quiet = (): boolean => Number(kept.get(QUIET) ?? 0) > Date.now();
const quietFor = (days: number): void => kept.set(QUIET, String(Date.now() + days * DAY));
let away = false;
/** Put away in this visit: no other offer takes its place under the finger. */
export const outsideAway = (): boolean => away;
/** The switch was opened with this voice (from here, or from her menu). */
export const outsideOpened = (numbers: string): void => { kept.set(OPENED, markOf(numbers)); kept.set(OPENED_AT, String(Date.now())); };
/** She came when she was called with the app closed: it works on this phone. */
export const outsideWorks = (): void => kept.set(DONE, "1");

const WORDS: Record<OutsideStep, (her: string) => string> = {
  get: (her) => `To call “Hey ${her}” when the app is closed, install my Android app once.`,
  update: (her) => `A better “Hey ${her}” is ready. Install it over the old app; nothing is lost.`,
  teach: (her) => `Teach me “Hey ${her}” and I also come when the app is closed. Say it three times.`,
  open: (her) => `One step left: turn on “Hey ${her}” for when the app is closed.`,
};
export interface OutsideOffer { words: string; onClose: () => void; go: { label: string; href?: string; download?: string; onGo: () => void } }

/** What her bubble says about it; `null` = nothing is left to do, or it was put away. */
export function useOutside(on: boolean, her: string, onTeach: () => void): OutsideOffer | null {
  const taught = useTaught(), [, again] = useState(0), [fetched, setFetched] = useState(false);
  const step = on ? outsideStep(taught) : null;
  if (!step || (quiet() && !fetched)) return null;
  const close = (days: number) => { quietFor(days); away = true; setFetched(false); again((n) => n + 1); };
  if (step === "teach") return { words: WORDS.teach(her), onClose: () => close(3), go: { label: "Teach", onGo: onTeach } };
  if (step === "open") return { words: WORDS.open(her), onClose: () => { if (kept.get(OPENED) === markOf(taught)) outsideWorks(); close(3); }, go: { label: "Turn on", href: heyScreen(her, taught, voiceNow()), /* The link is followed first, then it may go. */ onGo: () => { outsideOpened(taught); setTimeout(() => again((n) => n + 1), 500); } } };
  // The words how to install stay while the file comes down; the browser says nothing about it. The new app asks for nothing of this again.
  return { words: fetched ? HOW_TO_INSTALL : WORDS[step](her), onClose: () => close(3), go: { label: fetched ? "Download again" : "Download", href: ANDROID_APP, download: "DTS-Money.apk", onGo: () => { quietFor(1); setFetched(true); } } };
}
