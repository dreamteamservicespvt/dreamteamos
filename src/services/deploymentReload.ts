import { safeToAutoApply } from "@/services/appUpdate";

/**
 * Deployment chunk recovery: when a new version is deployed to production, previously loaded tabs request outdated JavaScript chunks that no
 * longer exist on the server. Vite emits `vite:preloadError`, while dynamic imports reject with module fetch / MIME failures. The page then
 * reloads itself, so the person seamlessly receives the latest bundle. (Moved out of `main.tsx` on 2026-12-23, when DTS Money became a
 * second entry point that needs the same.)
 */
const RELOADED = "dts_deployment_reload_ts";
const MENDED = "dts_deployment_mended_ts";
/** DTS-OS: within this long of the last reload, the same trouble is not answered with the same reload. */
const AGAIN_MS = 60_000;

/** Every browser's words for "a part of the app did not come" (Chrome, Firefox, Safari twice, Vite's own for a style sheet). */
const MISSING = [
  "dynamically imported module", "Importing a module script failed", "MIME type", "Loading chunk", "Unable to preload CSS",
];
export function isMissingPart(error: unknown): boolean {
  const msg = String((error as { message?: unknown } | null)?.message || error || "");
  return MISSING.some((words) => msg.includes(words));
}

const read = (key: string) => { try { return Number(sessionStorage.getItem(key)) || 0; } catch { return 0; } };
const keep = (key: string) => { try { sessionStorage.setItem(key, String(Date.now())); } catch { /* private mode: nothing to keep it in */ } };

/** The page is on its way out. Whatever fails in these last moments is no news for anybody. */
let leftAt = 0;
const leave = () => { leftAt = Date.now(); };
/** A reload the person refused (the browser asked first) is over after this long. */
export const isLeaving = (): boolean => Date.now() - leftAt < 12_000;

/** `after`: this long after the last one. True: the page is on its way. */
function triggerDeploymentReload(reason: string, after: number): boolean {
  if (isLeaving()) return true;
  const last = read(RELOADED);
  if (last && Date.now() - last <= after) return false;
  keep(RELOADED);
  leave();
  console.warn(`[DeploymentReload] Refreshing page due to: ${reason}`);
  window.location.reload();
  return true;
}

/**
 * ── A copy that is not the file (2026-12-24) ──
 * Until that day the server answered a missing part with the app's own page, and told the browser to keep it for a year.
 * A reload does not ask again for such a file, so a Team Lead saw "App Update Available" on every page, for good. The
 * server says "not here" now (`api/gone.ts`), but the wrong copies are still in people's browsers. `cache: "reload"` is
 * the one request that replaces them. What is in the cache is looked at first, so a good part is not fetched twice.
 */
export async function mendKeptParts(reason = ""): Promise<void> {
  const named = [...document.querySelectorAll<HTMLElement>("link[href], script[src]")].map((el) => el.getAttribute("href") || el.getAttribute("src") || "");
  const asked = typeof performance.getEntriesByType === "function" ? performance.getEntriesByType("resource").map((r) => r.name) : [];
  const said = reason.match(/(?:https?:\/\/[^\s"')]+)?\/assets\/[\w.-]+/g) || [];
  const parts = new Set<string>();
  for (const url of [...named, ...asked, ...said]) {
    try {
      const at = new URL(url, window.location.origin);
      if (at.origin === window.location.origin && at.pathname.startsWith("/assets/")) parts.add(at.pathname);
    } catch { /* not an address */ }
  }
  const mend = async (part: string) => {
    const had = await fetch(part, { cache: "force-cache" }).catch(() => null);
    if (had?.ok && !/text\/html/.test(had.headers.get("content-type") || "")) return;
    await fetch(part, { cache: "reload" }).catch(() => undefined);
  };
  // A weak line must not hold the person here.
  await Promise.race([Promise.all([...parts].map(mend)), new Promise((late) => setTimeout(late, 8000))]);
}

/**
 * DTS-OS: a part of the app did not come. First a reload (after a deployment the new page names the new parts); still
 * missing, its kept copy is mended and the page reloaded once more; after that the person is told. True: on its way.
 * Without internet nothing is reloaded: the page that is open is all there is.
 */
export function fetchMissingPart(reason: string): boolean {
  if (isLeaving()) return true;
  if (navigator.onLine === false) return false;
  if (triggerDeploymentReload(reason, AGAIN_MS)) return true;
  if (Date.now() - read(MENDED) <= AGAIN_MS) return false;
  keep(MENDED);
  leave();
  console.warn(`[DeploymentReload] Mending the kept parts due to: ${reason}`);
  void mendKeptParts(reason).finally(() => window.location.reload());
  return true;
}

/** The "Reload Page" button: it always mends first, however often it is pressed. */
export function reloadMended(reason: string): void {
  void mendKeptParts(reason).finally(() => window.location.reload());
}

/** An e-mail or a password on its way. (React keeps `defaultValue` level with what is typed, so the general check does not see it.) */
const isSigningIn = (): boolean => [...document.querySelectorAll<HTMLInputElement>("input[type=email], input[type=password]")].some((field) => !!field.value);

/**
 * `onAnyFailedFetch`: DTS-OS also reloads on a bare "Failed to fetch". DTS Money must not: it is made to be used without internet, where
 * that is an ordinary answer and a reload would throw away what is being typed.
 *
 * For the same reason it does not reload for a part of itself that did not come while there is no internet or a form is open: whoever asked for
 * that part (the reader of a payment screenshot or of a statement) hears of it and says so, and what was typed stays. And it reloads once in a
 * sitting, not over and over: on a weak line a part of it can need half a minute to fail, and it goes on without that part (2026-12-23).
 */
export function reloadWhenDeployed({ onAnyFailedFetch }: { onAnyFailedFetch: boolean }): void {
  leftAt = 0;
  const mayReload = () => navigator.onLine !== false && (onAnyFailedFetch || (safeToAutoApply() && !isSigningIn()));
  /** DTS Money: one reload in a sitting. DTS-OS: a reload, then the mending. */
  const recover = (reason: string) => (onAnyFailedFetch ? fetchMissingPart(reason) : triggerDeploymentReload(reason, Infinity));

  window.addEventListener("vite:preloadError", (event) => {
    // Prevented without a reload, the part would come as nothing at all instead of as an error somebody handles.
    if (mayReload() && recover(`vite:preloadError ${(event as { payload?: Error }).payload?.message ?? ""}`)) event.preventDefault();
  });

  window.addEventListener("unhandledrejection", (event) => {
    if (!mayReload()) return;
    const msg = String(event.reason?.message || event.reason || "");
    const reason = `unhandledrejection: ${msg}`;
    if (isMissingPart(msg) ? recover(reason) : onAnyFailedFetch && msg.includes("Failed to fetch") && triggerDeploymentReload(reason, AGAIN_MS)) event.preventDefault();
  });
}
