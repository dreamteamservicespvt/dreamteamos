/**
 * "That file is not here" (2026-12-24).
 *
 * ── Why this exists ───────────────────────────────────────────────────────────────────────────────
 * Every address that is no file used to be answered with the app's own page, `/assets/…` included, and `vercel.json`
 * marks everything under `/assets/` as "keep for a year, never ask again". So a part of the app asked for in the wrong
 * second of a deployment came back as a web page, and that browser kept the web page under the part's name: every
 * screen said "App Update Available", and Reload changed nothing, because a reload does not ask again for such a file.
 *
 * A file that exists is served before any rewrite, so only missing ones come here. `no-store` from a function wins over
 * the headers in `vercel.json`: the next try really asks.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";

export default function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.status(404).send("Not found");
}
