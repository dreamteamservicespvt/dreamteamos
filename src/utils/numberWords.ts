/**
 * A number in words, Telugu and English, with the Indian lakh / crore grouping. Apart from `spokenNumbers` since 2026-12-26: DTS Money needs only
 * these at its start (Nidhi says amounts), and the rules of a voice-over next to them are written with patterns ("(?<!") that a phone's
 * browser before iOS 16.4 refuses. One such pattern in a file the app loads at its start, and the app does not open there at all.
 */

// ── Telugu ────────────────────────────────────────────────────────────────────────────────────────

export const TE_UNITS = ["సున్నా", "ఒకటి", "రెండు", "మూడు", "నాలుగు", "ఐదు", "ఆరు", "ఏడు", "ఎనిమిది", "తొమ్మిది"];
const TE_TEENS = ["పది", "పదకొండు", "పన్నెండు", "పదమూడు", "పద్నాలుగు", "పదిహేను", "పదహారు", "పదిహేడు", "పద్దెనిమిది", "పందొమ్మిది"];
const TE_TENS = ["", "", "ఇరవై", "ముప్పై", "నలభై", "యాభై", "అరవై", "డెబ్బై", "ఎనభై", "తొంభై"];

/** 0–99. `asMultiplier` gives "ఒక" for a trailing one, as in "ఇరవై ఒక వేలు". */
export function teBelow100(n: number, asMultiplier = false): string {
  if (n < 10) return asMultiplier && n === 1 ? "ఒక" : TE_UNITS[n];
  if (n < 20) return TE_TEENS[n - 10];
  const t = Math.floor(n / 10), u = n % 10;
  if (!u) return TE_TENS[t];
  return `${TE_TENS[t]} ${asMultiplier && u === 1 ? "ఒక" : TE_UNITS[u]}`;
}

function teBelow1000(n: number): string {
  if (n < 100) return teBelow100(n);
  const h = Math.floor(n / 100), r = n % 100;
  if (!r) return h === 1 ? "వంద" : `${TE_UNITS[h]} వందలు`;
  return h === 1 ? `నూట ${teBelow100(r)}` : `${TE_UNITS[h]} వందల ${teBelow100(r)}`;
}

/** A place value with its plural, its compound form, and how "one" of it is said. */
function teGroup(count: number, one: string, plural: string, compound: string, rest: string): string {
  const head = count === 1 ? one : `${teBelow100(count, true)} ${rest ? compound : plural}`;
  return rest ? `${head} ${rest}` : head;
}

export function teluguNumberWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  n = Math.floor(n);
  if (n < 1000) return teBelow1000(n);
  if (n < 100000) {
    const t = Math.floor(n / 1000), r = n % 1000;
    return teGroup(t, "వెయ్యి", "వేలు", "వేల", r ? teBelow1000(r) : "");
  }
  if (n < 10000000) {
    const l = Math.floor(n / 100000), r = n % 100000;
    return teGroup(l, "ఒక లక్ష", "లక్షలు", "లక్షల", r ? teluguNumberWords(r) : "");
  }
  const c = Math.floor(n / 10000000), r = n % 10000000;
  const head = c === 1 ? "ఒక కోటి" : `${c < 100 ? teBelow100(c, true) : teluguNumberWords(c)} ${r ? "కోట్ల" : "కోట్లు"}`;
  return r ? `${head} ${teluguNumberWords(r)}` : head;
}

// ── English (Indian grouping) ─────────────────────────────────────────────────────────────────────

export const EN_UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
  "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function enBelow1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${EN_UNITS[Math.floor(n / 100)]} hundred`); n %= 100; }
  if (n >= 20) parts.push(n % 10 ? `${EN_TENS[Math.floor(n / 10)]}-${EN_UNITS[n % 10]}` : EN_TENS[n / 10]);
  else if (n > 0 || parts.length === 0) parts.push(EN_UNITS[n]);
  return parts.join(" ");
}

export function englishNumberWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  n = Math.floor(n);
  if (n < 1000) return enBelow1000(n);
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${englishNumberWords(crore)} crore`);
  if (lakh) parts.push(`${enBelow1000(lakh)} lakh`);
  if (thousand) parts.push(`${enBelow1000(thousand)} thousand`);
  if (n) parts.push(enBelow1000(n));
  return parts.join(" ");
}
