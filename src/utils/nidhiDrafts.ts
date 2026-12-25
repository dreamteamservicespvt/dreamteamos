import { hasTelugu, tenglish } from "./tenglish";
import { inCalendar, MAX_AMOUNT, PAYMENT_MODES, validateMoneyEntry, type MoneyEntryInput, type MoneyKind, type PaymentMode } from "./moneyBook";
import { loanOf, LOAN_NAME, LONGEST_NAME, OUTSIDE, personOf, withPerson, type LoanWay } from "./moneyLent";
import { bookStart, isCounted, validateTransfer, type LedgerLine, type MoneyAccount, type TransferInput } from "./moneyAccounts";

/**
 * ── What Nidhi understood, made safe to show (2026-12-23) ──
 *
 * She hands over entries as a language model does: nearly always right, now and then a category that does not exist, an account by its nickname, a
 * day in the future, an amount as text. Here they become drafts the book would accept, and what she may not add is refused with the reason in
 * words she can say. Nothing is saved from here: a draft waits on the screen for a yes, or for a finger that corrects it.
 *
 * What the app filled in by itself (nobody said it) is marked (`guessed`), so the card can show it softer: those are the things worth a look.
 *
 * Pure: no React, no Firestore.
 */

export type DraftKind = MoneyKind | "transfer";

export interface Draft {
  /** Given by the conversation (`services/nidhi`), so that what it was made from stays with it when it is corrected. */
  id?: number;
  kind: DraftKind;
  /** Null: nobody said it yet. */
  amount: number | null;
  date: string;
  category: string;
  description: string;
  party?: string;
  paymentMode?: PaymentMode;
  /** "" = not known. For a transfer, where the money comes from. Money lent or borrowed is a transfer too: one of its ends is a person (`utils/moneyLent`). */
  accountId: string;
  toId?: string;
  guessed: { category?: boolean; account?: boolean };
  /** A line like this is in the book already, on the same day: the same payment told twice, or a sale that came in by itself. */
  twin?: { key: string; auto: boolean };
  /** Said on the card: the balance typed on this very day held it already (`MoneyAccount.inside`), so it is not taken off twice. */
  held?: boolean;
}

/** What the rules have to know about the book. */
export interface DraftBook {
  today: string;
  /** Accounts in use. */
  accounts: MoneyAccount[];
  ledger: LedgerLine[];
  categories: (kind: MoneyKind) => string[];
  categoryOf: (kind: MoneyKind, party: string | null | undefined) => string | undefined;
  usualAccount: (mode: DraftKind) => string;
}

/** More than this in one breath is a misunderstanding, or somebody's whole notebook: then in two goes. */
export const MOST_DRAFTS = 12;

const clean = (v: unknown, most: number): string => {
  const s = typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim() : "";
  return (hasTelugu(s) ? tenglish(s) : s).slice(0, most).trim();
};
const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sentence = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

function amountOf(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.replace(/[₹,\s]|rs\.?|rupees/gi, "")) : NaN;
  return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT ? Math.round(n * 100) / 100 : null;
}

/** An account by what somebody calls it: its name, a part of it, or simply "cash". */
export function accountNamed(name: string, accounts: MoneyAccount[]): MoneyAccount | undefined {
  const said = plain(name);
  if (!said) return undefined;
  const exact = accounts.find((a) => plain(a.name) === said);
  if (exact) return exact;
  if (/\b(cash|petty|galla|box)\b/.test(said)) { const cash = accounts.find((a) => a.kind === "cash"); if (cash) return cash; }
  const words = said.split(" ").filter((w) => w.length > 1 && !/^(bank|account|a c|my|the|personal|lo|nundi|nunchi|ki)$/.test(w));
  const like = accounts.filter((a) => words.some((w) => plain(a.name).split(" ").includes(w)));
  if (like.length === 1) return like[0];
  const kind = /\bbank\b/.test(said) ? "bank" : /\bpersonal\b/.test(said) ? "personal" : "";
  const ofKind = accounts.filter((a) => a.kind === kind);
  return ofKind.length === 1 ? ofKind[0] : undefined;
}

/** What a word usually belongs to, in English and in the Telugu people mix into it. Only categories the app itself offers. */
const BY_WORD: Record<MoneyKind, [RegExp, string][]> = {
  expense: [
    [/\b(petrol|diesel|fuel|bus|train|auto|taxi|cab|uber|ola|rapido|flight|toll|parking|travel|ticket|tickets|bike|prayanam|charging)\b/, "Travel"],
    [/\b(tea|teas|chai|coffee|snacks?|tiffins?|lunch|dinner|breakfast|food|biryani|meals?|water|swiggy|zomato|juice|sweets?|cake|bhojanam|refreshments?)\b/, "Food & refreshments"],
    [/\b(current|electricity|power|eb|apepdcl|current bill)\b/, "Electricity"],
    [/\b(internet|wi ?fi|broadband|fiber|recharge|jio|airtel|vi|bsnl|sim|phone bill|mobile bill)\b/, "Internet & phone"],
    [/\b(ads?|boost|boosting|meta|facebook|instagram|google ads|campaign)\b/, "Ads spend"],
    [/\b(chatgpt|claude|gemini|canva|adobe|capcut|subscription|software|domain|hosting|vercel|cloudinary|tool|tools|grok|elevenlabs)\b/, "Software/Tools"],
    [/\b(rent|adde)\b/, "Rent"],
    [/\b(paper|papers|pens?|printouts?|print|xerox|stationery|files?|courier|post|supplies)\b/, "Office supplies"],
    [/\b(laptop|computer|camera|monitor|keyboard|mouse|headphones|mic|chairs?|table|printer|ac|fan|furniture|hard ?disk|ssd|pendrive|tripod|light|lights)\b/, "Equipment"],
    [/\b(repairs?|service|servicing|plumber|electrician|carpenter|cleaning|maintenance)\b/, "Repairs & maintenance"],
    [/\b(gst|tax|taxes|tds|challan|fees?|fine|penalty|bank charges?|charges|audit|ca)\b/, "Taxes & fees"],
    [/\b(banners?|flex|pamphlets?|visiting cards?|marketing|hoarding|stall)\b/, "Marketing"],
  ],
  income: [
    [/\brefund|returned|reversal\b/, "Refund received"],
    [/\binterest|vaddi\b/, "Interest"],
    [/\bcommission\b/, "Commission received"],
    [/\brent\b/, "Rent received"],
  ],
};
const REST: Record<MoneyKind, string> = { expense: "Miscellaneous", income: "Other income" };

/** Words that stand between them and name nobody. */
const BETWEEN = new Set("bill bills office team staff client can cans bottle bottles milk for and of the to at ki daily weekly monthly morning evening night small big extra charge charges money".split(" "));
/** Every word is one of an ordinary day: tea, petrol, water cans. A name, a number or a word the app does not know makes it false. */
export function onlyEveryday(text: string): boolean {
  const words = plain(text).split(" ").filter(Boolean);
  return words.length > 0 && words.every((w) => BETWEEN.has(w) || BY_WORD.expense.some(([re]) => re.test(w)));
}

function categoryFor(kind: MoneyKind, given: string, words: string, party: string, book: DraftBook): { category: string; guessed: boolean } {
  const known = book.categories(kind);
  const same = (c: string) => plain(c) === plain(given);
  const exact = given ? known.find(same) : undefined;
  if (exact && exact !== REST[kind]) return { category: exact, guessed: false };
  const before = book.categoryOf(kind, party);
  if (before) return { category: before, guessed: true };
  const near = given ? known.find((c) => plain(c).startsWith(plain(given)) || plain(given).startsWith(plain(c))) : undefined;
  if (near && near !== REST[kind]) return { category: near, guessed: false };
  const said = plain(`${words} ${given}`);
  const byWord = BY_WORD[kind].find(([re, c]) => re.test(said) && known.includes(c))?.[1];
  return { category: byWord ?? exact ?? (known.includes(REST[kind]) ? REST[kind] : known[0] ?? REST[kind]), guessed: !exact };
}

/** A way to pay, or nothing: said in the place of an account, it names none. */
const NO_NAME = /^(cash|upi|cards?|credit card|debit card|bank|bank account|account|cheque|online|net ?banking|phone ?pe|g ?pay|google pay|paytm|usual|default|same|not (said|known|given)|unknown|none|null|n a)$/;

const dayName = (day: string): string => new Date(`${day}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long" });

/** What a draft is between us and a person; null when it is none. */
export const loanOfDraft = (d: Pick<Draft, "kind" | "accountId" | "toId">) => (d.kind === "transfer" ? loanOf({ accountId: d.accountId, toAccountId: d.toId }) : null);
/** "Appu", "loan", "tirigi ichadu": the tile and the title say that already. */
const ONLY_LOAN = /^((money|cash|amount|dabbulu|appu|appuga|loan|lent|lend|borrowed|given|gave|got|back|returned?|repaid|tirigi|cheyi|badulu|badulga|hand|ga|to|from|ki|nunchi|ichanu|ichadu|ichindi|icharu|teesukunna|teesukunnanu)( |$))+$/;

/** A line like it that is in the book already, on the same day. */
function twinOf(d: Draft, ledger: LedgerLine[]): { twin?: Draft["twin"] } {
  const loan = loanOfDraft(d), sameWay = (l: LedgerLine) => { const x = loanOf(l); return loan ? x?.key === loan.key && x.way === loan.way : !x && l.accountId === d.accountId; };
  const twin = d.amount === null ? undefined : ledger.find((l) => l.kind === d.kind && l.date === d.date && Math.abs(l.amount - d.amount!) < 0.005
    && (l.auto ? d.kind === "income" : d.kind === "transfer" ? sameWay(l) : l.category === d.category || plain(l.description) === plain(d.description)));
  return twin ? { twin: { key: twin.key, auto: twin.auto } } : {};
}

/** Looked up anew: the line that was like it is out of the book by now (Undo). */
export const lookedUp = (d: Draft, ledger: LedgerLine[]): Draft => { const { twin: _twin, ...rest } = d; return { ...rest, ...twinOf(d, ledger) }; };

/** One thing of it, changed with the finger on the card: the rest stays, and what was looked up for it is looked up anew. */
export function withChange(d: Draft, patch: Partial<Pick<Draft, "category" | "accountId" | "toId" | "date" | "paymentMode">>, ledger: LedgerLine[]): Draft {
  const { twin: _twin, held, ...rest } = d, moved = (patch.accountId ?? d.accountId) !== d.accountId || (patch.toId ?? d.toId) !== d.toId || (patch.date ?? d.date) !== d.date;
  const next: Draft = { ...rest, ...patch, guessed: { category: d.guessed.category && patch.category === undefined, account: d.guessed.account && patch.accountId === undefined && patch.toId === undefined } };
  // How it was paid was said about the other account. (The form does the same.)
  if (next.accountId !== d.accountId && patch.paymentMode === undefined) delete next.paymentMode;
  return { ...next, ...twinOf(next, ledger), ...(held && !moved ? { held } : {}) };
}

/** The entries as she gave them → drafts for the screen, why some of them are none (in words she passes on), and accounts named that are not in use. */
export function readDrafts(raw: unknown, book: DraftBook): { drafts: Draft[]; refused: string[]; unknown: string[] } {
  const items = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const drafts: Draft[] = [], refused: string[] = [], unknown = new Set<string>();
  const refuse = (why: string) => { if (!refused.includes(why)) refused.push(why); };
  for (const item of items.slice(0, MOST_DRAFTS)) {
    const o = (item ?? {}) as Record<string, unknown>;
    const way: LoanWay | null = o.type === "gave" || o.type === "got" ? o.type : null;
    const kind: DraftKind = way ? "transfer" : o.type === "income" || o.type === "transfer" ? o.type : "expense";
    const party = sentence(clean(o.person, 100)), words = sentence(clean(o.what_for, 120));
    const given = clean(o.category, 60);
    if (kind === "expense" && (/^salar(y|ies)$/i.test(given) || /\b(salary|salaries|jeetham|jeetalu)\b/i.test(words))) {
      refuse("Salaries come into the book by themselves when they are paid in Pay Salary. Nothing was drafted for it. If this person is not in Pay Salary, draft it as Miscellaneous with other words, like 'Team leader pay'.");
      continue;
    }
    const day = typeof o.date === "string" ? o.date.trim().slice(0, 10) : "", date = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : book.today;
    // "31 November": no month has it, so no month would show the money.
    if (!inCalendar(date)) { refuse(`There is no such day as ${day}. Nothing was drafted for it. Ask which day it was.`); continue; }
    if (date > book.today) { refuse("A payment in the future is not in the book until it is made. Offer to remind them on that day instead (remind_me)."); continue; }

    if (way && !plain(party)) { refuse("Money lent or borrowed needs the person's name. Ask only for that, then draft it again."); continue; }

    const mode = PAYMENT_MODES.find((m) => m.key === o.paid_by)?.key;
    const cash = book.accounts.find((a) => a.kind === "cash");
    const usual = book.accounts.find((a) => a.id === book.usualAccount(way === "gave" ? "expense" : way ? "income" : kind));
    /** "By UPI" is not out of the cash box, whatever the usual account is. */
    const notCash = usual && usual.kind !== "cash" ? usual : book.accounts.find((a) => a.salesLand) ?? book.accounts.find((a) => a.kind !== "cash") ?? usual;
    const called = clean(o.account, 40), named = accountNamed(called, book.accounts);
    if (called && !named && !NO_NAME.test(plain(called))) unknown.add(called);
    const account = named ?? (mode === "cash" ? cash ?? usual : mode ? notCash : usual);
    const saidAccount = !!named || (mode === "cash" && !!cash);

    const draft: Draft = { kind, amount: amountOf(o.amount), date, category: "", description: words, accountId: account?.id ?? "", guessed: { account: !saidAccount } };
    if (way) {
      // Before the first day of that account the typed balance has it already: then it counts for the person alone.
      const person = withPerson(party.slice(0, LONGEST_NAME)), through = account && date < bookStart(account) ? OUTSIDE : account?.id ?? "";
      draft.accountId = way === "gave" ? through : person;
      draft.toId = way === "gave" ? person : through;
      draft.category = LOAN_NAME[way];
      if (ONLY_LOAN.test(plain(draft.description)) || plain(draft.description) === plain(party)) draft.description = "";
    } else if (kind === "transfer") {
      const to = accountNamed(clean(o.to_account, 40), book.accounts);
      // "Took cash out of the bank" names one end; the other is plain.
      if (!named && to) { const from = to.kind === "cash" ? notCash : cash ?? notCash; draft.accountId = from && from.id !== to.id ? from.id : ""; draft.guessed.account = true; }
      const rest = book.accounts.filter((a) => a.id !== draft.accountId);
      const end = to ?? (named?.kind !== "cash" && cash && cash.id !== draft.accountId ? cash : rest.length === 1 ? rest[0] : undefined);
      draft.toId = end && end.id !== draft.accountId ? end.id : "";
      draft.category = "Transfer";
      if (/^transfer( to| from)?\b/i.test(draft.description)) draft.description = "";
    } else {
      const c = categoryFor(kind, given, words, party, book);
      draft.category = c.category;
      if (c.guessed) draft.guessed.category = true;
      if (party) draft.party = party;
      if (mode) draft.paymentMode = mode;
      draft.description = words || party || c.category;
    }

    if (way) { drafts.push({ ...draft, ...twinOf(draft, book.ledger) }); continue; }
    const line = { kind, date, amount: draft.amount ?? 1, accountId: draft.accountId || null, toAccountId: draft.toId || undefined };
    if (book.accounts.length > 0 && draft.accountId && !isCounted(line, book.accounts)) {
      const from = book.accounts.find((a) => a.id === draft.accountId)!;
      refuse(`The book of ${from.name} begins on ${dayName(bookStart(from))}. What was paid before that day is in the balance that was typed then, so it is not added.`);
      continue;
    }
    drafts.push({ ...draft, ...twinOf(draft, book.ledger) });
  }
  if (items.length > MOST_DRAFTS) refuse(`Only the first ${MOST_DRAFTS} are on the screen. Save those first, then do the rest.`);
  return { drafts, refused, unknown: [...unknown] };
}

/**
 * Drafts that waited on this device while the app was closed, looked at again: the day must still be one, an account that was put away has to be chosen
 * anew, and one that has come into the book meanwhile says so.
 */
export function keptDrafts(raw: unknown, book: DraftBook): Draft[] {
  if (!Array.isArray(raw)) return [];
  const text = (v: unknown): string => (typeof v === "string" ? v : "");
  const inUse = (v: unknown): string => (personOf(text(v)) || v === OUTSIDE || book.accounts.length === 0 || book.accounts.some((a) => a.id === v) ? text(v) : "");
  // More than she takes in one breath may wait here, told one after the other: none of them is lost.
  return raw.slice(0, 100).flatMap((v): Draft[] => {
    const o = (v ?? {}) as Partial<Draft>, date = text(o.date), kind = (["expense", "income", "transfer"] as const).find((k) => k === o.kind);
    if (!kind || !inCalendar(date) || date > book.today) return [];
    const paymentMode = PAYMENT_MODES.find((m) => m.key === o.paymentMode)?.key;
    const d: Draft = {
      kind, date, amount: amountOf(o.amount), category: text(o.category) || (kind === "transfer" ? "Transfer" : REST[kind]), description: text(o.description), accountId: inUse(o.accountId),
      guessed: { category: !!o.guessed?.category, account: !!o.guessed?.account },
      ...(text(o.party) ? { party: text(o.party) } : {}), ...(paymentMode ? { paymentMode } : {}), ...(kind === "transfer" ? { toId: inUse(o.toId) } : {}), ...(o.held ? { held: true } : {}),
    };
    return [{ ...d, ...twinOf(d, book.ledger) }];
  });
}

// ── The same draft, in a new list ─────────────────────────────────────────────────────────────────────────────

const SAME: (keyof Draft)[] = ["kind", "amount", "date", "category", "description", "party", "paymentMode", "accountId", "toId"];
/** Nothing about it has changed. */
export const sameDraft = (a: Draft, b: Draft): boolean => SAME.every((k) => (a[k] ?? "") === (b[k] ?? ""));

/**
 * She always gives the whole list, so a correction is a new list. Which old draft is each new one? `at`: its place in the old list, −1 for a new one.
 * `sure`: it says the same thing, or has the same amount; else it only stands in the same place of a list of the same length.
 */
export function matchDrafts(was: Draft[], now: Draft[]): { at: number; sure: boolean }[] {
  const out = now.map(() => ({ at: -1, sure: false })), free = new Set(was.map((_, i) => i));
  const pass = (sure: boolean, fits: (a: Draft, b: Draft, i: number, j: number) => boolean) => now.forEach((b, j) => {
    if (out[j].at >= 0) return;
    const i = [...free].find((k) => fits(was[k], b, k, j));
    if (i !== undefined) { out[j] = { at: i, sure }; free.delete(i); }
  });
  const words = (d: Draft) => plain(`${loanOfDraft(d)?.name ?? ""} ${d.description || d.category}`);
  pass(true, sameDraft);
  pass(true, (a, b) => a.kind === b.kind && words(a) === words(b));
  pass(true, (a, b) => a.kind === b.kind && a.amount !== null && a.amount === b.amount && a.date === b.date);
  if (was.length === now.length) pass(false, (_a, _b, i, j) => i === j);
  return out;
}

export type Missing = "amount" | "account" | "to";

/** What has to be known before it can be saved; null when it is all there. */
export function missingIn(d: Draft): Missing | null {
  if (d.amount === null) return "amount";
  if (!d.accountId) return "account";
  if (d.kind === "transfer" && !d.toId) return "to";
  return null;
}

/** A draft as the book's own forms hand it over. */
export type DraftSave = { type: "entry"; input: MoneyEntryInput } | { type: "transfer"; input: TransferInput };

export function saveOf(d: Draft): DraftSave {
  if (d.kind === "transfer") return { type: "transfer", input: { date: d.date, amount: d.amount ?? 0, fromId: d.accountId, toId: d.toId ?? "", note: d.description } };
  return {
    type: "entry",
    input: { kind: d.kind, date: d.date, category: d.category, description: d.description, amount: d.amount ?? 0, party: d.party, accountId: d.accountId || undefined, paymentMode: d.paymentMode },
  };
}

/** Why the book would refuse it, by the same rules as the form; null when it would not. */
export function draftProblem(d: Draft, today: string): string | null {
  const s = saveOf(d);
  if (s.type === "transfer") return validateTransfer(s.input, today);
  return s.input.accountId ? validateMoneyEntry(s.input, today) : "Choose the account.";
}

// ── Yes and no, in the person's own words ─────────────────────────────────────────────────────────────────────────

/*
  She is told to save when somebody says yes, and sometimes only SAYS she did. So the app listens for the yes itself. It has to be sure: a yes is an
  answer with nothing else in it. "Cash nundi pettu" has a yes word and is a correction; so every word has to be a yes, or one that adds nothing.
*/
const all = (words: string): Set<string> => new Set(words.split(/\s+/));
const YES = all(`avunu avnu aunu avunandi avnandi ha haa haaa haan aa aah hmm hm sare saree sarey sari sarele ok okk okay okey k kk s ss y yes yeah yep yup ya yaa save confirm proceed correct correcte karekt karekte right sure fine done ahead
  pettu pettandi pettuko pettukondi add cheddam kanivvu kaanivvu kanivvandi kaani perfect super great`);
/** "Do it", in all its forms: chey, cheyyi, cheseyandi, pettey, petteseyyandi, raasey. Not "chesava" (did you?), not "cheyyana" (shall I?). */
const DO = /^(che|chese|chesese|pette|pettese|raa?|raa?se|raa?sese)(y+i*|y+andi)$/;
const isYes = (w: string): boolean => YES.has(w) || DO.test(w);
const FILLER = all("andi andee garu gaaru please plz pls it that this them anni annee antha all adi idi avi ivi ippude ippudu now ga ra raa nidhi thanks thank you ye e entry entries mari go just");
export const NO = /(?:^|\s)(vaddu|vadhu|vaddhu|kaadu|kadu|kaadhu|ledu|ledhu|no|nope|not|don t|dont|aagu|aagandi|aagu|agu|agandi|wait|stop|cancel|delete|remove|theesey+|theeseyi|theeseyandi|teesey+|marchu|maarchu|marchandi|maarchandi|change|thappu|tappu|wrong|kaani kaadu|but|kani|undu|undandi|tharvatha|taruvatha|later|malli)(?=\s|$)/;
export const ASKS = /(?:^|\s)(entha|enta|enti|emiti|enduku|ekkada|eppudu|ela|evaru|evariki|edi|which|what|why|how|when|who)(?=\s|$)/;

/** "yes" / "no" / null for anything else, from what was heard (Telugu letters or English ones). */
export function yesOrNo(heard: string): "yes" | "no" | null {
  if (/\?/.test(heard)) return null;
  const said = plain(tenglish(heard));
  if (!said) return null;
  const words = said.split(" ");
  // "kaani" is "let it be" at the start and "but" after something else.
  const but = /\S\s+(kaani|kani)(?=\s|$)/.test(said);
  if (NO.test(said) || but) return words.length <= 8 ? "no" : null;
  if (ASKS.test(said)) return null;
  return words.some(isYes) && words.every((w) => isYes(w) || FILLER.has(w)) ? "yes" : null;
}
/** There is a yes somewhere in what was typed, and no "no": enough to believe her when she takes it for one ("haa sir, pettandi"). */
export function agrees(text: string): boolean {
  if (/\u{1F44D}|\u{1F44C}|\u{2705}|\u{1F64F}/u.test(text)) return true;
  const said = plain(tenglish(text));
  return !/\?/.test(text) && !NO.test(said) && said.split(" ").some(isYes);
}

const DROP = all("vaddu vadhu vaddhu vaddule vaddandi oddu no nope cancel delete remove theesey theeseyy theeseyi theeseyyi theeseyandi teesey teeseyi teeseyandi");
const DROPPING = all("save chey cheyyi cheyyandi cheyandi cheyyaku cheyaku cheyyakandi cheyakandi cheyyoddu cheyoddu chesey cheseyi cheseyandi add");
/** "Vaddu", "save cheyyaku", "cancel" and nothing else. "Petrol vaddu" or "vaddu, 400 pettu" is a correction, and hers to understand. */
export function plainNo(text: string): boolean {
  const words = plain(tenglish(text)).split(" ");
  const drops = (w: string) => DROP.has(w) || /^chey+(aku|akandi|oddu)$/.test(w);
  return words.some(drops) && words.every((w) => drops(w) || DROPPING.has(w) || FILLER.has(w));
}
/** The word for it itself is said: that needs no question before it. */
export const namesDropping = (text: string): boolean => /\b(cancel|delete|remove|t(h)?eesey\w*|save)\b/.test(plain(tenglish(text)));
export const namesSaving = (text: string): boolean => /\b(save|confirm|pettey\w*|pettesey|raa?sey\w*)\b/.test(plain(tenglish(text)));

/** "Tea 350, save chesey": they ask for the saving in the same breath. Not "save ayyinda?", not "save cheyyaku". */
export function saysSave(heard: string): boolean {
  // "Inkemi ledu, save chey": nothing else, save it.
  const said = plain(tenglish(heard)).replace(/\b((inka|inkemi|inkem|em|emi|emaina|inkemaina) )*(ledu|ledhu|levu)\b/g, " ").trim();
  return /\b(save|confirm)\b/.test(said) && !/\?/.test(heard) && !NO.test(said) && !ASKS.test(said) && !/\b(chey+(aku|akandi|oddu|ana|ala|amantara)|chesa\w*|chesava|chesara|ayy?in\w*|ayyay\w*|avvaledu|avvaleda|kaaledu|kaleda)\b/.test(said);
}

const DONE = /\bsave\s*(ayyindi|aindi|ayyayi|ayipoyindi|chesanu|chesesanu|chesesa|chesa|chesam|chesesam|chesin\w*)\b|\bsaved\b/;
/** "Raasanu", "pettanu", "add chesanu": put down, says she who made the card, and "it is saved" hears whoever listens. */
const PUT = /\b(raa?s|pett|ves)(a|aa|anu|am|esa|esanu|esam|ukunna|ukunnanu)\b|\b(add|record|note|entry|enter)\s*(ayyindi|aindi|ayyayi|ayipoyindi|chesanu|chesesanu|chesesa|chesa|chesam|chesesam|chesin\w*|chesukunna\w*|vesanu|vesesanu)\b/;
/** "Anything else?" is asked by somebody who is done with this. */
const GOES_ON = /\b(inka|inkem\w*|inkoti|inkokati|vere|emaina|anything)\b/;
const NOT_YET = /\b(cheyyana|cheyana|cheseyana|cheyamantara|cheyyamantara|cheyyala|cheyala|pettana|raayana|kaaledu|kaledu|avvaledu|ledu)\b/;
/** A reminder is put down, too, and there it is true. */
const ofBook = (said: string): string => plain(tenglish(said)).replace(/\b(reminder|remainder|gurthu|gurtu|alarm)( \w+)? pett\w*/g, " ");

/** She says it is done: "save chesanu", "add chesanu", "raasanu" with no question after it. Compared with what the app knows. */
export const claimsSaved = (said: string): boolean => {
  const t = ofBook(said);
  return (DONE.test(t) || (PUT.test(t) && (!/\?/.test(said) || GOES_ON.test(t)))) && !NOT_YET.test(t);
};
/** Words that sound as if it were done, whatever stands beside them: "₹350 raasanu, save cheyyana?" Written while drafts wait, the app says it better. */
export const soundsSaved = (said: string): boolean => { const t = ofBook(said); return DONE.test(t) || PUT.test(t); };
