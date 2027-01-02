/**
 * The festival list on My Leads > Sales (owner, 2027-01-02): a member picks a festival, sees who bought it and copies the list, grouped by package.
 *
 * The festival on a sale is typed or picked from a list that had several names for one festival ("Sankranthi", "Makar Sankranti", "Happy New Year"),
 * so every spelling is brought to one key here. No React, no Firestore; tested in src/test/saleFestivals.test.ts.
 */
import type { Lead, SaleDetail } from "@/types";
import { FESTIVAL_CALENDAR, WISHES_FESTIVALS } from "./festivals";
import { normalizePhone, phoneLockId } from "./phone";
import { productionCategory, effectiveAdCategory, findPackage, retiredPackagePrice } from "./serviceCatalog";
import { saleDay, saleItemsOf } from "./salePayments";
import { waLeadName } from "./waOffers";

export interface FestivalGroup { key: string; label: string }

/** A wishes sale that says no festival. Older sales were saved without one. */
export const NO_FESTIVAL: FestivalGroup = { key: "none", label: "No festival" };

/** The festivals sold often enough to be written in many ways. Tested against small letters, with every sign turned into a space. */
const SPELLINGS: [key: string, label: string, spelling: RegExp][] = [
  ["new-year", "New Year", /\bnew ?y(?:ea)?rs?\b/],
  // Pongal is the same day under its Tamil name.
  ["sankranti", "Sankranti", /sa[nm]?k\w{0,2}r\w*t|\bpongal\b/],
  ["ugadi", "Ugadi", /\b[uy]u?gadh?i\b|\btelugu new ?year\b/],
  ["dasara", "Dasara", /\bd[ua]ss?[aeh]{0,3}ra+h?\b|\bvijaya ?da?sh?ami\b/],
  ["diwali", "Diwali", /\bd[ie][wv]al+i\b|\bde+pa*[wv]a*l+i\b/],
  ["ganesh", "Ganesh Chaturthi", /\b(?:vinay|gane?s)\w* ?cha\w+/],
  ["ramzan", "Ramzan", /\bram[zjd]h?[ae]n\b|\bramadh?an\b|\bfitr\b/],
  ["bakrid", "Bakrid", /\bbakh?ri?d\b|\bbakra? ?eid\b|\badha\b/],
  ["rama-navami", "Sri Rama Navami", /\b(?:sri|shri|sree)? ?ram\w* ?nav\w+/],
  ["shivaratri", "Maha Shivaratri", /\bsh?iva? ?ra\w*t\w*/],
  ["christmas", "Christmas", /\bchr?ist?mas\b|\bx ?mas\b/],
  ["holi", "Holi", /\bholi\b/],
  ["janmashtami", "Krishna Janmashtami", /\bjanma? ?a?sh?tami\b|\bkrishna ?a?shtami\b/],
  ["navaratri", "Navaratri", /\bnava? ?ra\w*t\w*/],
  ["rakhi", "Raksha Bandhan", /\brak\w* ?bandh\w*|\brakhi\b/],
  ["hanuman", "Hanuman Jayanti", /\bhanuman\b/],
  ["varalakshmi", "Varalakshmi Vratham", /\bvara ?(?:maha ?)?la(?:k|x)sh?mi\b/],
];
/** Another people's new year is not 1 January. */
const OTHER_NEW_YEAR = /\b(?:telugu|tamil|parsi|bengali|hindu|islamic|marathi) new ?year\b/g;
/** Words around the festival that say nothing about which one it is. */
const PADDING = /\b(?:happy|wishes|wish|greetings?|festival|special|videos?|ads?|offer|20\d\d)\b/g;

const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const tidy = (text: string) => text.replace(PADDING, " ").replace(/\s+/g, " ").trim();
const LISTED = new Map(WISHES_FESTIVALS.map((name) => [tidy(plain(name)), name]));

/** The festivals a text names, each once. "Christmas and New Year" is both; an occasion nobody listed keeps its own words. */
export function festivalsIn(text: string | null | undefined): FestivalGroup[] {
  const raw = (text || "").trim();
  const all = plain(raw);
  if (!all) return [];
  const withoutOthers = all.replace(OTHER_NEW_YEAR, " ");
  const found = SPELLINGS.filter(([key, , spelling]) => spelling.test(key === "new-year" ? withoutOthers : all)).map(([key, label]) => ({ key, label }));
  if (found.length) return found;
  const words = tidy(all) || all;
  return [{ key: words, label: LISTED.get(words) ?? raw }];
}

/** The festivals of one sale. Only a wishes video can lack one; any other sale without a festival is in no festival group at all. */
export function saleFestivals(item: SaleDetail): FestivalGroup[] {
  const named = festivalsIn(item.requirement?.festival);
  if (named.length) return named;
  return productionCategory(item) === "wishes" ? [NO_FESTIVAL] : [];
}

/** The festivals in her own sales, the most sold first, "No festival" last. */
export function festivalOptions(leads: Lead[]): (FestivalGroup & { count: number })[] {
  const groups = new Map<string, FestivalGroup & { count: number }>();
  for (const lead of leads) for (const item of saleItemsOf(lead)) for (const f of saleFestivals(item)) {
    const g = groups.get(f.key);
    if (g) g.count++; else groups.set(f.key, { ...f, count: 1 });
  }
  return [...groups.values()].sort((a, b) => Number(a.key === NO_FESTIVAL.key) - Number(b.key === NO_FESTIVAL.key) || b.count - a.count || a.label.localeCompare(b.label));
}

const dayMs = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

/** Festival campaigns around today ("New Year 2027", "Sankranti 2027"): a month back, five months ahead, in the order of the calendar. */
export function festivalCampaigns(now: number): (FestivalGroup & { campaign: string })[] {
  const out = new Map<string, FestivalGroup & { campaign: string }>();
  for (const day of FESTIVAL_CALENDAR) {
    const at = dayMs(day.date);
    if (at < now - 30 * 864e5 || at > now + 150 * 864e5) continue;
    for (const f of festivalsIn(day.name)) {
      if (!SPELLINGS.some(([key]) => key === f.key)) continue;
      // The calendar has the eve; the festival is the next year's first day.
      const year = Number(day.date.slice(0, 4)) + (f.key === "new-year" && day.date.slice(5, 7) === "12" ? 1 : 0);
      const campaign = `${f.label} ${year}`;
      if (!out.has(campaign)) out.set(campaign, { ...f, campaign });
    }
  }
  return [...out.values()];
}

/** The next festival people buy for, to stand ready in "already bought". */
export function nextFestival(now: number): FestivalGroup | null {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const next = FESTIVAL_CALENDAR.filter((d) => dayMs(d.date) >= today.getTime()).flatMap((d) => festivalsIn(d.name)).find((f) => SPELLINGS.some(([key]) => key === f.key));
  return next ?? null;
}

const saleMs = (item: SaleDetail, lead: Lead): number => {
  const t = item.submittedAt as { toMillis?: () => number; seconds?: number } | null | undefined;
  const at = typeof t?.toMillis === "function" ? t.toMillis() : (t?.seconds ?? 0) * 1000;
  if (at) return at;
  const day = saleDay(item, lead);
  return day ? dayMs(day) : 0;
};

/** A festival comes back every year: last year's Sankranti video does not mean the client has this year's. */
export const SEASON_DAYS = 240;

/** The numbers that already bought this festival this season. A rejected sale is not a sale. */
export function boughtFestival(leads: Lead[], key: string, now: number): Set<string> {
  const phones = new Set<string>();
  for (const lead of leads) {
    const bought = saleItemsOf(lead).some((item) => {
      if (item.verificationStatus === "rejected" || !saleFestivals(item).some((f) => f.key === key)) return false;
      const at = saleMs(item, lead);
      return !at || at > now - SEASON_DAYS * 864e5;
    });
    if (bought) phones.add(phoneLockId(lead.phone || ""));
  }
  return phones;
}

/** What one video of this package costs on the price list, whatever the client paid. Null = a custom price. */
export function packageListPrice(item: SaleDetail): number | null {
  const key = item.packageKey?.trim();
  if (!key || key === "custom") return null;
  const category = effectiveAdCategory(item.category, item.bulkAdType);
  // Sales from before the poster was part of the name say "15 Seconds" and "60 Seconds" for the same packages.
  const today = `${key.replace(/^60 Seconds\b/, "1 Minute").replace(/ \+ Poster$/, "")} + Poster`;
  return findPackage(category, key)?.amount || retiredPackagePrice(category, key) || findPackage(category, today)?.amount || null;
}

export interface SaleListRow { lead: Lead; item: SaleDetail }

/**
 * The text "Copy list" puts on the clipboard: a heading per package, one client once per package, the newest first. Left out: a rejected sale, and a
 * number another member holds now (`frozen`), which is no longer her client to write to.
 */
export function saleListText(rows: readonly SaleListRow[]): { text: string; clients: number; leftOut: number } {
  const good = rows.filter(({ lead, item }) => !lead.frozen && item.verificationStatus !== "rejected")
    .map((r) => ({ ...r, at: saleMs(r.item, r.lead), phone: phoneLockId(r.lead.phone || "") }))
    .sort((a, b) => b.at - a.at);
  const names = new Map<string, string>();
  for (const r of good) {
    const name = r.item.requirement?.businessName?.replace(/\s+/g, " ").trim() || waLeadName(r.lead);
    if (name && !names.has(r.phone)) names.set(r.phone, name);
  }
  const groups = new Map<number, Map<string, string>>();
  for (const r of good) {
    const price = packageListPrice(r.item) ?? Infinity;
    if (!groups.has(price)) groups.set(price, new Map());
    const people = groups.get(price)!;
    if (!people.has(r.phone)) people.set(r.phone, [names.get(r.phone), normalizePhone(r.lead.phone || "")].filter(Boolean).join(" - "));
  }
  const text = [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([price, people]) =>
    [`${price === Infinity ? "Other" : price} (${people.size})`, ...[...people.values()].map((line, i) => `${i + 1}. ${line}`)].join("\n")).join("\n");
  return { text, clients: new Set(good.map((r) => r.phone)).size, leftOut: rows.length - good.length };
}
