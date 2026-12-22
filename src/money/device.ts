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
