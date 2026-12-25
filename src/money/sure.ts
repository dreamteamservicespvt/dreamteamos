import { faceLivedAt } from "@/money/face";

/**
 * Who holds the app now? Opening it is one thing; the full number of an account, a card or a photo of it is another (owner's order, 2026-12-25): they
 * are shown and copied only within a minute of the last time somebody proved who they are, by finger, PIN, password or a face that blinked. Each use
 * within that minute begins it anew, so that five numbers can be copied in a row.
 */
const MINUTE = 60_000;
let at = 0, from = 0;
export const noteSure = (): void => { at = Date.now(); };
export const isSure = (now = Date.now()): boolean => { const last = Math.max(at, faceLivedAt()); return last > from && now >= last && now - last < MINUTE; };
/** The app locked, or somebody signed out: nothing from before counts. */
export const notSure = (): void => { at = 0; from = Date.now(); };
