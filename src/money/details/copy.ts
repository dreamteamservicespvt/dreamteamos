/**
 * Copying out of "My details". What is secret (the number of an account or a card) does not stay on the clipboard: after a minute it is emptied, but only
 * while the app was in front all the time. Once somebody has gone to another app a page may not touch the clipboard any more, and by then it may hold
 * something of theirs.
 */
const STAYS_MS = 60_000;
let clear: (() => void) | null = null;

async function write(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* an older browser, or too long after the tap */ }
  const box = document.createElement("textarea");
  box.value = text; box.readOnly = true; box.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  // Inside the open sheet: it holds the focus to itself.
  (document.activeElement?.closest("[role=dialog]") ?? document.body).append(box);
  const had = document.activeElement as HTMLElement | null;
  box.select(); box.setSelectionRange(0, text.length);
  let done = false;
  try { done = document.execCommand("copy"); } catch { /* nothing more can be tried */ }
  box.remove(); had?.focus?.({ preventScroll: true });
  return done;
}

/** False: the browser wants one more tap. */
export async function copyText(text: string, secret: boolean): Promise<boolean> {
  clear?.();
  const done = await write(text);
  if (done && secret) {
    const off = () => { clearTimeout(timer); document.removeEventListener("visibilitychange", off); clear = null; };
    const timer = setTimeout(() => { off(); if (document.hasFocus()) void navigator.clipboard?.writeText("").catch(() => undefined); }, STAYS_MS);
    document.addEventListener("visibilitychange", off);
    clear = off;
  }
  return done;
}

/** The phone's own sheet: "yes" or closed by the person = true. */
export async function share(what: ShareData): Promise<boolean> {
  try { await navigator.share(what); return true; } catch (e) { return (e as Error).name === "AbortError"; }
}
export const canShare = (): boolean => typeof navigator !== "undefined" && !!navigator.share;

/** To another app, or into the downloads where there is no such sheet. */
export async function sharePicture(file: File): Promise<boolean> {
  if (canShare() && navigator.canShare?.({ files: [file] })) return share({ files: [file] });
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
