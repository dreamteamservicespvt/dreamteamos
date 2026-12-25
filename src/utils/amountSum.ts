/**
 * ── The amount as a small sum: 120+45, 3×20 (2026-12-25) ──
 *
 * Two bills paid together, three teas at 20: people did that in the phone's calculator and typed the answer. The form's own number pad
 * (`components/money/NumberPad`) keeps what was typed as a short text of digits, one point and + − ×, and this file says what a key makes of it and
 * what it comes to. × goes before + and −, as on every phone. Worked out in paise, so 0.1 + 0.2 is 0.3. Pure.
 */
export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "+" | "-" | "*" | "back" | "clear";

const SIGNS = "+-*";
/** Nine digits before the point: 99 crore. More is a slip of the thumb. */
const WHOLE = 9, LONGEST = 60;

const lastPart = (sum: string): string => sum.slice(Math.max(...[...SIGNS].map((s) => sum.lastIndexOf(s))) + 1);

/** Is there anything to work out, or is it one plain number? */
export const isSum = (sum: string): boolean => /\d[+\-*]/.test(sum);

/** What the text is after one more key. A key that would make nonsense changes nothing. */
export function press(sum: string, key: PadKey): string {
  if (key === "clear") return "";
  if (key === "back") return sum.slice(0, -1);
  const part = lastPart(sum), end = sum.slice(-1);
  if (key.length === 1 && SIGNS.includes(key)) {
    if (!sum) return sum;
    // "120." or a sign that was the wrong one: put right, not refused.
    return end === "." || SIGNS.includes(end) ? (sum.slice(0, -1) ? sum.slice(0, -1) + key : sum) : sum.length < LONGEST ? sum + key : sum;
  }
  if (sum.length >= LONGEST) return sum;
  if (key === ".") return part.includes(".") ? sum : sum + (part ? "." : "0.");
  const [whole, paise] = part.split(".");
  if (paise !== undefined) return paise.length >= 2 ? sum : sum + key;
  if (whole === "0") return sum.slice(0, -1) + key;
  return whole.length >= WHOLE ? sum : sum + key;
}

/** What it comes to, as the amount field holds it ("165", "82.5"); "" while there is nothing. A sign at the end waits for its number. */
export function totalOf(sum: string): string {
  if (!isSum(sum)) return sum;
  const text = sum.replace(/[+\-*]+$/, "");
  let total = 0;
  for (const term of text.match(/[+-]?[^+-]+/g) ?? []) {
    const less = term.startsWith("-");
    // Each factor as a whole number of paise; a product of two then has 10,000 for a rupee.
    const paise = term.replace(/^[+-]/, "").split("*").map((n) => Math.round((Number(n) || 0) * 100)).reduce((a, b) => (a * b) / 100);
    total += less ? -paise : paise;
  }
  const rounded = Math.round(total);
  return rounded === 0 ? "0" : String(rounded / 100);
}

/** As it is read: "120 + 45", "3 × 20", with the signs people know. */
export const sumInWords = (sum: string, group: (digits: string) => string = (d) => d): string =>
  sum.replace(/[\d.]+/g, group).replace(/[+\-*]/g, (s) => ` ${s === "*" ? "×" : s === "-" ? "\u2212" : "+"} `).trim();
