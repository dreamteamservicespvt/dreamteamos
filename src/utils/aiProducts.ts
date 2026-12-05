/**
 * AI Products (2026-12-05, second pass) — the pure rules behind the Products tab: a product's status, the
 * typed post stats (views / likes / comments) with their history, the product's totals and the tab's filter.
 *
 * ── Why post stats are typed, not fetched ──────────────────────────────────────────────────────────
 * The same reason as the influencer counts (`utils/aiInfluencers`): no official API reads another account's
 * reel views, and scripting the public page is scraping, which the owner's strictest rule forbids. A person
 * opens the post, reads the numbers and types them; every reading is kept so the card shows the growth.
 *
 * Pure: no React, no Firestore. Storage: `services/aiInfluencers`.
 */

export type ProductStatus = "draft" | "promoting" | "done";

export const PRODUCT_STATUSES: ProductStatus[] = ["draft", "promoting", "done"];

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  draft: "Draft", promoting: "Promoting", done: "Done",
};

/** Absent on products saved before statuses existed = "promoting" (they were added to be promoted). */
export function statusOf(p: { status?: ProductStatus | null }): ProductStatus {
  return p.status && PRODUCT_STATUSES.includes(p.status) ? p.status : "promoting";
}

export interface PostStats {
  views: number;
  likes: number;
  comments: number;
  /** ms */
  at: number;
  byName?: string;
}

export const POST_STATS_KEEP = 30;

export function latestPostStats(post: { stats?: PostStats[] | null }): PostStats | null {
  return (post.stats || []).reduce<PostStats | null>((best, s) => (!best || s.at > best.at ? s : best), null);
}

/** A new reading added, oldest dropped past `POST_STATS_KEEP`. */
export function withPostStats<T extends { stats?: PostStats[] | null }>(post: T, s: PostStats): T {
  return { ...post, stats: [...(post.stats || []), s].sort((x, y) => x.at - y.at).slice(-POST_STATS_KEEP) };
}

/** Views gained since the reading closest to `days` ago (null without an older reading). */
export function viewsGrowth(post: { stats?: PostStats[] | null }, days: number, now: number): number | null {
  const latest = latestPostStats(post);
  if (!latest) return null;
  const cutoff = now - days * 86_400_000;
  const older = (post.stats || []).filter((s) => s.at <= cutoff && s.at < latest.at).sort((x, y) => y.at - x.at)[0];
  return older ? latest.views - older.views : null;
}

export interface ProductTotals {
  views: number;
  likes: number;
  comments: number;
  /** Posts with at least one reading. */
  measured: number;
  posts: number;
  /** Newest reading on any post (ms), or null. */
  updatedAt: number | null;
}

/** The latest reading of every post, added up. */
export function productTotals(p: { postLinks: { stats?: PostStats[] | null }[] }): ProductTotals {
  const t: ProductTotals = { views: 0, likes: 0, comments: 0, measured: 0, posts: p.postLinks.length, updatedAt: null };
  for (const post of p.postLinks) {
    const s = latestPostStats(post);
    if (!s) continue;
    t.views += s.views; t.likes += s.likes; t.comments += s.comments; t.measured += 1;
    t.updatedAt = Math.max(t.updatedAt ?? 0, s.at);
  }
  return t;
}

export interface ProductFilter {
  search: string;
  status: ProductStatus | "all";
  /** An influencer id, or "all". */
  influencer: string;
  sort: "newest" | "views" | "name";
}

export const DEFAULT_PRODUCT_FILTER: ProductFilter = { search: "", status: "all", influencer: "all", sort: "newest" };

interface FilterableProduct {
  name: string;
  notes?: string | null;
  createdByName: string;
  status?: ProductStatus | null;
  influencerIds: string[];
  postLinks: { stats?: PostStats[] | null }[];
  /** ms, for "newest"; absent sorts last. */
  createdMs?: number;
}

/** The products the filter keeps, in its order. */
export function filterProducts<T extends FilterableProduct>(rows: T[], f: ProductFilter): T[] {
  const q = f.search.trim().toLowerCase();
  const kept = rows.filter((p) =>
    (f.status === "all" || statusOf(p) === f.status)
    && (f.influencer === "all" || p.influencerIds.includes(f.influencer))
    && (!q || [p.name, p.notes || "", p.createdByName].some((s) => s.toLowerCase().includes(q))));
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  if (f.sort === "name") return kept.sort(byName);
  if (f.sort === "views") return kept.sort((a, b) => productTotals(b).views - productTotals(a).views || byName(a, b));
  return kept.sort((a, b) => (b.createdMs ?? 0) - (a.createdMs ?? 0) || byName(a, b));
}

/** Count per status, for the filter chips. */
export function statusCounts(rows: { status?: ProductStatus | null }[]): Record<ProductStatus | "all", number> {
  const c = { all: rows.length, draft: 0, promoting: 0, done: 0 };
  for (const r of rows) c[statusOf(r)] += 1;
  return c;
}
