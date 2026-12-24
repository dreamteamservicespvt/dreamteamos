/**
 * Work that is neither a video nor a poster: a website, a logo, a visiting card, a Google listing…
 *
 * ── Why it is its own kind of job (2026-12-24) ────────────────────────────────────────────────
 * The Orders "Assign" button sent every order to the ad form, so a website became a two-clip
 * "promotional" job: it opened the AI ad studio, asked for Flow credits and wanted a clip in the Drive.
 * Nobody could use such a card, so websites and logos were handed out by word of mouth, and a late one
 * had no name on it. A service job carries its real category and only what it needs: the brief, the
 * promised day and "Mark complete".
 */
import { categoryLabel, isAdCategory, productionCategory, SERVICE_CATALOG } from "@/utils/serviceCatalog";
import type { Order, OrderTrack } from "@/types";

const SERVICE_KEYS = new Set(
  SERVICE_CATALOG
    .map((c) => c.key)
    .filter((key) => !isAdCategory(key) && key !== "poster" && key !== "social_media_management"),
);

/** Is this job a service (website, logo…), not a video, a poster or a social-media month? */
export function isServiceJob(job: { category: string; tracks?: OrderTrack[] }): boolean {
  if (!SERVICE_KEYS.has(job.category)) return false;
  // A monthly package whose part is making the ads is still made in the ad studio.
  return !job.tracks?.includes("ad_creation");
}

/** Should this order be handed out as a service job? A counted (split) or bulk order has its own way. */
export function isServiceOrder(order: Order): boolean {
  if (order.progress) return false;
  return SERVICE_KEYS.has(productionCategory(order));
}

/** What was sold, in words: "Website Development · Website (Starting From)". */
export function serviceOrderTitle(order: Order): string {
  const label = categoryLabel(productionCategory(order));
  const pack = (order.packageKey || "").trim();
  return pack && pack !== label && pack.toLowerCase() !== "custom" ? `${label} · ${pack}` : label;
}

/** The job's fields, read from its order. The person who assigns only picks who does it. */
export function serviceJobFromOrder(order: Order) {
  const r = order.requirement;
  const sold = (order.customDescription || "").trim();
  const notes = (r?.notes || "").trim();
  return {
    category: productionCategory(order),
    duration: "",
    clipCount: 0,
    pricePerUnit: order.amount > 0 ? order.amount : 0,
    businessName: r?.businessName || order.businessName || "",
    businessWhatsapp: r?.businessWhatsapp || order.clientPhone || "",
    // Software, banners and custom work say what was agreed in the sale's own description.
    requirementNotes: sold && !notes.includes(sold) ? [sold, notes].filter(Boolean).join("\n") : notes,
    businessInfo: r?.businessInfo || "",
    businessAddress: r?.businessAddress || "",
  };
}
