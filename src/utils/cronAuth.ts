/**
 * Who may run a Vercel cron / cron-job.org endpoint (moved here 2026-12-19 from the removed SMM Delivery Control
 * checker; `api/devos.ts` is its only user). Pure and alias-free — the server loads it as Node ESM.
 *
 * The secret arrives as `Authorization: Bearer <secret>` (what Vercel Cron sends when the project has a
 * `CRON_SECRET`) or as `x-cron-secret: <secret>` (cron-job.org's custom header). No secret configured → nobody
 * may run it.
 */

/** Compares without stopping at the first difference (no timing hint about the secret). */
function sameSecret(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

const headerOf = (headers: Record<string, unknown> | null | undefined, name: string): string => {
  const v = headers?.[name] ?? headers?.[name.toLowerCase()];
  const one = Array.isArray(v) ? v[0] : v;
  return typeof one === "string" ? one.trim() : "";
};

/**
 * Why this request may not run the checker, or null when it may. The caller must hold `CRON_SECRET`: as
 * `Authorization: Bearer <secret>` (what Vercel Cron sends when the project has a `CRON_SECRET`) or as
 * `x-cron-secret: <secret>` (cron-job.org's custom header). No secret configured → nobody may run it.
 */
export function cronAuthProblem(
  headers: Record<string, unknown> | null | undefined,
  secret: string | null | undefined,
): { status: 401 | 500; error: string } | null {
  const want = (secret || "").trim();
  if (!want) return { status: 500, error: "CRON_SECRET not configured" };
  const auth = headerOf(headers, "authorization");
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() || "";
  const custom = headerOf(headers, "x-cron-secret");
  if ((bearer && sameSecret(bearer, want)) || (custom && sameSecret(custom, want))) return null;
  return { status: 401, error: "Unauthorized" };
}

