/**
 * The second list of the WhatsApp page: people who asked but did not buy (owner, 2026-12-26: "whether they took it or not, a message goes to them for
 * every festival"), and the numbers read from a photo of the enquiry book. No React, no Firestore.
 */
import type { Lead } from "@/types";
import { waLeadName, waPhone } from "./waOffers";

export interface WaPerson { phone: string; name: string }

const when = (v: unknown): number => {
  const t = v as { toMillis?: () => number; seconds?: number } | null | undefined;
  return typeof t?.toMillis === "function" ? t.toMillis() : (t?.seconds ?? 0) * 1000;
};

/** Her own leads without a sale, the newest first. One another member took over (`frozen`) is not hers any more; one she sold to is a client. */
export function waLeadPeople(leads: Lead[], clients: ReadonlySet<string>): WaPerson[] {
  const seen = new Set<string>();
  return leads
    .filter((l) => !l.frozen && !l.saleDone)
    .sort((a, b) => when(b.createdAt) - when(a.createdAt))
    .map((l) => ({ phone: waPhone(l.phone) ?? "", name: waLeadName(l) }))
    .filter((p) => p.phone && !clients.has(p.phone) && !seen.has(p.phone) && !!seen.add(p.phone));
}

// ── A photo of the book ────────────────────────────────────────────────────────────────────

/** `phone` is what stands in the box and can be corrected; `sure` false = the reader was not certain of a digit. */
export interface BookRow { id: string; name: string; phone: string; sure: boolean }

/** An Indian mobile written in a book: ten digits, also with 0, 91 or +91 before them. Anything else has to be corrected by a person first. */
export function bookPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (/[?xX*_]/.test(raw)) return null; // a digit that could not be read
  if (/^\s*\(?0\d{2,4}\)?[\s-]+\d{6,8}\s*$/.test(raw)) return null; // an office line, "0884 2345678": without the 0 it looks like a mobile
  const ten = digits.length === 10 ? digits : /^0[6-9]\d{9}$/.test(digits) ? digits.slice(1) : /^91[6-9]\d{9}$/.test(digits) ? digits.slice(2) : "";
  return ten ? waPhone(ten) : null;
}

/** The reader's answer as rows. A number written twice stands once; a number nobody can call stays, to be corrected. */
export function readBookRows(answer: string): BookRow[] {
  let data: unknown;
  try { data = JSON.parse(answer.replace(/^\s*```(?:json)?|```\s*$/g, "")); } catch { return []; }
  const rows = Array.isArray(data) ? data : (data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  return rows.flatMap((r, i): BookRow[] => {
    const raw = String((r as { phone?: unknown } | null)?.phone ?? "").trim().slice(0, 20);
    if (!/\d{3}/.test(raw.replace(/\D/g, ""))) return [];
    const good = bookPhone(raw), key = good ?? raw;
    if (seen.has(key)) return [];
    seen.add(key);
    const name = String((r as { name?: unknown }).name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    return [{ id: `${i}-${key}`, name, phone: good ? good.slice(2) : raw, sure: !!good && !/^\D*0/.test(raw) && (r as { sure?: unknown }).sure !== false }];
  });
}
