/** What this phone or computer is, and how the app was opened on it. */

const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;

/** An iPad calls itself a Mac; a Mac has no touch screen. */
export const isApple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/.test(agent);
export const isPhone = isApple || isAndroid;

/** Opened from the home screen, as an app of its own. */
export const isInstalled = (): boolean =>
  !!window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** A page opened inside another app (Instagram, Facebook): nothing can be installed from there. */
export const isInsideApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|; wv\)/.test(agent);

/**
 * What this device calls its own check. An iPhone does not say which one it has, but those with a home button are all shorter. On Android it
 * is whatever opens the phone: many of its makers let the finger or the PIN speak for the owner to an app, and not the face.
 */
export const ownCheck = /iPhone|iPod/.test(agent) ? (Math.max(screen.width, screen.height) >= 780 ? "Face ID" : "Touch ID")
  : isApple ? "Face ID or Touch ID" : isAndroid ? "your phone's lock" : /Windows/.test(agent) ? "Windows Hello" : "Touch ID";

/** Told apart in the list of phones (`push.ts`), and in the words of the settings. */
export const platform: "ios" | "android" | "computer" = isApple ? "ios" : isAndroid ? "android" : "computer";

const read = (store: () => Storage, key: string): string | null => { try { return store().getItem(key); } catch { return null; } };
const write = (store: () => Storage, key: string, value: string | null): void => {
  try { if (value === null) store().removeItem(key); else store().setItem(key, value); } catch { /* the browser keeps nothing: only until the page is closed */ }
};
/** Kept on this device / until the app is closed. A browser that refuses either never breaks the app. */
export const kept = { get: (key: string) => read(() => localStorage, key), set: (key: string, value: string | null) => write(() => localStorage, key, value) };
export const passing = { get: (key: string) => read(() => sessionStorage, key), set: (key: string, value: string | null) => write(() => sessionStorage, key, value) };

/**
 * Opened by the app for Android (`android-money/`): the same page in the phone's Chrome, and beside it a small part of its own that hears "Hey <her name>" while
 * the app is closed. It says so in the address it opens (`?in=android`); that is remembered until the app is closed.
 */
const IN_APP = "dts.money.inAndroidApp";
export const inAndroidApp = (): boolean => {
  if (!isAndroid) return false;
  if (/[?&]in=android\b/.test(window.location.search) || document.referrer.startsWith("android-app://app.vercel.dtsmoney")) passing.set(IN_APP, "1");
  return passing.get(IN_APP) === "1";
};
/**
 * It says its number in the address (since 4). Before 5 (2.3, 2026-12-29) she was away for up to a quarter of an hour after the app was swiped away, and on some
 * phones a call opened nothing: an older one is given the new file.
 */
const APP_OLD = "dts.money.androidAppOld", APP_LEAST = 5;
export const oldAndroidApp = (): boolean => {
  if (!inAndroidApp()) return false;
  const at = new URLSearchParams(window.location.search);
  if (at.get("in") === "android") passing.set(APP_OLD, Number(at.get("app") ?? 0) < APP_LEAST ? "1" : "0");
  return passing.get(APP_OLD) === "1";
};
/** That app's file, signed (`android-money/tools/sign.py`). It is in no store. */
export const ANDROID_APP = "/dts-money/app/DTS-Money.apk";
export const HOW_TO_INSTALL = "When it has downloaded, open the file and tap Install. If it asks about “Unknown apps”, tap Allow. Then come back to this place in the new DTS Money app.";
/** A phone that can have that app and was not opened by it. */
export const canHaveApp = (): boolean => isAndroid && !isInsideApp && !inAndroidApp();
/** Its own screen for that switch, with her name and the numbers that were taught. Call it in a tap: a browser leads out of a page for a finger only. */
export const heyScreen = (name: string, numbers: string, voice = ""): string =>
  `intent://hey#Intent;scheme=dtsmoney;package=app.vercel.dtsmoney;S.name=${encodeURIComponent(name)};S.numbers=${encodeURIComponent(numbers)};S.word=${secretWord()}${voice ? `;S.voice=${encodeURIComponent(voice)}` : ""};end`;
/**
 * Its own screen that puts Nidhi on the phone's home screen and beside its quick switches (version 2 of that app, 2026-12-25). A phone that still has version 1
 * knows no such screen: it is given the new file instead of nothing at all.
 */
export const homeScreen = (): string =>
  `intent://home#Intent;scheme=dtsmoney;package=app.vercel.dtsmoney;S.word=${secretWord()};S.browser_fallback_url=${encodeURIComponent(`https://dtsmoney.vercel.app${ANDROID_APP}`)};end`;
/**
 * A word only this page and that app know, given with the link above. The app says it when her name was called (`?ask=call&word=…`), and only then does the
 * microphone go on by itself: the address alone can be written by anybody.
 */
const WORD = "dts.money.hey.word";
function secretWord(): string {
  const had = kept.get(WORD);
  if (had) return had;
  const made = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  kept.set(WORD, made);
  return made;
}
export const isCall = (word: string | null): boolean => !!word && inAndroidApp() && word === kept.get(WORD);

