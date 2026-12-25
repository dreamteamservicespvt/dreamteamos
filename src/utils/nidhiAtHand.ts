import type { MoneyKind } from "./moneyBook";
import type { MoneyEvent } from "./moneyNews";
import type { MoneyAccount } from "./moneyAccounts";
import type { Habit } from "./moneyHabits";
import type { NidhiBrief, NidhiChart, NidhiPeriod } from "./nidhi";
import { ASKS, NO, accountNamed, onlyEveryday, readDrafts, type Draft, type DraftBook, type DraftKind } from "./nidhiDrafts";
import { spanOf } from "./nidhiLookup";
import { amountsSaid } from "./nidhiWords";
import { hasTelugu, tenglish } from "./tenglish";

/**
 * What the book has ready before a word is said: the few facts Nidhi is told, and the usual things as entries. And what the app understands without
 * her: a plain sentence with one amount, a plain question. Pure.
 */

/** "Auto Ramesh" and "Recharge 98480…" say who is paid: Google hears "Travel" and "Internet & phone" instead. Only words nobody is called by go out. */
const usualWords = (h: Habit): string => (onlyEveryday(h.description) ? h.description : h.category);

/** All that goes to Google with every talk (`nidhi.ts`, rule 3): no client, no payee, no total. */
export function briefOf(b: {
  today: string;
  name: string;
  /** Accounts in use, in display order. */
  accounts: MoneyAccount[];
  usualAccount: (mode: DraftKind) => string;
  categories: (kind: MoneyKind) => string[];
  habits: Habit[];
}): NidhiBrief {
  const named = (id: string | undefined) => b.accounts.find((a) => a.id === id)?.name;
  const month = spanOf("this_month", b.today)!;
  return {
    today: b.today,
    name: b.name.trim().split(/\s+/)[0] ?? "",
    accounts: b.accounts.map((a) => ({ name: a.name, kind: a.kind })),
    usual: { expense: named(b.usualAccount("expense")), income: named(b.usualAccount("income")), cash: b.accounts.find((a) => a.kind === "cash")?.name },
    expenseCategories: b.categories("expense"),
    incomeCategories: b.categories("income"),
    habits: b.habits.slice(0, 6).map((h) => { const account = named(h.accountId); return { what: usualWords(h), amount: h.amount, category: h.category, ...(account ? { account } : {}) }; }),
    month: { from: month.from, to: month.to },
  };
}

/** What the others hear of it: one entry as always; several of a kind, said in one breath, as one piece of news and not five in a row. */
export function newsOfDrafts(drafts: Draft[], keys: string[], nameOf: (accountId: string) => string, today: string): Omit<MoneyEvent, "id" | "at">[] {
  return (["expense", "income", "transfer"] as const).flatMap((what): Omit<MoneyEvent, "id" | "at">[] => {
    const all = drafts.flatMap((d, i) => (d.kind === what ? [{ d, key: keys[i] }] : []));
    if (all.length === 0) return [];
    const [{ d, key }] = all, day = all.every((x) => x.d.date === d.date) && d.date !== today ? d.date : undefined;
    const account = all.every((x) => x.d.accountId === d.accountId) && d.accountId ? nameOf(d.accountId) : undefined;
    if (all.length === 1) {
      return [{ act: "added", what, key, amount: d.amount ?? 0, day, description: d.description || undefined, account, ...(what === "transfer" ? { to: d.toId ? nameOf(d.toId) : undefined } : { category: d.category, party: d.party }) }];
    }
    return [{ act: "added", what, count: all.length, amount: Math.round(all.reduce((n, x) => n + (x.d.amount ?? 0) * 100, 0)) / 100, day, account, description: all.map((x) => x.d.description || x.d.category).join(", ").slice(0, 200) }];
  });
}

/** The usual tea, for today: with one tap it is in the book. */
export const draftOfHabit = (h: Habit, today: string, usualAccount: string): Draft => ({
  kind: "expense", amount: h.amount, date: today, category: h.category, description: h.description || h.category, ...(h.party ? { party: h.party } : {}),
  accountId: h.accountId ?? usualAccount, guessed: {},
});

// ── Without her ───────────────────────────────────────────────────────────────────────────────────────────────────

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const dayBack = (today: string, n: number): string => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

const CAME = /\b(vach(ay|aay|ch)\w*|vach(i|ai|aai|indi|indhi|innayi)|vachesay\w*|vachesindi|received|recieved|credited|ich+a+du|ich+a+ru|ich+indi|ichesadu|ichesaru|vesadu|vesaru|pampadu|pamparu|pampinaru|kattadu|kattaru)\b/;
/** Between two of our own accounts, borrowed money, a salary, a cash-back, something for later: each has a rule of its own, and needs a mind or the form. */
const NOT_PLAIN = /\b(transfer\w*|withdr[ae]w\w*|deposit\w*|th?ee?s(anu|a|ukunna\w*)|moved?|marchanu|atm|appu|loan|emi|salary|salaries|jeetham|jeetalu|cash ?back|refund|repu|ellundi|tomorrow|gurthu\w*|remind\w*|undo|delete|monday|tuesday|wednesday|thursday|friday|saturday|sunday|(poyina|gata|last) (nela|month|varam|week))\b/;
/** Money that comes in by nature, said without a word of coming or going: which of the two it was, only the person knows. */
const EITHER = /\b(income(?! tax)|interest|vaddi|commission|sales?)\b/, WENT = /\b(paid|gave|sent|spent|kat+(a|anu|esanu)|ich+a(nu)?|ichesanu)\b/;
/** "Ramesh paid me 500" came in; "Ramesh paid 500" may be either. "Petrol paid 500" names nobody. */
const TO_US = / (paid|gave|sent) (me|us|naa?ku|maa?ku) /, WHO_PAID = / (\S+) (?:paid|gave|sent) (?:rs )?\d/;
const SPEAKER = new Set("nenu memu i we have just today ivala ninna yesterday monna cash upi and".split(" "));
/** "Petrol 5l" is five litres and not five lakhs. */
const LITRES = /\d\s?l\b/i, LIQUID = /\b(petrol|diesel|milk|palu|paalu|water|neeru|neellu|oil|nune|noone|paint|sanitizer|phenyl)\b/;
/** Part of an amount in words, beside the figure that was read: "laksha 50 velu" is no 50,000, "veyyi 500" no 500. And an amount for each of several. */
const UNREAD = /\b(vanda(l[ua])?|hundreds?|veyyi|vel[ua]|thousands?|laksha(lu|la)?|lakhs?|crores?|kotlu|muppaa?vu|takkuva|thakkuva|aida+ru|okk?okk\w*|each)\b/;
const BY_PHONE = /\b(upi|phone ?pe|g ?pay|google pay|paytm)\b/;
/** Words that carry the sentence and say nothing about what it was for. */
const CARRIES = new Set(`ki ke ku kosam lo loki nunchi nundi tho to from for on of at by in the a an and rs rupees rupayalu rupayala inr only just nenu memu naa maa mana meeru andi garu please plz add save chey cheyyi cheyyandi chesey rasey raasey raayi
  icha ichanu ichha ichhanu ichchanu ichesa ichesanu ichadu ichaadu ichhadu icharu ichaaru ichharu ichindi iche ichina katta kattanu kattesanu kattadu kattaru petta pettanu pettesanu konna konnanu konnam ayyindi ayindi aindi ayyayi ayyi
  kharchu karchu paid spent bought pay gave got received recieved credited vachayi vachaayi vachindi vachinayi vesadu vesaru pampadu pamparu pampinaru ivala ivvala eeroju ee roju today ninna yesterday monna ippudu`.split(/\s+/));

/**
 * "Petrol 500 cash", "ninna tea ki 40", "Ramesh nunchi 25,000 vachayi": read by the app itself, when there is no internet or nobody at Google answers.
 * Only where there is no doubt: one amount, nothing asked, nothing denied. Else null, and the person is told how to go on.
 */
export function draftOfWords(typed: string, book: DraftBook): Draft | null {
  const words = hasTelugu(typed) ? tenglish(typed) : typed, amounts = amountsSaid(words);
  let said = ` ${plain(words.replace(/(\d[\d,]*(?:\.\d+)?)\s?(\/-|k\b|l\b|cr\b|hundreds?\b|vanda(?:lu|la)?\b|velu|vela|veyyi|thousand|lakshalu|lakshala|laksha|lakhs?|crores?|kotlu|koti)?/gi, " "))} `;
  if (amounts.length !== 1 || /\?/.test(words) || said.split(" ").length > 14 || NO.test(said) || ASKS.test(said) || NOT_PLAIN.test(said)) return null;
  if (UNREAD.test(said) || (LITRES.test(words) && LIQUID.test(said))) return null;
  const take = (what: RegExp) => { const there = what.test(said); if (there) said = said.replace(what, " "); return there; };

  // Its account: "cash" wherever it stands; another one only where nothing else can be meant ("nova lo", or at the end), since people have such names, too.
  let account: MoneyAccount | undefined;
  for (const a of book.accounts) {
    const name = plain(a.name); // letters, digits and spaces: nothing a pattern would take for a sign
    if (name && take(new RegExp(` ${name} (?:account )?(?:lo|loki|nunchi|nundi|account)(?= )| ${name}(?=\\s+$)`, "u"))) { if (account) return null; account = a; }
  }
  const phone = take(BY_PHONE), cash = take(/\bcash\b/) || account?.kind === "cash", bank = take(/\bbank (lo|loki|nunchi|nundi|account)\b/);
  account ??= cash ? accountNamed("cash", book.accounts) : undefined;
  if ((phone || bank) && account?.kind === "cash") return null;

  const before2 = take(/\b(the )?day before (yesterday|ninna)\b/), got = /\bgot\b/.test(said), spoken = ` ${plain(words)} `;
  if (got && !/\b(from|nunchi|nundi)\b/.test(` ${plain(typed)} ${spoken}`)) return null; // "got tea 20": bought, or given?
  const income = CAME.test(said) || got || TO_US.test(spoken), payer = income ? undefined : WHO_PAID.exec(spoken)?.[1];
  if (!income && ((EITHER.test(said) && !WENT.test(said)) || (payer && !SPEAKER.has(payer) && !EITHER.test(payer) && !onlyEveryday(payer)))) return null;
  const date = before2 || /\bmonna\b/.test(said) ? dayBack(book.today, 2) : /\b(ninna|yesterday)\b/.test(said) ? dayBack(book.today, 1) : book.today;
  const about = said.split(" ").filter((w) => w && !CARRIES.has(w) && !(income && /^(me|us|naa?ku|maa?ku)$/.test(w))).join(" ");
  // Nobody knows what it was for, or it is a whole story.
  if (!about || about.split(" ").length > 6) return null;
  const { drafts, refused } = readDrafts([{
    type: income ? "income" : "expense", amount: amounts[0], date, ...(income ? { person: about } : { what_for: about }),
    ...(account ? { account: account.name } : {}), ...(cash ? { paid_by: "cash" } : phone ? { paid_by: "upi" } : bank ? { paid_by: "bank" } : {}),
  }], book);
  return refused.length === 0 ? drafts[0] ?? null : null;
}

/** "Bank details kavali", "naa UPI ID", "card number chupinchu": the screen of that name, and no question about the book. */
export const asksDetails = (typed: string): boolean => {
  const said = ` ${plain(hasTelugu(typed) ? tenglish(typed) : typed)} `;
  return amountsSaid(said).length === 0 && said.split(" ").length <= 9 && !NO.test(said) && / (bank|account|card|upi|pan|gst|ifsc|naa|na|my|mana|company)( \p{L}+)? (details?|numbers?|id|code) /u.test(said);
};

/** The days such a question is about, in the words people use. "Poyina nela" before "nela". */
const WHEN: [RegExp, NidhiPeriod][] = [
  [/ (poyina|gata|last) (nela|month)(?= )/, "last_month"], [/ (poyina|gata|last) (varam|week)(?= )/, "last_week"], [/ (ninna|yesterday)(?= )/, "yesterday"],
  [/ (ee ?roju|ivala|ivvala|today)(?= )/, "today"], [/ (ee ?varam|this week)(?= )/, "this_week"], [/ (ee ?nela|this month|nela)(?= )/, "this_month"],
];
/** All that a question about the whole book is made of. One word more ("petrol", "Ramesh"), and it is about something else: no answer is better than a wrong one. */
const OF_THE_BOOK = new Set(`entha enta entunna enduku deniki dheniki ekkada ekkuva how much what where is was did have we i the in on so far
  kharchu karchu kharchulu karchulu spend spent ayyindi ayindi aindi ayyindhi ayyayi icham ichham vachay vachayi vachaayi vachindi vachindhi vachinayi received migilindi migilindhi migili motham total left
  undi undhi unnayi balance balances lo ki ku mana maa naa naaku naku memu nenu dabbu dabbulu money ippudu now andi garu please chupinchu chupinchandi chupandi show me cheppu cheppandi`.split(/\s+/));

/** "Pie chart chupinchu", "roju vari graph": which one. The words around it are about nothing else. */
const CHART = / ((pie|bars?|days?|daily|roju ?vari|charts?|graphs?) )*(pie|charts?|graphs?)(?= )/, OF_A_CHART = / (oka|ni|kavali|ivvu|ivvandi|pettu|a|as|draw)(?= )/g;

/** The questions the page itself offers, and their near relations: what to look up for them. Null for anything else. `names`: what the accounts are called. */
export function lookupOfWords(typed: string, names: string[] = []): { about: string; period?: NidhiPeriod; chart?: NidhiChart } | null {
  let said = ` ${plain(hasTelugu(typed) ? tenglish(typed) : typed)} `;
  const drawn = CHART.exec(said)?.[0], chart: NidhiChart | undefined = !drawn ? undefined : /day|daily|roju/.test(drawn) ? "days" : /bar/.test(drawn) ? "bars" : "pie";
  if (drawn) said = said.replace(drawn, " ").replace(OF_A_CHART, "");
  else if (!/\b(entha|enta|enduku|deniki|dheniki|ekkada|how much|balances?|chupinchu|chupinchandi|chupandi|show)\b/.test(said)) return null;
  const when = WHEN.flatMap(([words, period]) => { if (!words.test(said)) return []; said = said.replace(words, " "); return [period]; }), period = when[0] ?? (chart && !/ (balances?|undi|undhi|unnayi)(?= )/.test(said) ? "this_month" : undefined), as = chart ? { chart } : {};
  if (when.length > 1) return null;
  const has = (words: RegExp) => words.test(said);
  // What an account holds is known for now, and only of now.
  const holds = has(/\b(undi|undhi|unnayi|balances?)\b/) && !has(/\b(kharchu\w*|karchu\w*|spen[dt]|ay+ind\w*|vach\w*|received)\b/), one = new Set(holds ? ["cash", "bank", "personal", "account", "accounts", ...names.flatMap((n) => plain(n).split(" "))] : []);
  if (said.split(" ").some((w) => w && !OF_THE_BOOK.has(w) && !one.has(w))) return null;
  if (holds) return !period || period === "today" ? { about: "balance", ...as } : null;
  if (!period) return null;
  return { about: has(/\b(vachay\w*|vachaayi|vachind\w*|vachinayi|received)\b/) ? "received" : has(/\b(migil\w*|motham|left)\b/) ? "overview" : "spent", period, ...as };
}
