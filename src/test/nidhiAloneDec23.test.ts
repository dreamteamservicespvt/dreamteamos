import { describe, expect, it } from "vitest";
import { draftOfWords, lookupOfWords } from "@/utils/nidhiAtHand";
import { claimsSaved, soundsSaved, withChange, type DraftBook } from "@/utils/nidhiDrafts";
import { amountsSaid, askedToSave, saidDrafts } from "@/utils/nidhiWords";
import { buildLedger, type MoneyAccount } from "@/utils/moneyAccounts";
import { categoriesByUse, categoryOfParty, type MoneyEntry } from "@/utils/moneyBook";

/** What the app understands without the AI (no internet, no key left), one thing changed on the card, and words that sound as if it were saved. */

const today = "2026-12-23";
const account = (id: string, name: string, kind: MoneyAccount["kind"], order: number, more: Partial<MoneyAccount> = {}): MoneyAccount =>
  ({ id, name, kind, openingBalance: 10_000, openingDate: "2026-12-10", salesLand: false, archived: false, order, ...more });
const accounts = [account("bank", "DTS", "bank", 1, { salesLand: true }), account("nova", "Nova", "bank", 2), account("mine", "Srinu", "personal", 3), account("cash", "Cash", "cash", 4)];
const entries: MoneyEntry[] = [
  { id: "e1", kind: "expense", date: "2026-12-23", amount: 500, category: "Travel", description: "Petrol", accountId: "cash", createdAtSec: 1 },
  { id: "e2", kind: "income", date: "2026-12-20", amount: 9_000, category: "Service income", description: "Logo", party: "Ramesh", accountId: "bank", createdAtSec: 2 },
];
const ledger = buildLedger({ entries, transfers: [], leads: [], payroll: [], accounts });
const book: DraftBook = { today, accounts, ledger, categories: (k) => categoriesByUse(entries, k), categoryOf: (k, p) => categoryOfParty(entries, k, p), usualAccount: () => "bank" };
const read = (s: string) => draftOfWords(s, book);

describe("a plain sentence, without her", () => {
  it.each<[string, object]>([
    ["petrol 450 cash", { kind: "expense", amount: 450, description: "Petrol", category: "Travel", accountId: "cash", date: today }],
    ["ninna tea ki 40", { amount: 40, description: "Tea", category: "Food & refreshments", accountId: "bank", date: "2026-12-22" }],
    ["Monna current bill 2,450/- upi", { amount: 2450, description: "Current bill", category: "Electricity", accountId: "bank", paymentMode: "upi", date: "2026-12-21" }],
    ["printing ki 1.2k ichanu nova nunchi", { amount: 1200, description: "Printing", accountId: "nova" }],
    ["tea 20 srinu lo", { amount: 20, accountId: "mine" }],
    ["Ramesh nunchi 25,000 vachayi", { kind: "income", amount: 25_000, party: "Ramesh", category: "Service income", accountId: "bank" }],
    ["టీ కి 350 క్యాష్", { amount: 350, category: "Food & refreshments", accountId: "cash" }],
    ["got 5000 from Ramesh", { kind: "income", amount: 5000, party: "Ramesh" }],
    ["Ramesh paid me 500", { kind: "income", amount: 500, party: "Ramesh" }],
    ["interest received 300", { kind: "income", amount: 300 }],
    ["petrol 500 paid", { kind: "expense", amount: 500, category: "Travel" }],
    ["petrol paid 500", { kind: "expense", amount: 500, category: "Travel" }],
    ["office rent paid 25000", { kind: "expense", amount: 25_000, category: "Rent" }],
    ["paid 500 for tea", { kind: "expense", amount: 500 }],
    ["commission paid 700", { kind: "expense", amount: 700 }],
    ["income tax 2000", { kind: "expense", amount: 2000 }],
    ["day before yesterday tea 40", { kind: "expense", amount: 40, description: "Tea", date: "2026-12-21" }],
    ["Rs 99 jio recharge", { amount: 99, category: "Internet & phone" }],
  ])("%s", (words, what) => expect(read(words)).toMatchObject(what));

  it.each([
    "cash lo entha undi?", "petrol entha", "petrol", "500", "500 cash", "petrol 500 kaadu 400", "tea 20 coffee 30", "2 teas 40", "dts nunchi cash ki 5000", "atm 5000 theesanu", "salary 15000 ramesh",
    "got tea 20", "Ramesh paid 500", "interest 300", "commission 700", "sale 9000", "petrol 5l", "milk 2 l", "poyina nela rent 12000", "last week tea 40",
    "repu rent 12000 gurthu cheyyi", "petrol 500 vaddu", "rent 12000 23 dec", "petrol 500 phonepe cash", "", "nenu monna oorellinappudu akkada hotel lo undi tarvatha bus stand daggara chala sepu wait chesi 900",
  ])("not sure, so not put down: %s", (words) => expect(read(words)).toBeNull());

  it("a day before the account's book began is not put down, and the same payment twice is marked", () => {
    expect(draftOfWords("monna tea 40", { ...book, today: "2026-12-11" })).toBeNull();
    expect(read("petrol 500 cash")?.twin).toEqual({ key: "expense#e1", auto: false });
  });
  it("a name that is also an account's counts as the account only where nothing else can be meant", () => {
    expect(read("nova hotel 500")).toMatchObject({ description: "Nova hotel", accountId: "bank" });
    expect(read("srinu ki 500 icha")).toMatchObject({ description: "Srinu", accountId: "bank" });
  });
  it("amounts as people type them", () => {
    expect(amountsSaid("petrol 500")).toEqual([500]);
    expect(amountsSaid("1,200/- , 2.5k and 2 lakhs")).toEqual([1200, 2500, 200_000]);
    expect(amountsSaid("tea")).toEqual([]);
  });
});

describe("amounts in words (2026-12-26)", () => {
  const amount = (s: string) => read(s)?.amount;
  it("as they are really said: joined, in halves, in parts of a lakh", () => {
    expect(["రెంట్ కి లక్షా యాభై వేల రూపాయలు", "పెట్రోల్ వెయ్యీ ఐదు వందలు", "పెట్రోల్ రెండు వేలా ఐదు వందలు", "పెట్రోల్ వేయి రూపాయలు"].map(amount)).toEqual([150000, 1500, 2500, 1000]);
    expect(["రెంట్ డెబ్బయ్యైదు వేల రూపాయలు", "రెంట్ ఇరవయ్యైదు వేలు", "రెంట్ అరవయారు వేలు", "రెంట్ ఇరవయ్యొకటి వేలు"].map(amount)).toEqual([75000, 25000, 66000, 21000]);
    expect(["పెట్రోల్ వందన్నర రూపాయలు", "పెట్రోల్ రెండు వందలన్నర", "రెంట్ అర లక్ష", "రెంట్ పావు లక్ష", "రెంట్ ముప్పావు లక్ష"].map(amount)).toEqual([150, 250, 50000, 25000, 75000]);
    expect(["tea 2 vandalu", "petrol 5 hundred", "పెట్రోల్ 5 వందలు"].map(amount)).toEqual([200, 500, 500]);
  });
  it("shelves and half a kilo are no money", () => {
    expect(read("అరలు 500")).toMatchObject({ amount: 500, description: "Aralu" });
    expect(amount("అర కిలో స్వీట్స్ 200")).toBe(200);
  });
  it("where a part of the amount was not understood, it is not entered without that part", () => {
    for (const s of ["rent laksha 50 velu", "rent oka laksha 50 velu bank", "petrol veyyi 500", "petrol 5 vandala 50", "రెంట్ పావు తక్కువ లక్ష", "పెట్రోల్ ఐదారు వేలు", "tea okkokkariki 50"]) expect([s, read(s)]).toEqual([s, null]);
    expect(read("Koti ki 500")).toMatchObject({ amount: 500 }); // a man's name
  });
});

describe("a plain question, without her", () => {
  it.each<[string, object]>([
    ["Ee roju entha ayyindi?", { about: "spent", period: "today" }], ["Cash lo entha undi?", { about: "balance" }], ["Ee nela deniki ekkuva ayyindi?", { about: "spent", period: "this_month" }],
    ["ee nela entha migilindi", { about: "overview", period: "this_month" }], ["ee roju entha vachindi", { about: "received", period: "today" }], ["bank lo entha undi", { about: "balance" }],
  ])("%s", (q, what) => expect(lookupOfWords(q)).toEqual(what));
  it.each(["petrol 500 cash", "ela unnav", "Ramesh ki entha icham", "", "avunu"])("hers to answer: %s", (q) => expect(lookupOfWords(q)).toBeNull());
});

describe("one thing changed on the card", () => {
  const petrol = { ...read("petrol 500")!, id: 4 };
  it("what was a guess is none any more, the rest stays", () => {
    expect(petrol.guessed).toEqual({ category: true, account: true });
    const cash = withChange(petrol, { accountId: "cash" }, ledger);
    expect(cash).toMatchObject({ id: 4, accountId: "cash", amount: 500, guessed: { category: true, account: false } });
    expect(withChange(cash, { category: "Marketing" }, ledger)).toMatchObject({ category: "Marketing", guessed: { category: false, account: false } });
  });
  it("another day: the same payment is looked for there, and a typed balance that held it does not follow", () => {
    expect(withChange({ ...petrol, held: true }, { category: "Travel" }, ledger).held).toBe(true);
    const before = withChange({ ...petrol, held: true }, { date: "2026-12-22" }, ledger);
    expect(before.twin).toBeUndefined(); expect(before.held).toBeUndefined();
    expect(withChange(before, { date: today }, ledger).twin).toMatchObject({ key: "expense#e1" });
  });
});

describe("nothing sounds saved before it is", () => {
  const names = (id: string) => accounts.find((a) => a.id === id)?.name ?? "";
  it("the app's own question never does, in any of its forms, and always asks", () => {
    const tea = { ...read("tea 40 cash")!, twin: undefined }, came = { ...read("Ramesh nunchi 25,000 vachayi")! }, move = { ...tea, kind: "transfer" as const, toId: "bank" };
    for (const drafts of [[tea], [came], [move], [tea, came], [tea, tea, move]]) for (let turn = 0; turn < 6; turn++) {
      const said = saidDrafts(drafts, null, names, turn);
      expect(soundsSaved(said)).toBe(false); expect(askedToSave(said)).toBe(true); expect(said).not.toMatch(/nundi/);
    }
  });
  it.each(["Tea ki ₹350 raasanu. Save cheyyana?", "రాశాను, సేవ్ చేయనా?", "₹350 cash nunchi pettanu. Save cheyyana?", "add chesanu, correct ah?"])("sounds so, though she asks: %s", (s) => { expect(soundsSaved(s)).toBe(true); expect(claimsSaved(s)).toBe(false); });
  it.each(["రాశాను.", "Sare, pettanu.", "₹500 raasanu. Inkemaina unda?", "Save chesanu, inkemaina?", "add ayyindi", "టీ కి మూడు వందల యాభై రాసేశాను", "book lo vesanu", "note chesukunnanu"])("says so: %s", (s) => expect(claimsSaved(s)).toBe(true));
  it.each(["Reminder pettanu.", "gurthu pettukunnanu, repu cheptha", "Petrol ki entha?", "Cash nunchi pettana?", "Inka raayaledu, save cheyyana?", "ayyo, chala kharchu"])("neither: %s", (s) => expect(claimsSaved(s)).toBe(false));
});
