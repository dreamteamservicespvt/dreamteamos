/**
 * AI Influencers & Products (2026-12-05) — the pure rules: sectors, social platforms, profile links and
 * the follower stats.
 *
 * ── Why stats are typed in, not fetched ───────────────────────────────────────────────────────────
 * Instagram gives no official way to read another account's followers; reading the public profile by
 * script is scraping, which the owner's strictest rule forbids (the Liveteck account was disabled for
 * it on 2026-11-21). So "See stats" shows the latest saved counts with their date, a person updates them
 * from the profile they open, and every update is kept so the screen shows the growth. A Business
 * account connected through Meta's Graph API can fill them automatically later.
 *
 * Pure: no React, no Firestore. Storage: `services/aiInfluencers`.
 */

export const INFLUENCER_SECTORS = [
  "Entertainment", "Health", "Wealth", "Fitness", "Food", "Fashion", "Beauty", "Travel",
  "Education", "Technology", "Motivation", "Devotional", "Comedy", "Lifestyle",
] as const;

export type SocialPlatform = "instagram" | "youtube" | "facebook" | "x" | "threads" | "moj" | "other";

export const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  instagram: "Instagram", youtube: "YouTube", facebook: "Facebook", x: "X (Twitter)",
  threads: "Threads", moj: "Moj", other: "Other",
};

/** What each platform calls its three counts. */
export const STAT_LABELS: Record<SocialPlatform, [string, string, string]> = {
  instagram: ["Followers", "Following", "Posts"],
  youtube: ["Subscribers", "Videos", "Views"],
  facebook: ["Followers", "Following", "Posts"],
  x: ["Followers", "Following", "Posts"],
  threads: ["Followers", "Following", "Posts"],
  moj: ["Followers", "Following", "Posts"],
  other: ["Followers", "Following", "Posts"],
};

export interface SocialStats {
  /** Followers / subscribers. */
  a: number;
  /** Following / videos. */
  b: number;
  /** Posts / views. */
  c: number;
  /** ms */
  at: number;
  byName?: string;
}

export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  /** Only for "other": the platform's name. */
  label?: string | null;
  url: string;
  username?: string | null;
  /** Latest first is NOT assumed — read through `latestStats`. At most `STATS_KEEP` kept. */
  stats?: SocialStats[];
}

export const STATS_KEEP = 60;

/** Adds https:// when a link was typed without it; "" for nothing usable. */
export function normalizeUrl(raw: string): string {
  const t = (raw || "").trim();
  if (!t) return "";
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(t)) return `https://${t}`;
  return "";
}

/** A link safe to put in an href: http(s) only (a stored `javascript:` link would run on click). */
export function safeHref(url: string | null | undefined): string | undefined {
  return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : undefined;
}

/** The platform a link belongs to, when its host says so. */
export function platformOfUrl(url: string): SocialPlatform | null {
  const host = hostOf(url);
  if (!host) return null;
  if (host.endsWith("instagram.com")) return "instagram";
  if (host.endsWith("youtube.com") || host === "youtu.be") return "youtube";
  if (host.endsWith("facebook.com") || host === "fb.com") return "facebook";
  if (host === "x.com" || host.endsWith("twitter.com")) return "x";
  if (host.endsWith("threads.net") || host.endsWith("threads.com")) return "threads";
  if (host.endsWith("mojapp.in")) return "moj";
  return null;
}

function hostOf(url: string): string {
  try { return new URL(normalizeUrl(url)).hostname.replace(/^www\.|^m\./, "").toLowerCase(); } catch { return ""; }
}

/** The username a profile link shows: instagram.com/name → "name", youtube.com/@name → "@name". */
export function usernameFromUrl(url: string): string {
  let u: URL;
  try { u = new URL(normalizeUrl(url)); } catch { return ""; }
  const first = u.pathname.split("/").filter(Boolean)[0] || "";
  if (!first || ["p", "reel", "reels", "watch", "channel", "c", "user", "share", "stories"].includes(first)) return "";
  return decodeURIComponent(first);
}

/** The newest saved counts, or null. */
export function latestStats(account: Pick<SocialAccount, "stats">): SocialStats | null {
  const list = account.stats || [];
  return list.reduce<SocialStats | null>((best, s) => (!best || s.at > best.at ? s : best), null);
}

/** A new reading added to the history, oldest dropped past `STATS_KEEP`. */
export function withStats(account: SocialAccount, s: SocialStats): SocialAccount {
  const list = [...(account.stats || []), s].sort((x, y) => x.at - y.at).slice(-STATS_KEEP);
  return { ...account, stats: list };
}

/** Followers gained since the reading closest to `days` ago (null without an older reading). */
export function growthSince(account: Pick<SocialAccount, "stats">, days: number, now: number): number | null {
  const latest = latestStats(account);
  if (!latest) return null;
  const cutoff = now - days * 86_400_000;
  const older = (account.stats || []).filter((s) => s.at <= cutoff && s.at < latest.at).sort((x, y) => y.at - x.at)[0];
  return older ? latest.a - older.a : null;
}

/** 1200 → "1.2K", 3400000 → "3.4M". */
export function compactCount(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const fmt = (v: number, s: string) => `${(Math.round(v * 10) / 10).toString()}${s}`;
  if (abs >= 1_000_000) return fmt(n / 1_000_000, "M");
  if (abs >= 1_000) return fmt(n / 1_000, "K");
  return String(n);
}

/** "12,345", "1.2K", "1,23,456" or "3.4m" typed into a count box → a number (null if unreadable). */
export function parseCount(raw: string): number | null {
  const t = (raw || "").trim().toLowerCase().replace(/,/g, "");
  const m = t.match(/^(\d+(?:\.\d+)?)\s*([km]|lakh|l)?$/);
  if (!m) return null;
  const mult = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "lakh" || m[2] === "l" ? 1e5 : 1;
  return Math.round(parseFloat(m[1]) * mult);
}
