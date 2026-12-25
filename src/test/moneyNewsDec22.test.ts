/**
 * What the others hear when money moves (2026-12-22, `utils/moneyNews`), and the usual bills (`utils/moneyRepeat`).
 */
import { describe, expect, it } from "vitest";
import { NEWS_KEPT, billNews, checkNews, eveningNews, eventNews, moneyLink, newsIn, phonesIn, readMoneyEvent, roomFor, wantsNews, type KeptNews, type MoneyBell, type MoneyEvent } from "@/utils/moneyNews";
import { billWords, billsDue, billsFrom, wordsLater } from "@/utils/moneyRepeat";
import type { MoneyEntry } from "@/utils/moneyBook";

const event = (over: Partial<MoneyEvent>): MoneyEvent => ({ id: "e1", at: 1_797_900_000_000, act: "added", what: "expense", amount: 4500, ...over });

describe("the words of an event", () => {
  it("says the money first, then what for, then who", () => {
    expect(eventNews(event({ category: "Rent", description: "Office rent", party: "Ramesh", account: "DTS bank" }), "Srinu"))
      .toEqual({ type: "money_added", title: "₹4,500 spent · Rent", body: "Office rent · to Ramesh · DTS bank · added by Srinu" });
    expect(eventNews(event({ what: "income", amount: 12000.5, category: "Refund", description: "Refund", party: "Meta", account: "DTS bank", day: "2026-12-20" }), "Govardhan"))
      .toEqual({ type: "money_added", title: "₹12,000.50 came in · Refund", body: "from Meta · DTS bank · dated 20 Dec · added by Govardhan" });
    expect(eventNews(event({ what: "transfer", amount: 5000, account: "DTS bank", to: "Cash" }), "Srinu"))
      .toEqual({ type: "money_added", title: "₹5,000 moved · DTS bank → Cash", body: "added by Srinu" });
  });

  it("a change says both amounts when the amount changed, and only then", () => {
    expect(eventNews(event({ act: "changed", before: 4500, amount: 5000, category: "Rent", account: "Cash" }), "Srinu").title).toBe("₹4,500 is now ₹5,000 · Rent");
    expect(eventNews(event({ act: "changed", before: 4500, category: "Rent" }), "Srinu").title).toBe("Changed: ₹4,500 · Rent");
    expect(eventNews(event({ act: "deleted", category: "Rent", description: "Office rent" }), "Srinu"))
      .toEqual({ type: "money_deleted", title: "Deleted: ₹4,500 · Rent", body: "Office rent · deleted by Srinu" });
  });

  it("a balance typed, one account or all of them together", () => {
    expect(eventNews(event({ act: "balance", what: undefined, amount: 231400, accounts: [{ name: "DTS bank", amount: 231400 }] }), "Srinu"))
      .toEqual({ type: "money_balance", title: "DTS bank holds ₹2,31,400", body: "Typed by Srinu. Everything after this moves it." });
    expect(eventNews(event({ act: "balance", what: undefined, amount: 243700, accounts: [{ name: "DTS bank", amount: 231400 }, { name: "Cash", amount: 12300 }] }), "Srinu"))
      .toEqual({ type: "money_balance", title: "Counting starts from ₹2,43,700", body: "DTS bank ₹2,31,400 · Cash ₹12,300 · typed by Srinu" });
  });

  it("a check that matches, and one that does not", () => {
    expect(eventNews(event({ act: "checked", what: undefined, account: "DTS bank", amount: 1000, before: 1000, day: "2026-12-31" }), "Srinu"))
      .toEqual({ type: "money_check", title: "DTS bank matches: ₹1,000", body: "Checked for 31 Dec by Srinu." });
    expect(eventNews(event({ act: "checked", what: undefined, account: "Cash", amount: 500, before: 1000 }), "Srinu"))
      .toEqual({ type: "money_check", title: "Cash: ₹500 apart", body: "It really holds ₹500, the app says ₹1,000. Checked by Srinu." });
  });
});

describe("one person's bell", () => {
  const news = (at: number, over: Partial<KeptNews> = {}): KeptNews => ({ type: "money_added", title: `at ${at}`, body: "", at, ...over });
  const full: MoneyBell = { moneyNews: Object.fromEntries(Array.from({ length: NEWS_KEPT }, (_, i) => [`n${i}`, news(i + 10)])) };

  it("the newest first, and only what is news", () => {
    expect(newsIn(undefined)).toEqual([]);
    // Marked as read on a phone without internet, after it had fallen off: the mark alone comes back.
    expect(newsIn({ moneyNews: { a: news(1), gone: { read: true } as KeptNews, b: news(2, { read: true }) } }).map(([id]) => id)).toEqual(["b", "a"]);
  });
  it("makes room for a new one: the oldest falls off, a mark without news first", () => {
    expect(roomFor(undefined, "x", 5)).toEqual([]);
    expect(roomFor({ moneyNews: { a: news(1) } }, "x", 5)).toEqual([]);
    expect(roomFor(full, "x", 1000)).toEqual(["n0"]);
    expect(roomFor({ moneyNews: { ...full.moneyNews, gone: { read: true } as KeptNews } }, "x", 1000)!.sort()).toEqual(["gone", "n0"]);
  });
  it("tells nothing twice, and nothing older than all it keeps", () => {
    expect(roomFor({ moneyNews: { a: news(1) } }, "a", 5)).toBeNull();
    expect(roomFor(full, "x", 3)).toBeNull();
    expect(roomFor(full, "x", 12)).toEqual(["n0"]);
  });
  it("the phones that can ring", () => {
    expect(phonesIn(undefined)).toEqual([]);
    expect(phonesIn({ moneyPhones: { d1: { token: "a", platform: "android", seenAt: 5 }, d2: { token: "", platform: "android", seenAt: 5 }, d3: null as never } })).toEqual([{ device: "d1", token: "a", platform: "android", seenAt: 5 }]);
  });
});

describe("what a device sent is checked before it is used", () => {
  it("takes a real event and cuts what is too long", () => {
    const read = readMoneyEvent({ ...event({ category: "Rent", description: "  a \n b ", account: "x".repeat(90) }), extra: "no" });
    expect(read).toMatchObject({ id: "e1", act: "added", what: "expense", amount: 4500, description: "a b" });
    expect(read!.account).toHaveLength(40);
    expect(read).not.toHaveProperty("extra");
  });
  it.each([
    ["nothing", null], ["a word", "hello"], ["no id", { ...event({}), id: "" }], ["no amount", { ...event({}), amount: "4500" }], ["an unknown act", { ...event({}), act: "burn" }],
    ["an entry without its kind", { ...event({}), what: undefined }], ["no time", { ...event({}), at: NaN }],
  ])("refuses %s", (_, raw) => expect(readMoneyEvent(raw)).toBeNull());
});

describe("the daily notices", () => {
  it("the evening: what moved, or a question when nobody typed anything", () => {
    expect(eveningNews({ income: 12000, expense: 4500, byHand: 2, total: 231400 })).toMatchObject({ title: "Today: ₹12,000 in, ₹4,500 out", body: "The accounts hold ₹2,31,400." });
    expect(eveningNews({ income: 0, expense: 0, byHand: 1, total: 100 }).title).toBe("Today: money moved between accounts");
    expect(eveningNews({ income: 0, expense: 0, byHand: 0, total: 100 })).toMatchObject({ title: "Spent anything today?", body: "No expense was added today. The accounts hold ₹100." });
    expect(eveningNews({ income: 5000, expense: 0, byHand: 0, total: 5100 }).body).toBe("Today: ₹5,000 in, by itself. No expense was added today. The accounts hold ₹5,100.");
  });
  it("the month's end and the usual bills", () => {
    expect(checkNews("2026-12-31", ["DTS bank", "Cash"])).toMatchObject({ title: "December is over: check the balance", body: "Does DTS bank and Cash hold what the app says? It takes a minute, and no entry stays missing." });
    expect(billNews([{ title: "Office rent", amount: 25000 }])).toMatchObject({ title: "Office rent: paid this month?", body: "It was ₹25,000 last time, and it is not added yet. Tap to add it." });
    expect(billNews([{ title: "Office rent", amount: 25000 }, { title: "Electricity", amount: 900 }]))
      .toMatchObject({ title: "2 usual bills are not added yet", body: "Office rent and Electricity. Paid already? Add them." });
  });
  it("everything rings unless a person switched it off", () => {
    expect(wantsNews(undefined, "entries")).toBe(true);
    expect(wantsNews({ evening: false }, "evening")).toBe(false);
    expect(wantsNews({ evening: false }, "reminders")).toBe(true);
  });
  it("leads each admin to their own page", () => {
    expect(moneyLink("tech_admin", "expense#a b")).toBe("/tech-admin/money?entry=expense%23a%20b");
    expect(moneyLink("sales_admin")).toBe("/sales-admin/money");
  });
});

let n = 0;
const paid = (date: string, over: Partial<MoneyEntry> = {}): MoneyEntry => ({ id: `x${++n}`, kind: "expense", date, category: "Marketing", description: "Hoarding", amount: 1000, createdAtSec: n, ...over });

describe("the usual bills", () => {
  const rent = (date: string, over: Partial<MoneyEntry> = {}) => paid(date, { category: "Rent", description: "Office rent", amount: 25000, ...over });

  it("rent paid last month is asked for from three days before its day, until it is added", () => {
    const book = [rent("2026-12-05", { description: "Office rent Dec" })];
    expect(billsDue(book, "2027-01-01")).toEqual([]);
    expect(billsDue(book, "2027-01-02")).toMatchObject([{ day: "2027-01-05", last: { amount: 25000 } }]);
    expect(billsDue(book, "2027-01-20")).toHaveLength(1);
    expect(billsDue([...book, rent("2027-01-06", { description: "Office rent January 2027" })], "2027-01-20")).toEqual([]);
  });
  it("another kind of expense needs two of the last three months", () => {
    expect(billsDue([paid("2026-12-10")], "2027-01-12")).toEqual([]);
    expect(billsDue([paid("2026-12-10"), paid("2026-10-12", { amount: 900 })], "2027-01-12")).toMatchObject([{ day: "2027-01-10", last: { amount: 1000 } }]);
    // Three months ago is the limit.
    expect(billsDue([paid("2026-12-10"), paid("2026-09-12")], "2027-01-12")).toEqual([]);
  });
  it("is called what it is called this month, also over New Year", () => {
    const book = [rent("2026-12-05", { description: "Office rent Dec 2026" })];
    expect(billsDue(book, "2027-01-05")[0].title).toBe("Office rent Jan 2027");
    expect(billsDue([rent("2026-12-05", { description: "" })], "2027-01-05")[0].title).toBe("Rent");
    expect(wordsLater("Rent for November", "2026-11-05", 1)).toBe("Rent for December");
    expect(wordsLater("CURRENT BILL OCT", "2026-11-03", 1)).toBe("CURRENT BILL NOV"); // paid a month later, as always
    expect(wordsLater("rent sept, 2026", "2026-09-05", 2)).toBe("rent nov, 2026");
    expect(wordsLater("Rent May", "2026-05-05", 1)).toBe("Rent June");
    expect(wordsLater("Diwali Oct dues", "2026-12-05", 1)).toBe("Diwali Oct dues"); // another month altogether
    expect(wordsLater("Marketing decor, 3 seats", "2026-12-05", 1)).toBe("Marketing decor, 3 seats");
  });
  it("a bill from before the count began is in the typed balance already", () => {
    const book = [rent("2026-11-05"), paid("2026-11-27", { category: "Internet & phone", description: "Fibre" })];
    expect(billsDue(book, "2026-12-24", "2026-12-23").map((b) => b.title)).toEqual(["Fibre"]);
    expect(billsDue(book, "2026-12-24")).toHaveLength(2);
  });
  it("written in other words this month, it is still that bill; another one of its kind is not", () => {
    const book = [rent("2026-12-05", { description: "Office rent" }), rent("2026-12-06", { description: "Godown", amount: 6000 })];
    expect(billsDue([...book, rent("2027-01-04", { description: "January shop", amount: 25500 })], "2027-01-20").map((b) => b.title)).toEqual(["Godown"]);
    expect(billsDue([...book, rent("2027-01-04", { description: "January shop", amount: 5000 })], "2027-01-20").map((b) => b.title)).toEqual(["Office rent"]);
    expect(billsDue([...book, paid("2027-01-04", { category: "Travel" })], "2027-01-20")).toHaveLength(2);
  });
  it("tea every day is not a bill, and neither is one that stopped", () => {
    const tea = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-12-02", "2026-12-03", "2026-12-04"].map((d) => paid(d, { description: "Tea" }));
    expect(billsDue(tea, "2027-01-20")).toEqual([]);
    expect(billsDue([rent("2026-10-05"), rent("2026-11-05")], "2027-01-20")).toEqual([]);
  });
  it("the same shop with other words is one bill, two shops are two", () => {
    const book = [paid("2026-11-08", { category: "Internet & phone", party: "Act Fibernet", description: "Net bill 11" }), paid("2026-12-09", { category: "Internet & phone", party: "ACT fibernet", description: "Office wifi" }), paid("2026-12-20", { category: "Internet & phone", party: "Airtel" })];
    expect(billsDue(book, "2027-01-25").map((b) => [b.last.party, b.day])).toEqual([["ACT fibernet", "2027-01-08"], ["Airtel", "2027-01-20"]]);
  });
  it("next month's rent, paid some days early, is next month's: not asked for again on the 1st", () => {
    const book = [rent("2026-10-01", { description: "Rent Oct" }), rent("2026-11-01", { description: "Rent Nov" }), rent("2026-11-30", { description: "Rent Dec" })];
    expect(billsDue(book, "2026-12-01")).toEqual([]);
    expect(billsDue(book, "2026-12-28")).toEqual([]);
    expect(billsDue(book, "2027-01-01").map((b) => [b.title, b.day])).toEqual([["Rent Jan", "2027-01-01"]]);
    // Paid once a month, and once late: that is still its own month's.
    expect(billsDue([rent("2026-10-01"), rent("2026-11-30")], "2026-12-01")).toHaveLength(1);
  });
  it("a bill that comes on the 1st and the 28th of every month is still asked for", () => {
    const book = ["2026-10-01", "2026-10-28", "2026-11-01", "2026-11-28"].map((d) => rent(d));
    expect(billsDue(book, "2026-12-20")).toHaveLength(1);
  });
  it("a bill of the 31st falls on the last day of a shorter month", () => {
    expect(billsDue([rent("2027-01-31")], "2027-02-26")).toMatchObject([{ day: "2027-02-28" }]);
  });
  it("income is never a bill, and the year's end does not matter", () => {
    expect(billsDue([rent("2026-12-05", { kind: "income" })], "2027-01-20")).toEqual([]);
    expect(billsFrom("2027-01-20")).toBe("2026-10-01");
    expect(billsFrom("2026-12-22")).toBe("2026-09-01");
    expect(billWords("Office rent, Dec 2026 (3)")).toBe("office rent");
    expect(billWords("మే నెల అద్దె")).toBe("మే నెల అద్దె");
  });
});
