import { readDate } from "@/utils/bankStatement";
import type { LedgerLine } from "@/utils/moneyAccounts";

/**
 * ── A bank's message becomes an entry (2026-12-25, owner: "features that save time") ──
 * "Rs.500.00 debited from A/c XX1234 on 24-12-26 to RAJU STORES": shared into the app, marked in another app, or pasted. Read here on the phone by plain rules; it
 * goes to nobody. No bank is known by name: what counts is which word comes first (debited, credited …) and which figure is not a balance.
 *
 * The app does NOT read the phone's messages by itself: Google blocks, in India, the install of every app from a browser that may (Play Protect), and then
 * there would be no DTS Money for Android at all.
 */
export interface BankMessage {
  amount: number;
  out: boolean;
  /** Who was paid, or who paid; "" when it does not say. */
  party: string;
  date: string;
  /** The message names the day itself; else it is today's. */
  dated: boolean;
  /** The last digits of the account or card it speaks of; "" when it does not say. */
  tail: string;
  /** Cash taken out of a machine, or put in: money that only changes its place. */
  cash: boolean;
  /** Two figures could be the amount. */
  unsure: boolean;
}
export type NotAMessage = "otp" | "failed" | "ahead" | "card" | "none";
/** Why nothing is filled in. */
export const NOT_READ: Record<NotAMessage, string> = {
  otp: "This message has a one-time code. Nothing was read, and nothing was kept.",
  failed: "This payment did not go through, so there is nothing to add.",
  ahead: "This is not paid yet: it only says what is due or asked for.",
  card: "This is a card bill being paid. Add it as an expense from the bank.",
  none: "No payment was found in this text. Paste the whole message from the bank or the UPI app.",
};

const FIGURE = /(?:₹|\brs\b\.?|\brs(?=\d)|\binr\b)\s*[:.]?\s*(\d[\d,]*(?:\.\d{1,2})?)|\b(?:debited|credited)\s+(?:by|with|for)\s+(\d[\d,]*(?:\.\d{1,2})?)/gi;
/** What stands just before a figure that is not the payment. */
const NOT_THIS = /(bal(ance)?|avl|avbl|available|limit|lmt|due|charges?|fee|cashback|upto|up to)\b[^\d₹]{0,18}$/i;
/** A bank's charge and a cash-back are the payment itself when no other figure is there. */
const NEVER_THIS = /(bal(ance)?|avl|avbl|available|limit|lmt|due|upto|up to)\b[^\d₹]{0,18}$/i;
const OUT = /\bdebited\b|\bsent\b|\bpaid\b|\bspent\b|\bwithdrawn\b|\bwithdrawal\b|\bwdl\b|\bdeducted\b|\bpurchase\b|\btransferred\b|\btransfer of\b|\bdr\b/i;
const IN = /\bcredited\b|\breceived\b|\bdeposited\b|\brefund(ed)?\b|\breversed\b|\bpaid (to )?you\b|\bsent you\b|\bcr\b/i;
/** From here on the bank only says what to do when it was somebody else. */
const REST = /\b(?:if )?not (?:you|u|done|by you|initiated|requested)\b|\bto (?:report|block|dispute)\b|\bcall\s+(?:us|\d)|\bsms\s+[a-z]|\b(?:never|do not|don'?t) share\b/i;

/** Not paid yet. */
const AHEAD = /\bwill be\b|\brequest(?:ed|ing|s)?\b(?! id)|\b(?:is|amount|amt|total|min(?:imum)?) due\b|\bdue (?:on|date|by)\b|\boverdue\b|\bupcoming\b|\bscheduled\b|\bpre-?approved\b|\b(?:get|avail|apply)\b.{0,40}\bloan\b/i;
/** "EMI of Rs 5,000 debited. Next EMI due on 05-01-27": the second sentence is about another month. */
const NEXT_ONE = /(^|[.;,\n]\s*)(?:your |the )?next\b[^;\n]*/gi;

/** Notes out of a machine or into it. "Spent using ATM/Debit Card" is a card in a shop, and money "withdrawn" from a wallet went to somebody. */
const isCash = (s: string): boolean => /\bcash (?:withdraw|wdl|deposit)|\bcdm\b/i.test(s)
  || (/\batm\b(?![\s/-]*(?:cum\b|debit\b|card\b))|\bwithdrawn\b/i.test(s) && !/\bspent\b|\bpurchase\b|\bpos\b|\bpaid to\b/i.test(s));

const at = (re: RegExp, s: string): number => { const i = s.search(re); return i < 0 ? Infinity : i; };
const paise = (figure: string): number => Math.round(Number(figure.replace(/,/g, "")) * 100);

/** Where a name ends. */
const END = String.raw`(?=\s*(?:$|[\n;,(]|\.(?:\s|$|(?:upi|ref|not|avl|bal|if|call)\b)|\s-|₹|\brs\b|\brs\.?\d|\binr\b|\bon\b|\bdt\b|\bdated\b|\bref|\bupi\b|\bvia\b|\bthru\b|\bthrough\b|\bavl|\bbal\b|\butr\b|\btxn\b|\busing\b|\bfrom\b|\bto\b|\bfor\b|\band\b|\bcredited\b|\bin your\b|\bis\b|\bhas\b))`;
const NAME = String.raw`([\w.-]+@[a-z\d]+|[\p{L}\p{N}][\p{L}\p{N}\p{M} .&'@_*/-]{1,60}?)`;
const WHO_OUT = [String.raw`;\s*${NAME}\s+credited`, String.raw`\bupi\/p2[am]\/\d+\/${NAME}`, String.raw`\b(?:trf|transferred|transfer|paid|sent|cr\.?|credited)\s+to\s+(?:vpa\s+)?${NAME}`, String.raw`\bto\s+(?:vpa\s+)?${NAME}`, String.raw`\bat\s+${NAME}`, String.raw`\b(?:info|towards)\b[: ]+${NAME}`];
const WHO_IN = [String.raw`\bupi\/p2[am]\/\d+\/${NAME}`, String.raw`^${NAME}\s+(?:has\s+)?(?:paid|sent)\s+(?:to\s+)?you`, String.raw`\b(?:transfer|trf|received|credited)\s+from\s+(?:vpa\s+)?${NAME}`, String.raw`\bfrom\s+(?:vpa\s+)?${NAME}`, String.raw`\bby\s+(?:vpa\s+)?${NAME}`];
/** The person's own account, a number to call, a bank's own word: nobody who was paid. */
const NOBODY = /^(?:your?\b|my\b|the\b|a\/?c|acc?t|account|an?\b|bank|vpa$|upi|rs\b|inr\b|date\b|beneficiary|[x*]+\d|\d[\d\s-]*$)|\b(?:bank (?:a\/?c|acc?t|account|card)|a\/?c|acc?t|account|card)\b/i;

const neat = (name: string): string => {
  const s = name.replace(/\s+/g, " ").replace(/[ ./*-]+$/, "").trim();
  if (s.includes("@")) return s.split(" ").find((w) => w.includes("@"))!.toLowerCase();
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s.&'-])(\p{L})/gu, (m) => m.toUpperCase()) : s;
};
function who(text: string, shapes: string[]): string {
  for (const shape of shapes) for (const m of text.matchAll(new RegExp(shape + END, "gimu"))) {
    const name = neat(m[1]);
    if (name.length > 1 && !NOBODY.test(name)) return name.slice(0, 60);
  }
  return "";
}

function dayIn(text: string, today: string): string {
  const s = text.replace(/\b(\d{4}):(\d{2}):(\d{2})\b/g, "$1-$2-$3");
  const longAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && /[a-z\d.,]/i.test(s[i - 1])) continue;
    const found = readDate(s.slice(i));
    if (found && found.date <= today && found.date >= longAgo) return found.date;
  }
  return "";
}

export function readBankMessage(raw: string, today: string): BankMessage | { not: NotAMessage } {
  const whole = raw.normalize("NFKC").replace(/\r/g, "").replace(/[ \t\u{A0}]+/gu, " ").trim().slice(0, 2_000);
  if (/\b(?:otp|one[- ]time (?:password|pin|code)|verification code|cvv)\b/i.test(whole.replace(/(?:never|do not|don'?t|not to) (?:share|disclose)[^.\n]*/gi, ""))) return { not: "otp" };
  let text = whole.slice(0, Math.min(at(REST, whole), whole.length));
  const back = /\brefund(ed)?\b|\brevers(ed|al)\b/i.test(text);
  if (!back && /\bdeclined\b|\bfailed\b|\bunsuccessful\b|\bnot (?:been )?(?:processed|completed|successful)\b|\binsufficient\b/i.test(text)) return { not: "failed" };
  if (AHEAD.test(text)) {
    const now = text.replace(NEXT_ONE, "$1");
    if (AHEAD.test(now) || !(OUT.test(now) || IN.test(now)) || now.search(FIGURE) < 0) return { not: "ahead" };
    text = now;
  }
  if (/\breceived\b.{0,60}\b(?:towards|for|on)\b.{0,20}\bcredit card\b/i.test(text)) return { not: "card" };

  const without = (words: RegExp) => [...text.matchAll(FIGURE)].filter((m) => !words.test(text.slice(0, m.index))).map((m) => paise(m[1] ?? m[2])).filter((n) => n > 0);
  const plainly = without(NOT_THIS), figures = plainly.length > 0 ? plainly : without(NEVER_THIS);
  const o = at(OUT, text), i = at(IN, text);
  if (figures.length === 0 || (o === Infinity && i === Infinity)) return { not: "none" };
  // The bank names what happened to YOUR account first: "debited …; RAJU STORES credited". "Raju paid you" is the one place where the other comes first.
  const out = /\bcredited to (?:the )?(?:beneficiary|payee)\b/i.test(text) || (o < i && !/\b(?:paid|sent) (?:to )?you\b/i.test(text));
  const tail = /(?:a\/?c|acc?t|account|card)\b(?:\s*(?:no\.?|number|ending(?: with| in)?|linked to))?[\s:.-]*[x*•.\s-]*(\d{3,})\b/i.exec(text)?.[1] ?? "";
  const date = dayIn(text, today);
  return {
    amount: figures[0] / 100, out, party: who(text, out ? WHO_OUT : WHO_IN), date: date || today, dated: !!date, tail: tail.slice(-4),
    cash: isCash(text), unsure: figures.some((f) => f !== figures[0]),
  };
}
/** Typed or pasted where one talks to Nidhi: then it is read here and does not go to Google. A plain "petrol 500 cash" is hers. */
export const looksLikeBankMessage = (text: string): boolean =>
  text.length > 40 && /\b(?:a\/?c|acc?t|account|upi|vpa|card|ref|txn)\b/i.test(text) && /₹|\brs\b|\brs\.?\d|\binr\b|\b(?:debited|credited) (?:by|with|for) \d/i.test(text) && /\b(?:debited|credited|sent|spent|withdrawn|received|paid|dr|cr)\b/i.test(text);

const DAY = 86_400_000;
/** The same payment in the book already: the same rupees, the same way, a day apart at most, and not known to be of another account. */
export function alreadyIn(message: BankMessage, lines: LedgerLine[], accountId: string): LedgerLine | undefined {
  const paid = Math.round(message.amount * 100), day = Date.parse(message.date);
  return lines.filter((l) => Math.round(l.amount * 100) === paid && Math.abs(Date.parse(l.date) - day) <= DAY && (
    l.kind === "transfer" ? !accountId || (message.out ? l.accountId : l.toAccountId) === accountId
      : (l.kind === "expense") === message.out && (!accountId || !l.accountId || l.accountId === accountId)
  )).sort((a, b) => Math.abs(Date.parse(a.date) - day) - Math.abs(Date.parse(b.date) - day))[0];
}
