import { uploadToCloudinary } from "@/services/cloudinary";

/**
 * A payment screenshot for a money entry (2026-12-21, "like attaching a screenshot"): the picture goes to Cloudinary
 * and the app's own Gemini keys read it (the `fast` effort) so the form can fill the amount, day and who was paid.
 * The reading is advice: it never throws, waits at most 25 s, and the person checks every field before saving.
 */

export interface ReceiptReading {
  amount: number | null;
  /** `yyyy-MM-dd` */
  date: string | null;
  /** `paid` = money went out of the person's account; `received` = it came in. */
  direction: "paid" | "received" | null;
  party: string | null;
  note: string | null;
}

export const EMPTY_READING: ReceiptReading = { amount: null, date: null, direction: null, party: null, note: null };

const PROMPT = `This is a screenshot or photo of ONE payment (UPI app, bank message, cheque or a receipt). Read it and answer with JSON only:
{"amount": number or null, "date": "yyyy-MM-dd" or null, "direction": "paid" or "received" or null, "party": string or null, "note": string or null}
- amount: the rupees of this payment, digits only (no symbol, no commas); null when it failed, was cancelled or is still pending.
- direction: "paid" when the person who took the screenshot sent the money, "received" when they got it.
- party: the name of the other side (the shop, person or business), as printed; null if not shown.
- note: what it was for, only if the screenshot says (a UPI remark or item), at most 8 words.
Use null for anything you cannot read with confidence. Never guess a number.`;

/** Parse the model's answer defensively: wrong types become null, a silly amount or date is dropped. */
export function readingFrom(text: string | undefined | null): ReceiptReading {
  if (!text) return EMPTY_READING;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
  } catch {
    return EMPTY_READING;
  }
  const amount = Number(raw.amount);
  const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
  const clean = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return {
    amount: Number.isFinite(amount) && amount > 0 && amount <= 100_000_000 ? Math.round(amount * 100) / 100 : null,
    date,
    direction: raw.direction === "paid" || raw.direction === "received" ? raw.direction : null,
    party: clean(raw.party, 100),
    note: clean(raw.note, 120),
  };
}

export async function readReceipt(file: File): Promise<ReceiptReading> {
  try {
    const reading = (async () => {
      const [{ callGeminiWithFallback }, { fileToBase64 }] = await Promise.all([import("@/services/geminiService"), import("@/utils/fileHelpers")]);
      const data = await fileToBase64(file);
      const response = await callGeminiWithFallback(async (ai, model) => ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: file.type || "image/png", data } }, { text: PROMPT }] }],
        config: { responseMimeType: "application/json", temperature: 0 },
      }), { effort: "fast" });
      return readingFrom(response.text);
    })();
    const timeout = new Promise<ReceiptReading>((resolve) => setTimeout(() => resolve(EMPTY_READING), 25_000));
    return await Promise.race([reading, timeout]);
  } catch (err) {
    console.warn("The payment screenshot could not be read (it can still be attached):", err);
    return EMPTY_READING;
  }
}

/** Upload + read in parallel; only the upload can fail the attach. */
export async function attachReceipt(file: File, onProgress?: (pct: number) => void): Promise<{ url: string; reading: ReceiptReading }> {
  const [url, reading] = await Promise.all([uploadToCloudinary(file, onProgress), readReceipt(file)]);
  return { url, reading };
}
