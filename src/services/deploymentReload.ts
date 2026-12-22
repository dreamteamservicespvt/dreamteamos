import { safeToAutoApply } from "@/services/appUpdate";

/**
 * Deployment chunk recovery: when a new version is deployed to production, previously loaded tabs request outdated JavaScript chunks that no
 * longer exist on the server. Vite emits `vite:preloadError`, while dynamic imports reject with module fetch / MIME failures. The page then
 * reloads itself once, so the person seamlessly receives the latest bundle. (Moved out of `main.tsx` on 2026-12-23, when DTS Money became a
 * second entry point that needs the same.)
 */
function triggerDeploymentReload(reason: string) {
  const reloadKey = "dts_deployment_reload_ts";
  const lastReload = sessionStorage.getItem(reloadKey);
  const now = Date.now();
  if (!lastReload || now - Number(lastReload) > 15000) {
    sessionStorage.setItem(reloadKey, String(now));
    console.warn(`[DeploymentReload] Refreshing page due to: ${reason}`);
    window.location.reload();
  }
}

/**
 * `onAnyFailedFetch`: DTS-OS also reloads on a bare "Failed to fetch". DTS Money must not: it is made to be used without internet, where
 * that is an ordinary answer and a reload would throw away what is being typed.
 *
 * For the same reason it does not reload for a part of itself that did not come while there is no internet or a form is open: whoever asked for
 * that part (the reader of a payment screenshot or of a statement) hears of it and says so, and what was typed stays.
 */
export function reloadWhenDeployed({ onAnyFailedFetch }: { onAnyFailedFetch: boolean }): void {
  const mayReload = () => onAnyFailedFetch || (navigator.onLine !== false && safeToAutoApply());

  window.addEventListener("vite:preloadError", (event) => {
    if (!mayReload()) return;
    event.preventDefault();
    triggerDeploymentReload("vite:preloadError");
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
      event.preventDefault();
      triggerDeploymentReload("unhandledrejection: " + msg);
    }
  });
}
