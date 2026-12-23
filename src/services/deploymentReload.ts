import { safeToAutoApply } from "@/services/appUpdate";

/**
 * Deployment chunk recovery: when a new version is deployed to production, previously loaded tabs request outdated JavaScript chunks that no
 * longer exist on the server. Vite emits `vite:preloadError`, while dynamic imports reject with module fetch / MIME failures. The page then
 * reloads itself once, so the person seamlessly receives the latest bundle. (Moved out of `main.tsx` on 2026-12-23, when DTS Money became a
 * second entry point that needs the same.)
 */
const RELOADED = "dts_deployment_reload_ts";
/** `after`: this long after the last one. True: the page is on its way. */
function triggerDeploymentReload(reason: string, after: number): boolean {
  const lastReload = sessionStorage.getItem(RELOADED);
  const now = Date.now();
  if (lastReload && now - Number(lastReload) <= after) return false;
  sessionStorage.setItem(RELOADED, String(now));
  console.warn(`[DeploymentReload] Refreshing page due to: ${reason}`);
  window.location.reload();
  return true;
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
  const mayReload = () => onAnyFailedFetch || (navigator.onLine !== false && safeToAutoApply() && !isSigningIn());
  const after = onAnyFailedFetch ? 15_000 : Infinity;

  window.addEventListener("vite:preloadError", (event) => {
    // Prevented without a reload, the part would come as nothing at all instead of as an error somebody handles.
    if (mayReload() && triggerDeploymentReload("vite:preloadError", after)) event.preventDefault();
  });

  window.addEventListener("unhandledrejection", (event) => {
    if (!mayReload()) return;
    const msg = String(event.reason?.message || event.reason || "");
    if (
      msg.includes("dynamically imported module") ||
      msg.includes("Importing a module script failed") ||
      msg.includes("Strict MIME type checking") ||
      (onAnyFailedFetch && msg.includes("Failed to fetch"))
    ) {
      if (triggerDeploymentReload("unhandledrejection: " + msg, after)) event.preventDefault();
    }
  });
}
