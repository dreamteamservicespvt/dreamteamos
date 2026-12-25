import { cellsOfText, isAadhaar, papersIn, type Cell } from "@/utils/papers";

/**
 * "My details" (owner, 2026-12-25: "take my bank details and cards out, store them, reuse them; whenever I must give or enter them somewhere, copy
 * and paste"): what is kept, how a messy text becomes fields, and how it is shown and copied. Pure; the sealing is in `utils/moneySeal`.
 *
 * What opens an account by itself is never kept, and there is no field for it: CVV, card PIN, UPI PIN, OTP, passwords. A text that holds one: it is
 * left out, and the person is told (`leftOut`). A field typed by hand under such a name is refused (`problemOf`).
 */

export type DetailKind = "bank" | "upi" | "card" | "pan" | "aadhaar" | "passport" | "licence" | "voter" | "vehicle" | "gst" | "address" | "other";
export interface DetailField {
  key: string;
  label: string;
  /** Shown as "•••• 4321" until somebody has said who they are. */
  secret?: boolean;
  /** Needed: without it there is nothing to keep. */
  must?: boolean;
  /** Written in capitals without spaces. */
  code?: boolean;
  digits?: boolean;
  lines?: boolean;
  hint?: string;
  /** For its owner only: never in "Copy all" (a customer ID is asked for by whoever pretends to be the bank). */
  own?: boolean;
}
export interface Detail {
  id: string;
  /** "company" = the four admins; else the uid of the one person. */
  owner: string;
  kind: DetailKind;
  title: string;
  fields: Record<string, string>;
  /** Rows with a name of their own (kind "other"). */
  extras: { label: string; value: string }[];
  /** The ids of its photos: each is a sealed document of its own, fetched when somebody looks. */
  photos: string[];
}
export type DetailDraft = Omit<Detail, "id" | "owner" | "photos">;
export const MAX_PHOTOS = 4;

export const COMPANY = "company";

export const DETAIL_KINDS: { key: DetailKind; label: string; hint: string }[] = [
  { key: "bank", label: "Bank account", hint: "Account number, IFSC" },
  { key: "upi", label: "UPI", hint: "UPI ID and its QR" },
  { key: "card", label: "Card", hint: "Number and valid till" },
  { key: "pan", label: "PAN", hint: "PAN number" },
  { key: "aadhaar", label: "Aadhaar", hint: "Number, name, address" },
  { key: "passport", label: "Passport", hint: "Number and valid till" },
  { key: "licence", label: "Driving licence", hint: "Number and valid till" },
  { key: "voter", label: "Voter ID", hint: "EPIC number" },
  { key: "vehicle", label: "Vehicle RC", hint: "Number, chassis, engine" },
  { key: "gst", label: "GST", hint: "GSTIN, business name" },
  { key: "address", label: "Address", hint: "With PIN code and phone" },
  { key: "other", label: "Something else", hint: "Any name and value" },
];
export const kindLabel = (k: DetailKind): string => DETAIL_KINDS.find((x) => x.key === k)!.label;

export const DETAIL_FIELDS: Record<DetailKind, DetailField[]> = {
  bank: [
    { key: "name", label: "Account holder" },
    { key: "number", label: "Account number", secret: true, must: true, digits: true, code: true },
    { key: "ifsc", label: "IFSC", must: true, code: true, hint: "SBIN0001234" },
    { key: "bank", label: "Bank" },
    { key: "branch", label: "Branch" },
    { key: "type", label: "Account type", hint: "Current or savings" },
    { key: "upi", label: "UPI ID", hint: "name@bank" },
    { key: "cif", label: "Customer ID (CIF)", secret: true, digits: true, code: true, own: true },
    { key: "micr", label: "MICR", digits: true, code: true, own: true },
  ],
  upi: [
    { key: "name", label: "Name" },
    { key: "upi", label: "UPI ID", must: true, hint: "name@bank" },
    { key: "phone", label: "Mobile number", digits: true },
  ],
  card: [
    { key: "name", label: "Name on the card" },
    { key: "number", label: "Card number", secret: true, must: true, digits: true, code: true },
    { key: "expiry", label: "Valid till", hint: "MM/YY" },
    { key: "bank", label: "Bank" },
    { key: "type", label: "Kind of card", hint: "Debit (ATM) or credit" },
  ],
  pan: [
    { key: "name", label: "Name" },
    { key: "pan", label: "PAN", secret: true, must: true, code: true, hint: "ABCDE1234F" },
    { key: "father", label: "Father's name" },
    { key: "dob", label: "Date of birth", hint: "DD/MM/YYYY" },
  ],
  aadhaar: [
    { key: "name", label: "Name" },
    { key: "number", label: "Aadhaar number", secret: true, must: true, digits: true, code: true },
    { key: "dob", label: "Date of birth", hint: "DD/MM/YYYY" },
    { key: "gender", label: "Gender" },
    { key: "address", label: "Address", lines: true },
  ],
  passport: [
    { key: "name", label: "Name" },
    { key: "number", label: "Passport number", secret: true, must: true, code: true, hint: "A1234567" },
    { key: "dob", label: "Date of birth", hint: "DD/MM/YYYY" },
    { key: "issued", label: "Date of issue", hint: "DD/MM/YYYY" },
    { key: "expiry", label: "Valid till", hint: "DD/MM/YYYY" },
    { key: "place", label: "Place of issue" },
    { key: "born", label: "Place of birth" },
  ],
  licence: [
    { key: "name", label: "Name" },
    { key: "number", label: "Licence number", secret: true, must: true, code: true },
    { key: "dob", label: "Date of birth", hint: "DD/MM/YYYY" },
    { key: "expiry", label: "Valid till", hint: "DD/MM/YYYY" },
    { key: "father", label: "Father or husband" },
    { key: "blood", label: "Blood group" },
    { key: "address", label: "Address", lines: true },
  ],
  voter: [
    { key: "name", label: "Name" },
    { key: "number", label: "Voter ID number", secret: true, must: true, code: true, hint: "ABC1234567" },
    { key: "father", label: "Father or husband" },
    { key: "dob", label: "Date of birth", hint: "DD/MM/YYYY" },
    { key: "gender", label: "Gender" },
    { key: "address", label: "Address", lines: true },
  ],
  vehicle: [
    { key: "number", label: "Vehicle number", must: true, code: true, hint: "AP05AB1234" },
    { key: "name", label: "Owner" },
    { key: "chassis", label: "Chassis number", code: true },
    { key: "engine", label: "Engine number", code: true },
    { key: "expiry", label: "Valid till", hint: "DD/MM/YYYY" },
  ],
  gst: [
    { key: "name", label: "Business name" },
    { key: "gstin", label: "GSTIN", must: true, code: true },
    { key: "address", label: "Address", lines: true },
  ],
  address: [
    { key: "name", label: "Name" },
    { key: "address", label: "Address", must: true, lines: true },
    { key: "pin", label: "PIN code", digits: true },
    { key: "phone", label: "Mobile number", digits: true },
  ],
  other: [],
};
/** The one field everybody asks for; "" = all of it together. */
export const MAIN_FIELD: Record<DetailKind, string> = { bank: "", upi: "upi", card: "number", pan: "pan", aadhaar: "number", passport: "number", licence: "number", voter: "number", vehicle: "number", gst: "gstin", address: "", other: "" };
/** Papers that say who somebody is: "Only me" unless they choose otherwise. */
export const isIdentity = (k: DetailKind): boolean => ["pan", "aadhaar", "passport", "licence", "voter"].includes(k);
/** Its secret stands covered, and giving it out asks who is there. */
export const hasSecret = (k: DetailKind): boolean => DETAIL_FIELDS[k].some((f) => f.secret && f.must);

// ── The shapes ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const isIfsc = (v: string): boolean => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v);
export const isPan = (v: string): boolean => /^[A-Z]{5}\d{4}[A-Z]$/.test(v);
export const isUpi = (v: string): boolean => /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}$/.test(v);

/** The last digit of a card number is worked out from the others: one mistyped digit is noticed. */
export function isCardNumber(v: string): boolean {
  if (!/^\d{13,19}$/.test(v) || /^0/.test(v)) return false;
  let sum = 0;
  [...v].reverse().forEach((c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); sum += n > 9 ? n - 9 : n; });
  return sum % 10 === 0;
}

const GST_SET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** A GSTIN too carries its own check letter. */
export function isGstin(v: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) { const p = GST_SET.indexOf(v[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36); }
  return GST_SET[(36 - (sum % 36)) % 36] === v[14];
}

const BANKS: Record<string, string> = {
  SBIN: "State Bank of India", HDFC: "HDFC Bank", ICIC: "ICICI Bank", UTIB: "Axis Bank", KKBK: "Kotak Mahindra Bank", UBIN: "Union Bank of India", PUNB: "Punjab National Bank",
  BARB: "Bank of Baroda", CNRB: "Canara Bank", IDIB: "Indian Bank", IOBA: "Indian Overseas Bank", BKID: "Bank of India", YESB: "Yes Bank", IDFB: "IDFC First Bank", FDRL: "Federal Bank",
  INDB: "IndusInd Bank", CBIN: "Central Bank of India", MAHB: "Bank of Maharashtra", UCBA: "UCO Bank", PSIB: "Punjab and Sind Bank", AUBL: "AU Small Finance Bank", RATN: "RBL Bank",
  KVBL: "Karur Vysya Bank", KARB: "Karnataka Bank", CIUB: "City Union Bank", SIBL: "South Indian Bank", DCBL: "DCB Bank", BDBL: "Bandhan Bank", ESFB: "Equitas Small Finance Bank",
  AIRP: "Airtel Payments Bank", IPOS: "India Post Payments Bank", PYTM: "Paytm Payments Bank", APGV: "Andhra Pradesh Grameena Vikas Bank", HSBC: "HSBC", SCBL: "Standard Chartered Bank", DBSS: "DBS Bank",
};
export const bankOfIfsc = (ifsc: string): string => BANKS[ifsc.slice(0, 4).toUpperCase()] ?? "";
/** As it stands on a card, where no IFSC says whose it is. */
const BANK_WORDS: [RegExp, string][] = [
  [/\bstate\s*bank\b|\bsbi\b/i, BANKS.SBIN], [/\bhdfc\b/i, BANKS.HDFC], [/\bicici\b/i, BANKS.ICIC], [/\baxis\b/i, BANKS.UTIB], [/\bkotak\b/i, BANKS.KKBK], [/\bunion\s*bank\b/i, BANKS.UBIN],
  [/\bpunjab\s*national\b|\bpnb\b/i, BANKS.PUNB], [/\bbank\s*of\s*baroda\b/i, BANKS.BARB], [/\bcanara\b/i, BANKS.CNRB], [/\bindian\s*overseas\b/i, BANKS.IOBA], [/\bindian\s*bank\b/i, BANKS.IDIB], [/\bbank\s*of\s*india\b/i, BANKS.BKID],
  [/\byes\s*bank\b/i, BANKS.YESB], [/\bidfc\b/i, BANKS.IDFB], [/\bfederal\s*bank\b/i, BANKS.FDRL], [/\bindusind\b/i, BANKS.INDB], [/\brbl\b/i, BANKS.RATN], [/\bau\s*small\b/i, BANKS.AUBL], [/\bamerican\s*express\b/i, "American Express"],
];
const bankInWords = (text: string): string => BANK_WORDS.find(([re]) => re.test(text))?.[1] ?? "";
export function cardBrand(number: string): string {
  if (/^4/.test(number)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(number)) return "Mastercard";
  if (/^3[47]/.test(number)) return "Amex";
  if (/^(60|65|81|82|508)/.test(number)) return "RuPay";
  return "";
}

// ── What is never kept ─────────────────────────────────────────────────────────────────────────────────────────────

/** Each with the word a person knows it by, also with its digits right behind it ("cvv123"). "PIN code" of an address is no PIN: six digits, and the word "code" (or a place) beside it. */
const NEVER: [RegExp, string][] = [
  [/\b(?:cvv2?|cvc2?|cvn|csc|security\s*code|card\s*verification)(?![A-Za-z])/i, "CVV"],
  [/\b(?:m-?\s?pin|t-?pin|upi\s*-?\s*pin|atm\s*-?\s*pin|card\s*-?\s*pin|debit\s*pin|secret\s*pin)(?![A-Za-z])/i, "PIN"],
  [/\b(?:otp|one[\s-]*time[\s-]*(?:password|pass\s?code))(?![A-Za-z])/i, "OTP"],
  [/\b(?:pass\s?words?|passwd|pwd|pass\s?code|passphrase)(?![A-Za-z])/i, "password"],
];
/** A bare "PIN 4821": four digits (or five), never a place's six. */
const BARE_PIN = /\bpin(?![A-Za-z])(?!\s*code)\s*(?:no\.?|number)?\s*[:=-]?\s*(?:is\s*)?\d{4,5}\b(?!\d)/i;

/** The other way round: "4821 is my PIN". */
const PIN_AFTER = /(?:^|\D)\d{4,5}\s*(?:is|=)\s*(?:(?:my|your|the|our)\s+)?(?:new\s+)?pin(?![A-Za-z])(?!\s*code)/i;

/** The word for it, when a label or a line speaks of something that is never kept. */
export function neverKept(text: string): string | null {
  for (const [re, word] of NEVER) if (re.test(text)) return word;
  if (BARE_PIN.test(text) || PIN_AFTER.test(text) || /^\s*pin\s*(?:no\.?|number)?\s*$/i.test(text)) return "PIN";
  return null;
}

const SECRET = /\b(?:cvv2?|cvc2?|cvn|csc|security\s*code|card\s*verification|(?:m|t|upi|atm|card|debit|secret)?\s*-?\s*pin|otp|one[\s-]*time[\s-]*\w+|pass\s?words?|passwd|pwd|pass\s?code|passphrase)(?![A-Za-z])/i;
/** How many digits it has. A lone "PIN" may be an address's: six digits stay. */
function lengthOf(word: string, keyword: string): (digits: string) => boolean {
  const most = word === "CVV" ? 4 : word === "OTP" ? 8 : NEVER[1][0].test(keyword) ? 6 : 5, least = word === "CVV" ? 3 : 4;
  return (s) => { const d = s.replace(/[\s-]/g, ""); return /^\d+$/.test(d) && d.length >= least && d.length <= most; };
}
/** "… is your", "… = ", "… as the": what stands before these words is the value itself. */
const SAYS = /(?:\b(?:is|as|was)\b|=)\s*(?:(?:my|your|the|our|a)\b)?[^\d]{0,24}$/i;
/** One word that could be a password: a digit or a sign in it. */
const SHAPED = /^\S*[\d@#$!%&]\S*$/, UPI_LIKE = /^[\w.-]+@[a-z]+$/i;
/**
 * The front of a line whose secret stands BEFORE its word ("482113 is your OTP", "Exp 08/29 123 CVV"), without it. A date, a card's or an
 * account's number stays. Where the value stands behind the word as well as in front, only what touches the word goes. `sure`: the line itself says that
 * this was the value ("is my", "="); without it the next line is still looked at, since a lone number in front may be something else ("Card ending 1111 CVV").
 */
function withoutValueBefore(before: string, word: string, fits: (digits: string) => boolean, behind: boolean): { left: string; sure: boolean } {
  if (word === "password") {
    if (SAYS.test(before)) return { left: "", sure: true };
    const only = tidy(before);
    if (SHAPED.test(only) && !(behind && UPI_LIKE.test(only))) return { left: "", sure: false };
    return { left: behind ? before : before.replace(/(^|\s)\S*[\d@#$!%&]\S*[\s:–-]*$/, "$1"), sure: false };
  }
  let cut = false, sure = false;
  const left = before.replace(/\d{1,2}\s?\/\s?\d{2,4}|\d+(?:[ -]\d+)*/g, (run: string, at: number) => {
    if (run.includes("/")) return run;
    const next = before.slice(at + run.length), touches = /^[^\dA-Za-z]*$/.test(next) || SAYS.test(next);
    // An address's PIN code may stand right before "ATM PIN 4821".
    if (behind && (!touches || (word === "PIN" && run.length > 5 && !SAYS.test(next)))) return run;
    if (fits(run)) { cut = true; sure ||= SAYS.test(next); return ""; }
    // Behind other digits: "4111 1111 1111 1111 123 CVV".
    const last = /^(.*\d)[ -](\d+)$/.exec(run);
    if (!last || !touches || !fits(last[2])) return run;
    const front = last[1].replace(/\D/g, ""), whole = front + last[2];
    // Longer than a phone number, it is a card's or an account's with the secret behind it, also when one digit was misread.
    if (whole.length > 8 && front.length < 14 && !isCardNumber(front)) return run;
    // A card's own last four. Nineteen digits that happen to add up are a card of sixteen and its CVV.
    if (isCardNumber(whole) && (whole.length === 15 || whole.length === 16 || (front.length < 14 && !isCardNumber(front)))) return run;
    cut = true; sure ||= SAYS.test(next);
    return last[1];
  });
  return { left: cut ? left.replace(/(?:^|\s)[^\w\s]*\s*(?:is|as|was)\b[^\d]*$/i, "") : before, sure };
}
/** The lines of a text without what is never kept, wherever its value stands: behind the word, before it, or alone on the next line. Only the secret goes: "Exp 08/29 CVV 123" still says until when the card is good. */
export function withoutSecrets(raw: string): { lines: string[]; leftOut: string[] } {
  const lines: string[] = [], leftOut: string[] = [];
  const gone = (word: string) => { if (!leftOut.includes(word)) leftOut.push(word); };
  let below: { word: string; fits: (s: string) => boolean } | null = null;
  for (const line of raw.replace(/(\d)\s*;\s*/g, "$1\n").split(/\r?\n/)) {
    if (below && tidy(line)) { const { word, fits } = below; below = null; if (fits(tidy(line))) { gone(word); continue; } }
    const said = neverKept(line);
    if (!said) { lines.push(line); continue; }
    if (/\d/.test(line) || said === "password") gone(said);
    const at = SECRET.exec(line);
    if (!at) continue;
    const word = neverKept(at[0]) ?? said, digits = lengthOf(word, at[0]);
    const rest = line.slice(at.index + at[0].length), value = rest.replace(/^\W*(?:is\b)?\W*/i, ""), before = line.slice(0, at.index), words = tidy(value);
    // "Password: abc" has it behind the word; "abc@123 password for net banking" does not.
    const behind = word === "password" ? !!words && (/^\s*(?:[:=]|is\b)/i.test(rest) || SHAPED.test(rest.trim())) : digits(/^\d+(?:[ -]\d+)*/.exec(value)?.[0] ?? "");
    const { left, sure } = withoutValueBefore(before, word, digits, behind);
    if (!behind && !sure) below = { word, fits: word === "password" ? (s) => /^\S+$/.test(s) && !isLabel(s) && (!words || (SHAPED.test(s) && !/^[A-Z]{4}0[A-Z\d]{6}$/i.test(s))) : digits };
    if (tidy(left)) lines.push(left);
  }
  return { lines, leftOut };
}

// ── From a text to fields ──────────────────────────────────────────────────────────────────────────────────────────

const LABEL = {
  name: /^(?:(?:a\/?c|acc(?:oun)?t|account)\s*(?:holder)?(?:'?s)?\s*name|account\s*holder|(?:beneficiary|payee|customer|card\s*holder|cardholder|legal|trade|business|firm|company|full)(?:'?s)?\s*name|beneficiary|name\s*(?:of\s*(?:the\s*)?(?:account\s*holder|beneficiary|business))?)$/i,
  number: /^(?:(?:bank\s*)?(?:a\/?c|acc(?:oun)?t|account)\s*(?:no|num|number|#)?\.?|savings?\s*a\/?c(?:\s*no)?\.?|current\s*a\/?c(?:\s*no)?\.?)$/i,
  ifsc: /^(?:rtgs\s*[/&]?\s*neft\s*)?ifsc?(?:\s*code)?$|^ifs\s*code$/i,
  bank: /^(?:bank|bank\s*name|name\s*of\s*(?:the\s*)?bank)$/i,
  branch: /^(?:branch|branch\s*name|bank\s*branch)$/i,
  type: /^(?:a\/?c|acc(?:oun)?t|account)\s*type$|^type\s*of\s*(?:a\/?c|account)$/i,
  address: /^(?:(?:billing|shipping|delivery|office|home|registered|business|full|postal)\s*)?address$|^addr\.?$/i,
  phone: /^(?:(?:mobile|phone|contact|cell|mob|ph|tel|whatsapp|gpay|phone\s?pe|google\s*pay|paytm)\s*(?:no|num|number)?\.?)$/i,
  pin: /^(?:pin|postal|zip)\s*-?\s*code$|^pincode$/i,
  cif: /^(?:cif|cust(?:omer)?)\s*(?:no|id|number)?\.?$/i,
  micr: /^micr(?:\s*(?:code|no))?\.?$/i,
} as const;
type Label = keyof typeof LABEL;
/** Labels whose value is found by its shape; they only end an address or a name. */
const OTHER_LABEL = /^(?:card\s*(?:no|number)|debit\s*card|credit\s*card|valid\s*(?:thru|till|upto|up\s*to|from)|exp(?:iry|ires)?(?:\s*date)?|pan(?:\s*(?:no|number|card))?|gst(?:in)?(?:\s*(?:no|number))?|upi(?:\s*id)?|vpa|micr(?:\s*code)?|email|e-?mail|cif(?:\s*(?:no|number))?|customer\s*id|swift(?:\s*code)?|date.*)\.?$/i;

const tidy = (s: string): string => s.replace(/[\u{00a0}\u{2000}-\u{200b}]/gu, " ").replace(/\s+/g, " ").trim().replace(/^[\s:;,.|*•<>–—-]+|[\s:;,|*•<>–—-]+$/g, "");

/** "IFSC Code : SBIN0001234" → its label and its value. A label alone on its line has its value on the next one. */
function labelled(line: string): { label: Label | "other"; value: string } | null {
  const cut = /^\s*[*•\-–\d.)]{0,3}\s*([A-Za-z][A-Za-z/.'& #-]{0,34}?)\s*(?:[:=]|\s[-–—]\s|\.\s*:)\s*(.*)$/.exec(line);
  const as = (label: string, value: string) => {
    const l = tidy(label);
    for (const key of Object.keys(LABEL) as Label[]) if (LABEL[key].test(l)) return { label: key, value: tidy(value) };
    return OTHER_LABEL.test(l) ? { label: "other" as const, value: tidy(value) } : null;
  };
  if (cut) return as(cut[1], cut[2]);
  // Without a colon: "A/c no 1234", "IFSC SBIN0001234", "Branch Kakinada".
  const words = tidy(line).split(" ");
  for (let n = Math.min(5, words.length); n > 0; n--) {
    const hit = as(words.slice(0, n).join(" "), words.slice(n).join(" "));
    // "Name" and "Bank" begin too many ordinary sentences.
    if (hit && (n === words.length || /\d/.test(hit.value) || ["branch", "address"].includes(hit.label) || (hit.label === "name" && n > 1))) return hit;
  }
  return null;
}

/** A line that is a label and nothing else: what stands beside it, however far, is its value. */
export const isLabel = (s: string): boolean => { const l = tidy(s); return Object.values(LABEL).some((re) => re.test(l)) || OTHER_LABEL.test(l); };
/** "IFSC : SBIN…": it brings its own label. */
export const bringsLabel = (s: string): boolean => { const h = labelled(s); return !!h && !!h.value; };

const onlyDigits = (s: string): string => s.replace(/\D/g, "");
/** Ten digits as India writes them, with or without +91. */
export const asPhone = (s: string): string => { const d = onlyDigits(s).replace(/^(?:0091|91|0)(?=[6-9]\d{9}$)/, ""); return /^[6-9]\d{9}$/.test(d) ? d : ""; };

const looksLikeName = (s: string): boolean => /^[A-Za-z][A-Za-z.&' -]{2,60}$/.test(s) && !labelledWord(s);
const labelledWord = (s: string): boolean => /\b(?:bank|branch|account|ifsc|card|valid|debit|credit|thru|passbook|statement|savings|current|govt|government|income|tax|department|india|upi|visa|mastercard|rupay|platinum|classic|gold|signature|permanent|number|cheque|payable|bearer|date)\b/i.test(s);

export interface ReadDetails {
  drafts: DetailDraft[];
  /** What was in the text and is not kept: "CVV", "PIN" … */
  leftOut: string[];
  /** Fields that were judged, not read ("bank.name"): shown with "Check this". Absent = none. */
  unsure?: string[];
}

/** Words of a sentence, never of the name an account is in. */
const SPEAKS = /\b(?:hi|hello|hey|dear|please|pls|plz|kindly|send|sent|pay|paid|payment|transfer|deposit|here|below|above|this|these|is|are|my|our|your|the|for|from|to|details?|amount|money|thanks|thank|you|ok|okay|sir|madam|anna|bro|garu|name|share|use|urgent|today|tomorrow)\b/i;
/** People send "Dream Team Services / State Bank of India / A/c no …": the first line, with no word before it, is whose account it is. */
const nameOnTop = (lines: string[], plain: string[]): string => {
  const top = tidy(lines.find((l) => tidy(l)) ?? ""), words = top.split(" ").length;
  return top === plain[0] && words >= 2 && words <= 6 && looksLikeName(top) && !SPEAKS.test(top) ? top : "";
};

/**
 * A message, a passbook page or a card as somebody pasted it or the camera read it → what can be kept of it. `cells`: the lines of a photo with their
 * places (`utils/papers`).
 */
export function readDetails(raw: string, cells?: Cell[]): ReadDetails {
  const { lines, leftOut } = withoutSecrets(raw.slice(0, 6000));

  const said: Partial<Record<Label, string>> = {};
  const address: string[] = [];
  let into: Label | "other" | null = null;
  const plain: string[] = [];
  for (const line of lines) {
    if (!tidy(line)) { if (address.length) into = null; continue; }
    const hit = labelled(line);
    if (hit) {
      into = hit.label;
      if (hit.label === "address") { if (hit.value) address.push(hit.value); } else if (hit.label !== "other" && hit.value) { said[hit.label] ??= hit.value; into = null; }
      else if (hit.value) into = null;
      continue;
    }
    if (into === "address") { address.push(tidy(line)); continue; }
    if (into && into !== "other") { said[into] ??= tidy(line); into = null; continue; }
    into = null;
    plain.push(tidy(line));
  }

  const text = lines.join("\n"), upper = text.toUpperCase();
  const gst = (upper.match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/g) ?? []).find(isGstin) ?? "";
  const pan = (upper.match(/\b[A-Z]{5}\d{4}[A-Z]\b/g) ?? []).find((p) => !gst.includes(p)) ?? "";
  const papers = papersIn(cells ? cells.filter((c) => !neverKept(c.text)) : cellsOfText(text)), whose = papers.some((p) => p.kind !== "pan");
  // The fifth letter of an IFSC is always a zero; a camera often reads an O.
  const ifscAt = /\b([A-Z]{4})[0O]([A-Z0-9]{6})\b/.exec(upper.split("\n").map((l) => l.replace(/(IFSC?\s*(?:CODE)?\s*[:.=-]?\s*[A-Z]{4})\s+([0O])/, "$1$2")).join("\n").replace(/\b(?:ACCOUNT|BUSINESS)\b/g, " "));
  const ifsc = ifscAt && /\d/.test(ifscAt[2]) ? `${ifscAt[1]}0${ifscAt[2]}` : "";
  const upis = [...new Set((text.match(/[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}\b(?!\.[A-Za-z])/g) ?? []).filter(isUpi))];

  const runs = [...text.matchAll(/(?:^|[^\w@.])((?:\d[ -]?){8,18}\d)(?![\w@])/g)].map((m) => onlyDigits(m[1]));
  const phone = asPhone(said.phone ?? "") || runs.map(asPhone).find((p, i) => p && /^(?:91)?[6-9]\d{9}$/.test(runs[i])) || "";
  const saidNumber = onlyDigits((said.number ?? "").replace(/[A-Za-z].*$/, ""));
  const card = runs.find((r) => r !== saidNumber && r.length >= 15 && isCardNumber(r) && cardBrand(r) && !(ifsc && !/card|valid|exp/i.test(text))) ?? "";
  const hasNumber = saidNumber.length >= 9 && saidNumber.length <= 18;
  const number = hasNumber ? saidNumber : ifsc ? runs.find((r) => r.length >= 9 && r.length <= 18 && r !== card && r !== phone && asPhone(r) !== phone) ?? "" : "";
  const till = /(?:^|[^\d/])(0[1-9]|1[0-2])\s*[/-]\s*(?:20)?(\d{2})(?![\d/-])/g;
  const dates = card ? [...text.matchAll(till)].map((m) => `${m[1]}/${m[2]}`) : [];
  const expiry = dates.sort((a, b) => (a.slice(3) + a.slice(0, 2) < b.slice(3) + b.slice(0, 2) ? 1 : -1))[0] ?? "";
  const bankSaid = said.bank || bankInWords(text) || Object.values(BANKS).find((b) => upper.includes(b.toUpperCase())) || "";
  const bank = (ifsc && bankOfIfsc(ifsc)) || bankSaid;
  if (said.name) said.name = said.name.replace(/^m\/?rs\b/i, "Mrs");
  const name = said.name && looksLikeName(said.name.replace(/^(?:mr|mrs|ms|m\/s)\.?\s+/i, "")) ? said.name : said.name && !/\d{5}/.test(said.name) ? said.name : "";
  // On a card the name stands without a label, in capitals, below the number.
  const onCard = card ? plain.filter((l) => looksLikeName(l) && l === l.toUpperCase() && l.includes(" ")).pop() ?? "" : "";
  const type = /current/i.test(said.type ?? "") ? "Current" : /saving/i.test(said.type ?? "") ? "Savings" : /\bcurrent\s*(?:a\/?c|acc)/i.test(text) ? "Current" : /\bsavings?\s*(?:a\/?c|acc|bank)/i.test(text) ? "Savings" : "";

  // Only of a text: in a photo the top line is the bank's own, and a photo is kept without a look.
  const top = !name && !cells && !papers.length && !card ? nameOnTop(lines, plain) : "";
  const drafts: DetailDraft[] = [];
  const add = (kind: DetailKind, fields: Record<string, string>) => {
    const kept = Object.fromEntries(Object.entries(fields).filter(([, v]) => v));
    drafts.push({ kind, fields: kept, extras: [], title: usualTitle({ kind, fields: kept }) });
  };
  for (const p of papers) { add(p.kind, { ...p.fields, name: p.fields.name || name }); }
  const cif = onlyDigits(said.cif ?? ""), micr = onlyDigits(said.micr ?? "");
  if ((number || ifsc) && !(whose && !ifsc)) add("bank", { name: name || top, number, ifsc, bank, branch: said.branch ?? "", type, upi: upis[0] ?? "", cif: cif.length > 4 && cif !== number ? cif : "", micr: micr.length === 9 ? micr : "" });
  for (const upi of upis.slice(number || ifsc ? 1 : 0)) add("upi", { name, upi, phone });
  const sort = /\bcredit\b/i.test(text) && !/\bdebit\b/i.test(text) ? "Credit" : /\bdebit\b|\batm\b/i.test(text) ? "Debit (ATM)" : /\b(?:prepaid|forex)\b/i.test(text) ? "Prepaid" : "";
  // The sixteen digits on an Aadhaar's edge are its virtual number.
  if (card && !whose) add("card", { name: onCard || name, number: card, expiry, bank: number || ifsc ? "" : bankSaid, type: sort });
  if (gst) add("gst", { name, gstin: gst, address: address.join(", ") });
  if (pan && !papers.some((p) => p.kind === "pan")) add("pan", { name, pan });
  const where = address.join(", ") || (drafts.length === 0 ? addressIn(plain) : "");
  if (where && !gst && !whose) {
    const pin = onlyDigits(said.pin ?? "") || (/\b([1-8]\d{2}\s?\d{3})\b(?!.*\b[1-8]\d{5}\b)/.exec(where)?.[1].replace(/\s/g, "") ?? "");
    add("address", { name: drafts.length ? "" : name, address: where, pin, phone: drafts.some((d) => d.fields.phone) ? "" : phone });
  }
  return top && drafts.some((d) => d.kind === "bank") ? { drafts, leftOut, unsure: ["bank.name"] } : { drafts, leftOut };
}

/** An address nobody called one: lines that end in a PIN code. */
function addressIn(plain: string[]): string {
  const end = plain.findIndex((l) => /(?:^|[^\d])[1-8]\d{2}\s?\d{3}(?:\D*)$/.test(l));
  return end < 0 ? "" : plain.slice(Math.max(0, end - 4), end + 1).filter((l) => !asPhone(l)).join(", ");
}

// ── Checked, shown, copied ─────────────────────────────────────────────────────────────────────────────────────────

export const lastFour = (v: string): string => v.replace(/\s/g, "").slice(-4);

/** What it is called when nobody gives it a name: "HDFC Bank 4321". */
export function usualTitle({ kind, fields: f }: Pick<Detail, "kind" | "fields">): string {
  const by: Record<DetailKind, string> = {
    bank: `${f.bank || (f.ifsc && bankOfIfsc(f.ifsc)) || "Bank account"}${f.number ? ` ${lastFour(f.number)}` : ""}`,
    upi: f.upi ? `UPI ${f.upi}` : "UPI",
    card: `${f.bank || cardBrand(f.number ?? "") || "Card"}${/^credit/i.test(f.type ?? "") ? " credit card" : /^debit/i.test(f.type ?? "") ? " debit card" : f.bank ? " card" : ""}${f.number ? ` ${lastFour(f.number)}` : ""}`,
    pan: f.name ? `PAN ${f.name}` : "PAN", gst: f.name ? `GST ${f.name}` : "GST",
    aadhaar: f.name ? `Aadhaar ${f.name}` : "Aadhaar", passport: f.name ? `Passport ${f.name}` : "Passport", licence: f.name ? `Licence ${f.name}` : "Driving licence", voter: f.name ? `Voter ID ${f.name}` : "Voter ID",
    vehicle: f.number ? `Vehicle ${f.number}` : "Vehicle RC", address: f.name || "Address", other: "",
  };
  return by[kind].slice(0, 60);
}

/** A field as it is kept: codes without spaces and in capitals, the rest only trimmed. */
export function cleanField(field: DetailField, value: string): string {
  if (field.key === "phone") return asPhone(value) || value.trim();
  if (field.hint === "DD/MM/YYYY") { const m = /^\s*(\d{1,2})\s*[/\-. ]\s*(\d{1,2})\s*[/\-. ]\s*(\d{4})\s*$/.exec(value); return m ? `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3]}` : value.trim(); }
  if (field.key === "expiry") { const m = /^\s*(\d{1,2})\s*[/\-. ]?\s*(?:20)?(\d{2})\s*$/.exec(value); return m ? `${m[1].padStart(2, "0")}/${m[2]}` : value.trim(); }
  if (field.key === "upi") return value.replace(/\s/g, "");
  if (field.code) return value.replace(/[\s-]/g, "").toUpperCase();
  return field.lines ? value.trim().slice(0, 400) : value.replace(/\s+/g, " ").trim().slice(0, 120);
}

/** What is wrong with one field, in words; null = right, or empty and not needed. */
export function fieldProblem(kind: DetailKind, field: DetailField, raw: string): string | null {
  const v = cleanField(field, raw);
  if (!v) return field.must ? `Type the ${field.label === "IFSC" || field.label === "PAN" || field.label.startsWith("UPI") || field.label === "GSTIN" ? field.label : field.label.toLowerCase()}.` : null;
  if (field.key === "number" && kind === "card") return isCardNumber(v) ? null : "This card number has a wrong digit. Look at the card once more.";
  if (field.key === "number" && kind === "aadhaar") return isAadhaar(v) ? null : "This Aadhaar number has a wrong digit. Look at the card once more.";
  if (field.key === "number" && kind === "passport") return /^[A-Z]\d{7}$/.test(v) ? null : "A passport number is one letter and seven digits.";
  if (field.key === "number" && kind !== "bank") return /^[A-Z0-9/]{5,20}$/.test(v) ? null : "This number does not look complete.";
  if (field.key === "dob" && /^\d{4}$/.test(v)) return null; // some cards print only the year
  if (field.hint === "DD/MM/YYYY") return /^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/(19|20)\d{2}$/.test(v) ? null : "A date is written like 25/08/2031.";
  if (field.key === "number") return /^\d{6,18}$/.test(v) ? null : "An account number has 6 to 18 digits.";
  if (field.key === "ifsc") return isIfsc(v) ? null : "An IFSC has 11 letters and digits, and the fifth is a zero: SBIN0001234.";
  if (field.key === "upi") return isUpi(v) ? null : "A UPI ID looks like name@bank.";
  if (field.key === "pan") return isPan(v) ? null : "A PAN looks like ABCDE1234F.";
  if (field.key === "gstin") return isGstin(v) ? null : "This GSTIN has a wrong letter or digit.";
  if (field.key === "expiry") return /^(0[1-9]|1[0-2])\/\d{2}$/.test(v) ? null : "Valid till: month and year, like 08/29.";
  if (field.key === "phone") return asPhone(v) ? null : "A mobile number has 10 digits.";
  if (field.key === "pin") return /^[1-8]\d{5}$/.test(v.replace(/\s/g, "")) ? null : "A PIN code has 6 digits.";
  return null;
}

/** Ready to be kept, or what is wrong and at which field. */
export function checkDetail(draft: DetailDraft): { ok: DetailDraft } | { problem: string; at?: string } {
  const fields: Record<string, string> = {};
  for (const f of DETAIL_FIELDS[draft.kind]) {
    const problem = fieldProblem(draft.kind, f, draft.fields[f.key] ?? "");
    if (problem) return { problem, at: f.key };
    const v = cleanField(f, draft.fields[f.key] ?? "");
    if (v) fields[f.key] = v;
  }
  const extras = draft.extras.map((x) => ({ label: x.label.replace(/\s+/g, " ").trim().slice(0, 40), value: x.value.trim().slice(0, 400) })).filter((x) => x.label || x.value).slice(0, 12);
  for (const x of extras) {
    if (!x.value) return { problem: `Type what stands under "${x.label}".` };
    if (!x.label) return { problem: "Give the row a name, or take it out." };
  }
  if (draft.kind === "other" && !extras.length) return { problem: "Type at least one name and its value." };
  const title = draft.title.replace(/\s+/g, " ").trim().slice(0, 60) || usualTitle({ kind: draft.kind, fields });
  if (!title) return { problem: "Give it a name, so that you find it again.", at: "title" };
  // Looked at with its label: "Card PIN" as a row's name, "CVV 123" in the name of the whole.
  for (const s of [title, ...Object.values(fields), ...extras.flatMap((x) => [x.label, `${x.label} ${x.value}`, x.value])]) {
    const word = neverKept(s);
    if (word) return { problem: `A ${word} is never kept here: whoever sees it can take the money. Take it out.` };
  }
  return { ok: { kind: draft.kind, title, fields, extras } };
}

export interface DetailRow { key: string; label: string; value: string; /** As people read it: "1234 5678 …". */ shown: string; secret: boolean }

const spaced = (v: string): string => v.replace(/(.{4})(?=.)/g, "$1 ");
/** The rows of one, as they are shown and copied. What is copied is the bare value: a bank's form takes no spaces. */
export function detailRows(d: DetailDraft): DetailRow[] {
  return [
    ...DETAIL_FIELDS[d.kind].filter((f) => d.fields[f.key]).map((f) => ({ key: f.key, label: f.label, value: d.fields[f.key], shown: f.key === "number" && f.digits ? spaced(d.fields[f.key]) : d.fields[f.key], secret: !!f.secret })),
    ...d.extras.map((x, i) => ({ key: `x${i}`, label: x.label, value: x.value, shown: x.value, secret: false })),
  ];
}
export const masked = (row: DetailRow): string => (row.secret ? `•••• ${lastFour(row.value)}` : row.shown);

/** Everything in one text, to be pasted into a message. A card's number is never in it: nobody is sent a card. */
export function wholeText(d: DetailDraft): string {
  return detailRows(d).filter((r) => !(d.kind === "card" && r.key === "number") && !DETAIL_FIELDS[d.kind].find((f) => f.key === r.key)?.own).map((r) => `${r.label}: ${r.value}`).join("\n");
}

/** The line under its name in the list. */
export function detailLine(d: DetailDraft): string {
  const f = d.fields;
  if (d.kind === "bank") return [f.number && `•••• ${lastFour(f.number)}`, f.ifsc].filter(Boolean).join(" · ");
  if (d.kind === "card") return [f.number && `•••• ${lastFour(f.number)}`, f.expiry && `till ${f.expiry}`].filter(Boolean).join(" · ");
  if (d.kind === "vehicle") return [f.number, f.expiry && `till ${f.expiry}`].filter(Boolean).join(" · ");
  if (hasSecret(d.kind) && d.kind !== "pan") return [f.number && `•••• ${lastFour(f.number)}`, f.expiry && `till ${f.expiry}`].filter(Boolean).join(" · ");
  if (d.kind === "pan") return `•••• ${lastFour(f.pan ?? "")}`;
  return f.upi || f.gstin || f.address || d.extras.map((x) => x.label).join(", ") || kindLabel(d.kind);
}

/** What a UPI app reads out of a QR. An amount and a word are filled in for the payer. */
export function upiLink(upi: string, name = "", amount = 0, note = ""): string {
  const q = [["pa", upi], ["pn", name], ["am", amount > 0 ? amount.toFixed(2) : ""], ["cu", "INR"], ["tn", note.slice(0, 50)]].filter(([, v]) => v);
  return `upi://pay?${q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`).join("&")}`;
}
/** "upi://pay?pa=…" out of a QR in a picture. */
export function readUpiLink(raw: string): DetailDraft | null {
  const m = /^upi:\/\/pay\?(.+)$/i.exec(raw.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[1]), upi = (q.get("pa") ?? "").trim();
  if (!isUpi(upi)) return null;
  const fields: Record<string, string> = { upi, ...(q.get("pn") ? { name: q.get("pn")!.trim().slice(0, 80) } : {}) };
  return { kind: "upi", fields, extras: [], title: usualTitle({ kind: "upi", fields }) };
}

const plainOf = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}@]+/gu, " ").trim();
/** "State Bank of India" is asked for as "SBI". */
const initials = (bank: string): string => (bank.split(/\s+/).length > 2 ? bank.split(/\s+/).filter((w) => !/^(of|and|the|ltd)$/i.test(w)).map((w) => w[0]).join("") : "");
const FILLERS = new Set("a an the my mine our please show open give me find get tell copy need want what is whats number numbers no detail details account ac id naa na mana maa ma nadi kavali chupinchu chupinchandi ivvu cheppu open cheyyi enti yokka of for to and".split(" "));
/** What was said, as it is looked for: "my HDFC account number" → "hdfc". */
export const spokenSearch = (said: string): string => {
  const words = plainOf(said.replace(/\ba\.?\s?t\.?\s?m\b/gi, "atm").replace(/\ba[ad]+h?a+r\b/gi, "aadhaar").replace(/\bpass\s?book\b/gi, "bank")).split(" ").filter((w) => w && !FILLERS.has(w));
  return words.join(" ") || (/\baccount\b/i.test(said) ? "bank" : "");
};
/**
 * By name, kind, bank or the last digits. Every word has to be somewhere. Of what is masked only the four digits everybody sees are looked at: else whoever
 * holds the open app could find out a full number digit by digit.
 */
export function findDetails<T extends DetailDraft>(all: T[], words: string): T[] {
  const wanted = plainOf(words).split(" ").filter(Boolean);
  if (!wanted.length) return all;
  return all.filter((d) => { const hay = plainOf([d.title, kindLabel(d.kind), ...DETAIL_FIELDS[d.kind].map((f) => (f.secret ? lastFour(d.fields[f.key] ?? "") : d.fields[f.key] ?? "")), initials(d.fields.bank ?? ""), ...d.extras.flatMap((x) => [x.label, x.value])].join(" ")); return wanted.every((w) => hay.includes(w)); });
}
/** The most used first; what was never used by name. */
export const byUse = <T extends Detail>(all: T[], uses: Record<string, number>): T[] =>
  [...all].sort((a, b) => (uses[b.id] ?? 0) - (uses[a.id] ?? 0) || a.title.localeCompare(b.title));

/** What came out of the seal, made safe again: another version of the app may have written it. */
export function toDetail(id: string, owner: string, raw: unknown): Detail | null {
  const r = raw as Partial<DetailDraft> | null;
  if (!r || typeof r !== "object" || !DETAIL_KINDS.some((k) => k.key === r.kind)) return null;
  const fields = Object.fromEntries(Object.entries(r.fields ?? {}).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1]));
  const extras = Array.isArray(r.extras) ? r.extras.filter((x) => typeof x?.label === "string" && typeof x?.value === "string").map((x) => ({ label: x.label, value: x.value })) : [];
  const photos = (r as { photos?: unknown }).photos;
  return { id, owner, kind: r.kind!, title: typeof r.title === "string" && r.title ? r.title : kindLabel(r.kind!), fields, extras, photos: Array.isArray(photos) ? photos.filter((p): p is string => typeof p === "string").slice(0, MAX_PHOTOS) : [] };
}
