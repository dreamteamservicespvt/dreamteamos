/**
 * A photo of the enquiry book → rows a person checks → leads of this salesperson (owner, 2026-12-26).
 *
 * The photo is read by the app's Gemini keys, as every picture of the ad pipeline is, and is kept nowhere. Nothing is added before she has looked at the
 * numbers: one wrong digit is a stranger who gets our message.
 */
import { claimNumber, fetchNumberLock } from "@/services/numberLock";
import { bookPhone, readBookRows, type BookRow } from "@/utils/waLeads";

const ASK = `This is a photo of a page of an Indian sales office's enquiry book, usually handwritten in English or Telugu.
List every phone number on the page, one row per number, from top to bottom.
Return only JSON: {"rows":[{"name":"","phone":"","sure":true}]}
- phone: the digits exactly as written. Never guess, complete or correct a number. Write ? for a digit you cannot read.
- sure: false when any digit could be read another way.
- name: the person or business written with that number, in English letters. "" when there is none. Never write a remark, a price or a place as the name.
- Leave out numbers that are crossed out. A page without phone numbers: {"rows":[]}`;

export async function readBookPhoto(photo: File): Promise<BookRow[]> {
  const [{ callGeminiWithFallback }, { fileToBase64 }] = await Promise.all([import("@/services/geminiCall"), import("@/utils/fileHelpers")]);
  const data = await fileToBase64(photo);
  const answer = await callGeminiWithFallback(async (ai, model) => ai.models.generateContent({
    model,
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: photo.type || "image/jpeg", data } }, { text: ASK }] }],
    config: { responseMimeType: "application/json", temperature: 0 },
  }), { effort: "fast" });
  return readBookRows(answer.text || "");
}

export type AddOutcome = "added" | "yours" | "taken" | "failed";
export interface Added { id: string; phone: string; outcome: AddOutcome; who?: string }

/**
 * Adds the checked numbers to her leads, a few at a time. A number a colleague holds is never taken over from here, even when My Leads would allow it for
 * one number after 24 hours: a page of a book must not move a colleague's clients in one press.
 */
export async function addBookRows(user: { uid: string; name: string }, rows: BookRow[], mine: ReadonlySet<string>, tell: (done: number) => void): Promise<Added[]> {
  const out: Added[] = [];
  const one = async (r: BookRow): Promise<Added> => {
    const phone = bookPhone(r.phone);
    if (!phone) return { id: r.id, phone: r.phone, outcome: "failed" };
    if (mine.has(phone)) return { id: r.id, phone, outcome: "yours" };
    try {
      const lock = await fetchNumberLock(`+${phone}`);
      if (lock && lock.ownerId !== user.uid) return { id: r.id, phone, outcome: "taken", who: lock.ownerName };
      const got = await claimNumber({ user, phone: `+${phone}`, displayName: r.name });
      if (got.kind === "created" || got.kind === "takeover") return { id: r.id, phone, outcome: "added" };
      if (got.kind === "already_yours") return { id: r.id, phone, outcome: "yours" };
      return { id: r.id, phone, outcome: "taken", who: got.kind === "sale_frozen" ? got.saleByName : got.ownerName };
    } catch (e) {
      console.warn("The number was not added:", e);
      return { id: r.id, phone, outcome: "failed" };
    }
  };
  for (let i = 0; i < rows.length; i += 5) {
    out.push(...await Promise.all(rows.slice(i, i + 5).map(one)));
    tell(out.length);
  }
  return out;
}
