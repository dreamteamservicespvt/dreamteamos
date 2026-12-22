import { describe, expect, it } from "vitest";
import { checksDue, checkState, heldOn, lastMonthEnd, matchStatement, whyApart, type Reason } from "@/utils/moneyCheck";
import { accountFigures, buildLedger, toMoneyAccount, toTransfer, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import { toMoneyEntry, type MoneyEntry } from "@/utils/moneyBook";
import type { BankStatement } from "@/utils/bankStatement";

/** The monthly balance check (2026-12-22): where a difference comes from, and the statement set against the book. */

const account = (id: string, over: Record<string, unknown> = {}): MoneyAccount =>
  toMoneyAccount(id, { name: id, kind: "bank", openingBalance: 100000, openingDate: "2026-11-01", salesLand: id === "dts", order: 1, ...over });

let made = 0;
const entry = (kind: "income" | "expense", date: string, amount: number, over: Record<string, unknown> = {}): MoneyEntry =>
  toMoneyEntry(kind, `e${++made}`, { date, amount, category: kind === "income" ? "Interest" : "Office", description: `thing ${made}`, accountId: "dts", createdAt: { seconds: made }, ...over });
const out = (date: string, amount: number, over = {}) => entry("expense", date, amount, over);
const into = (date: string, amount: number, over = {}) => entry("income", date, amount, over);

const book = (accounts: MoneyAccount[], entries: MoneyEntry[], transfers: Record<string, unknown>[] = []): LedgerLine[] =>
  buildLedger({ entries, transfers: transfers.map((t, i) => toTransfer(`t${i}`, t)), leads: [], payroll: [], accounts });

/** A payment of a sale, as the ledger holds it. */
const sale = (key: string, date: string, amount: number, client = "Ravi Silks", accountId = "dts"): LedgerLine =>
  ({ key, source: "sale", kind: "income", date, amount, accountId, category: "Sales", description: `${client} · Poster`, auto: true, createdAtSec: 0 });

const statement = (lines: [string, number, string?][], over: Partial<BankStatement> & { began?: number } = {}): BankStatement => {
  const { began = 100000, ...rest } = over;
  const all = lines.map(([date, amount, text = "UPI"]) => ({ date, amount, text }));
  return { lines: all, from: "2026-11-01", to: "2026-11-30", closing: Math.round((began + all.reduce((s, l) => s + l.amount, 0)) * 100) / 100, gaps: 0, ...rest };
};

describe("the days a check is for", () => {
  it("the last day of the month before", () => {
    expect(lastMonthEnd("2026-12-22")).toBe("2026-11-30");
    expect(lastMonthEnd("2027-01-01")).toBe("2026-12-31");
    expect(lastMonthEnd("2028-03-31")).toBe("2028-02-29");
  });

  it("is due for every bank and cash account that was open then, until somebody checks that day or a later one", () => {
    const due = (over: Record<string, unknown>) => checksDue([account("dts", over)], "2026-12-22").accounts.length;
    expect(checksDue([], "2026-12-22").day).toBe("2026-11-30");
    expect(due({})).toBe(1);
    expect(due({ kind: "cash" })).toBe(1);
    expect(due({ kind: "personal" })).toBe(0);
    expect(due({ archived: true })).toBe(0);
    expect(due({ openingDate: "2026-12-01" })).toBe(0);
    expect(due({ checks: [{ date: "2026-10-31", balance: 1, at: 1 }] })).toBe(1);
    expect(due({ checks: [{ date: "2026-11-30", balance: 1, at: 1 }] })).toBe(0);
    expect(due({ checks: [{ date: "2026-12-05", balance: 1, at: 1 }] })).toBe(0);
  });
});

describe("checkState", () => {
  const at = (day: string, hour = 12) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();

  it("compares a past day with the book as it is now: a correction settles it, a mistake shows again", () => {
    const a = account("dts", { checks: [{ date: "2026-11-30", balance: 95000, app: 100000, at: at("2026-12-02") }] });
    expect(checkState(a, book([a], []))?.off).toBe(-5000);
    expect(checkState(a, book([a], [out("2026-11-10", 5000)]))?.off).toBe(0);
    expect(checkState(a, book([a], [out("2026-11-10", 5000), out("2026-12-01", 700)]))?.off).toBe(0); // after the day
    expect(checkState(a, book([a], [out("2026-11-10", 5000), out("2026-11-11", 0.5)]))?.off).toBe(0.5);
  });

  it("a check made on its own day holds, whatever is entered later that day", () => {
    const right = account("dts", { checks: [{ date: "2026-12-22", balance: 100000, app: 100000, at: at("2026-12-22", 15) }] });
    expect(checkState(right, book([right], [out("2026-12-22", 400)]))?.off).toBe(0);
    const wrong = account("dts", { checks: [{ date: "2026-12-22", balance: 99600, app: 100000, at: at("2026-12-22", 15) }] });
    expect(checkState(wrong, book([wrong], []))?.off).toBe(-400);
    expect(checkState(wrong, book([wrong], [out("2026-12-22", 400)]))?.off).toBe(0);
  });

  it("forgets a check from before the books were opened again", () => {
    const a = account("dts", { openingDate: "2026-12-10", checks: [{ date: "2026-11-30", balance: 1, at: at("2026-12-01") }] });
    expect(checkState(a, book([a], []))).toBeNull();
    expect(heldOn(a, [], "2026-12-09")).toBeNull();
    expect(heldOn(a, [], "2026-12-10")).toBe(100000);
  });
});

describe("whyApart: each reason, put right, makes the two agree", () => {
  const dts = account("dts"), cash = account("cash", { kind: "cash", openingBalance: 5000, order: 2 });
  const why = (entries: MoneyEntry[], balance: number, more: { awaiting?: LedgerLine[]; accounts?: MoneyAccount[]; transfers?: Record<string, unknown>[]; date?: string; lines?: LedgerLine[]; self?: MoneyAccount } = {}) => {
    const accounts = more.accounts ?? [dts, cash];
    return whyApart({ account: more.self ?? dts, accounts, ledger: [...(more.lines ?? []), ...book(accounts, entries, more.transfers)], awaiting: more.awaiting ?? [], check: { date: more.date ?? "2026-11-30", balance } });
  };
  const kinds = (r: Reason[]) => r.map((x) => x.kind);

  it("nothing apart, nothing said", () => expect(why([out("2026-11-10", 500)], 99500)).toEqual([]));

  it("the starting balance already held that day's movements", () => {
    const r = why([out("2026-11-01", 500), into("2026-11-01", 2000), out("2026-11-10", 300)], 99700);
    expect(r[0]).toEqual({ kind: "start", opening: 98500 });
    const right = account("dts", { openingBalance: 98500 });
    expect(heldOn(right, book([right], [out("2026-11-01", 500), into("2026-11-01", 2000), out("2026-11-10", 300)]), "2026-11-30")).toBe(99700);
  });

  it("a sale that waits for approval", () => {
    const waits = sale("s1#opening", "2026-11-20", 5000);
    expect(why([], 105000, { awaiting: [sale("s0#opening", "2026-11-19", 700), waits] })[0]).toEqual({ kind: "awaiting", line: waits });
    expect(why([], 105000, { awaiting: [sale("s1#opening", "2026-12-02", 5000)] })).toEqual([]); // after the day
  });

  it("cash taken out of the bank and never entered: the two accounts are apart by the same amount", () => {
    const counted = account("cash", { kind: "cash", openingBalance: 5000, order: 2, checks: [{ date: "2026-11-30", balance: 15000, app: 5000, at: new Date("2026-12-01T10:00:00").getTime() }] });
    const r = why([], 90000, { accounts: [dts, counted] });
    expect(r[0].kind).toBe("transfer");
    expect(r[0].other?.id).toBe("cash");
  });

  it("the same payment typed twice, or typed by hand although it comes by itself", () => {
    const a = out("2026-11-10", 1200, { description: "Diesel" }), b = out("2026-11-11", 1200, { description: "diesel", category: "Travel" });
    expect(why([a, b], 98800)[0]).toMatchObject({ kind: "twice", line: { entry: { id: b.id } } });
    const typed = into("2026-11-20", 5000, { description: "advance" });
    expect(why([typed], 105000, { lines: [sale("s1#opening", "2026-11-19", 5000)] })[0]).toMatchObject({ kind: "twice", line: { entry: { id: typed.id } } });
    // Two different things that cost the same are not the same thing.
    expect(kinds(why([out("2026-11-10", 500, { category: "Food" }), out("2026-11-10", 500, { category: "Travel" })], 99500))).toEqual(["only"]);
  });

  it("money in entered as money out", () => {
    expect(why([out("2026-11-10", 700)], 100700)[0]).toMatchObject({ kind: "side", line: { amount: 700 } });
    expect(why([into("2026-11-10", 700)], 99300)[0]).toMatchObject({ kind: "side", line: { amount: 700 } });
  });

  it("it is in another account, also as a transfer from the wrong one", () => {
    expect(why([out("2026-11-10", 700, { accountId: "cash" })], 99300)[0]).toMatchObject({ kind: "elsewhere", line: { accountId: "cash" } });
    const nova = account("nova", { order: 3 });
    expect(why([], 90000, { accounts: [dts, cash, nova], transfers: [{ date: "2026-11-15", amount: 10000, fromId: "nova", toId: "cash" }] })[0]).toMatchObject({ kind: "elsewhere", line: { source: "transfer" } });
  });

  it("it is dated a day later here than in the bank", () => {
    expect(why([out("2026-12-01", 900)], 99100)[0]).toMatchObject({ kind: "later", line: { date: "2026-12-01" } });
    expect(why([out("2026-12-09", 900)], 99100)).toEqual([]);
  });

  it("one entry of exactly this amount, one somebody typed before an automatic one", () => {
    expect(why([], 100000, { lines: [sale("s1#opening", "2026-11-19", 5000)] })).toMatchObject([{ kind: "only", line: { source: "sale" } }]);
    const typed = into("2026-11-02", 5000);
    expect(why([typed], 105000, { lines: [sale("s1#opening", "2026-11-19", 5000)] })).toMatchObject([{ kind: "only", line: { entry: { id: typed.id } } }]);
  });

  it("at most three, and none of them by 'about'", () => {
    const many = [out("2026-11-01", 500), out("2026-11-02", 500), out("2026-11-03", 500), out("2026-11-20", 250), into("2026-11-05", 500, { accountId: "cash" })];
    expect(why(many, 99250 - 1000 + 500)).toHaveLength(3);
    expect(why(many, 98250.01)).toEqual([]);
  });
});

describe("matchStatement", () => {
  const dts = account("dts"), cash = account("cash", { kind: "cash", openingBalance: 5000, order: 2 });
  const match = (entries: MoneyEntry[], s: BankStatement, more: { awaiting?: LedgerLine[]; lines?: LedgerLine[]; self?: MoneyAccount; today?: string; transfers?: Record<string, unknown>[] } = {}) => {
    const self = more.self ?? dts;
    const ledger = [...(more.lines ?? []), ...book([self, cash], entries, more.transfers)];
    return matchStatement({ account: self, ledger, awaiting: more.awaiting ?? [], statement: s, today: more.today ?? "2026-12-22" });
  };

  it("everything found: nothing apart", () => {
    const r = match([out("2026-11-03", 1500), into("2026-11-05", 700)], statement([["2026-11-03", -1500], ["2026-11-05", 700]]));
    expect(r).toMatchObject({ off: 0, found: 2, missing: [], extra: [], late: [], before: 0 });
    expect(r).not.toHaveProperty("opening");
  });

  it("the missed entry, and the one the bank does not know", () => {
    const wrong = out("2026-11-09", 80, { description: "tea" });
    const r = match([out("2026-11-03", 1500), wrong], statement([["2026-11-03", -1500], ["2026-11-12", -999, "UPI/DR/1/SUNRISE CAFE/x"]]));
    expect(r).toMatchObject({ off: -919, found: 1, before: 0 });
    expect(r.missing.map((m) => m.bank.amount)).toEqual([-999]);
    expect(r.extra.map((l) => l.entry?.id)).toEqual([wrong.id]);
  });

  it("the bank is some days later; two of one amount are told apart by the name", () => {
    const r = match(
      [out("2026-11-06", 500, { description: "Swiggy lunch" }), out("2026-11-13", 4000, { description: "cheque" })],
      statement([["2026-11-06", -500, "UPI/DR/1/RAVI TEJA"], ["2026-11-06", -500, "UPI/DR/2/SWIGGY"], ["2026-11-20", -4000, "CLG CHEQUE"]]),
    );
    expect(r.found).toBe(2);
    expect(r.missing.map((m) => m.bank.text)).toEqual(["UPI/DR/1/RAVI TEJA"]);
  });

  it("more than four days apart only when nothing else could be meant", () => {
    const s = statement([["2026-11-20", -4000]]);
    expect(match([out("2026-11-13", 4000)], s).found).toBe(1);
    const two = match([out("2026-11-13", 4000), out("2026-11-14", 4000)], s);
    expect(two).toMatchObject({ found: 0 });
    expect([two.missing.length, two.extra.length]).toEqual([1, 2]);
    expect(match([out("2026-11-05", 4000)], s).found).toBe(0);
  });

  it("one payment for two entries, and two for one", () => {
    expect(match([out("2026-11-06", 500), out("2026-11-06", 700), out("2026-11-07", 90)], statement([["2026-11-06", -1200], ["2026-11-07", -90]]))).toMatchObject({ found: 2, missing: [], extra: [], before: 0 });
    expect(match([into("2026-11-06", 1200)], statement([["2026-11-06", 500], ["2026-11-07", 700]]))).toMatchObject({ found: 2, missing: [], extra: [] });
    // Two ways to add up is no answer.
    expect(match([out("2026-11-06", 600), out("2026-11-06", 600), out("2026-11-06", 400), out("2026-11-06", 800)], statement([["2026-11-06", -1200]])).found).toBe(0);
  });

  it("a sale that waits for approval and a payment in another account are not to be added again", () => {
    const waits = sale("s1#opening", "2026-11-12", 5000), inCash = out("2026-11-14", 300, { accountId: "cash", description: "Diesel" });
    const r = match([inCash], statement([["2026-11-12", 5000, "NEFT RAVI SILKS"], ["2026-11-14", -300, "UPI DIESEL"], ["2026-11-15", -300, "UPI OTHER"]]), { awaiting: [waits] });
    expect(r.missing.map((m) => [m.bank.amount, m.awaiting?.key, m.elsewhere?.entry?.id])).toEqual([[-300, undefined, undefined], [-300, undefined, inCash.id], [5000, "s1#opening", undefined]]);
  });

  it("cash taken out at a machine, entered as a transfer, is found", () => {
    expect(match([], statement([["2026-11-14", -10000, "ATM WDL"]]), { transfers: [{ date: "2026-11-14", amount: 10000, fromId: "dts", toId: "cash" }] })).toMatchObject({ off: 0, found: 1, missing: [], extra: [] });
  });

  it("dated after the month here, inside it at the bank: said as its own thing", () => {
    const r = match([out("2026-12-01", 900)], statement([["2026-11-30", -900]]));
    expect(r).toMatchObject({ off: -900, found: 1, missing: [], extra: [], before: 0 });
    expect(r.late.map((l) => l.date)).toEqual(["2026-12-01"]);
  });

  describe("the day the books were opened", () => {
    const evening = (balance: number) => account("dts", { openingDate: "2026-11-10", openingBalance: balance });
    // The bank: 1,00,000 in the morning, −15,000, +25,000, −400 that day, then −700.
    const s = statement([["2026-11-05", -100], ["2026-11-10", -15000], ["2026-11-10", 25000], ["2026-11-10", -400], ["2026-11-12", -700]], { began: 100100 });

    it("the typed balance held the first movements already: they are not missed entries", () => {
      const r = match([out("2026-11-12", 700)], s, { self: evening(110000) });
      expect(r.missing.map((m) => m.bank.amount)).toEqual([-400]);
      expect(r).toMatchObject({ off: -400, before: 0 });
      expect(r).not.toHaveProperty("opening");
      expect(match([out("2026-11-12", 700)], s, { self: evening(109600) })).toMatchObject({ off: 0, missing: [], before: 0 });
    });

    it("typed as the day began: every movement of the day is counted", () => {
      const r = match([out("2026-11-12", 700)], s, { self: evening(100000) });
      expect(r.missing).toHaveLength(3);
      expect(r.before).toBe(0);
    });

    it("the app counts one of them as well: the starting balance is wrong, and the bank says what it was", () => {
      const r = match([out("2026-11-12", 700)], s, { self: evening(109600), lines: [sale("s1#opening", "2026-11-10", 25000)] });
      expect(r).toMatchObject({ opening: 100000, off: -25000, before: 0 });
      expect(r.missing.map((m) => m.bank.amount)).toEqual([-400, -15000]);
      const right = evening(100000);
      const settled = match([out("2026-11-12", 700), out("2026-11-10", 400), out("2026-11-10", 15000)], s, { self: right, lines: [sale("s1#opening", "2026-11-10", 25000)] });
      expect(settled).toMatchObject({ off: 0, missing: [], extra: [], before: 0 });
    });
  });

  it("a statement that starts later: what was apart before it is said, not guessed", () => {
    const r = match([out("2026-11-03", 1000), out("2026-11-20", 60)], statement([["2026-11-20", -60]], { from: "2026-11-15", began: 98500 }));
    expect(r).toMatchObject({ off: -500, found: 1, missing: [], extra: [], before: -500 });
  });

  it("a period that runs into the future ends at the last line the bank printed", () => {
    const r = match([out("2026-12-10", 60), out("2026-12-19", 70)], statement([["2026-12-10", -60]], { from: "2026-12-01", to: "2026-12-31" }));
    expect(r).toMatchObject({ to: "2026-12-10", extra: [], off: 0 });
  });

  it("without balances in the file nothing is claimed about them", () => {
    const s = statement([["2026-11-20", -60]]);
    delete s.closing;
    expect(match([], s)).toMatchObject({ off: null, before: 0, missing: [{ bank: { amount: -60 } }] });
  });

  it("any book against any bank: what it lists always explains the whole difference, and a missed amount nobody else has is always listed", () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let round = 0; round < 150; round++) {
      const truth = Array.from({ length: 5 + rnd(30) }, (_, i) => ({ day: `2026-11-${String(1 + rnd(30)).padStart(2, "0")}`, amount: (rnd(2) ? 1 : -1) * (rnd(4) ? 1000 + round * 50 + i : 499), id: i })).sort((a, b) => (a.day < b.day ? -1 : 1));
      const missed = new Set(truth.filter(() => rnd(6) === 0).map((t) => t.id));
      const entries = truth.filter((t) => !missed.has(t.id)).map((t) => entry(t.amount > 0 ? "income" : "expense", t.day, Math.abs(t.amount)));
      if (rnd(2)) entries.push(out(`2026-11-${10 + rnd(15)}`, 77777));
      const r = match(entries, statement(truth.map((t) => [t.day, t.amount])));
      expect(r.before).toBe(0);
      const listed = r.missing.map((m) => m.bank.amount);
      for (const t of truth) if (missed.has(t.id) && Math.abs(t.amount) !== 499) expect(listed).toContain(t.amount);
      expect(r.found + r.missing.length).toBe(truth.length);
      expect(r.extra.some((l) => l.amount === 77777)).toBe(entries.some((e) => e.amount === 77777));
      const held = accountFigures([dts], book([dts], entries), { upTo: "2026-11-30" }).get("dts")!.balance;
      const sum = listed.reduce((x, y) => x + y, 0) - r.extra.reduce((x, l) => x + (l.kind === "income" ? l.amount : -l.amount), 0);
      expect(Math.round((held + sum) * 100)).toBe(Math.round((held + r.off!) * 100));
    }
  });
});
