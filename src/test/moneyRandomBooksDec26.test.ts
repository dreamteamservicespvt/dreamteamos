import { addDays, format } from "date-fns";
import { describe, expect, it } from "vitest";
import type { Lead } from "@/types";
import {
  accountFigures, accountsChange, balanceAfter, balanceSeries, bookStart, buildLedger, entryLine, isCounted, toMoneyAccount,
  type AccountEdit, type LedgerLine, type MoneyAccount, type MoneyRecords, type Transfer,
} from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";
import { reportOf } from "@/utils/moneyReport";

/**
 * ── The same money told in several places is the same number ──
 * The balance, the line under it, the report's rows and what the form says before saving are worked out in four functions. Hand-made cases
 * test each of them; here 200 made-up books (the same ones every time) ask whether they agree with one another.
 */
let seed = 0;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const int = (n: number) => Math.floor(rnd() * n);
const pick = <T,>(of: T[]): T => of[int(of.length)];
const money = () => Math.round(rnd() * 50_00_000) / 100;
const day = (i: number) => format(addDays(new Date(2026, 9, 1), i), "yyyy-MM-dd");
const TODAY = day(86);

function book(n: number) {
  seed = n * 7919 + 17;
  const accounts = Array.from({ length: 1 + int(4) }, (_, i) => {
    const opened = 5 + int(60);
    return toMoneyAccount(`a${i}`, {
      name: `A${i}`, kind: pick(["bank", "cash", "personal"]), openingBalance: money() - 10_000, openingDate: day(opened),
      since: day(rnd() < 0.4 ? opened - int(5) : opened), salesLand: i === 0, archived: i > 1 && rnd() < 0.2, order: i,
    });
  });
  const id = () => pick(accounts).id;
  const entries = Array.from({ length: int(50) }, (_, i) => ({
    id: `e${i}`, kind: pick(["income", "expense"]), date: day(int(87)), category: pick(["Rent", "Tea", "Fuel"]), description: "x", amount: money(),
    accountId: rnd() < 0.95 ? id() : undefined, createdAtSec: i,
  })) as MoneyEntry[];
  const transfers = Array.from({ length: int(15) }, (_, i) => {
    const one = id(), two = id(), ends = [one, one === two || rnd() < 0.5 ? "with:Ravi" : two];
    if (rnd() < 0.5) ends.reverse();
    return { id: `t${i}`, date: day(int(87)), amount: money(), fromId: ends[0], toId: ends[1], createdAtSec: i };
  }) as Transfer[];
  const leads = Array.from({ length: int(8) }, (_, i) => {
    const at = { seconds: new Date(2026, 9, 1 + int(80), int(24)).getTime() / 1000 };
    return {
      id: `l${i}`, displayName: `C${i}`, saleDone: true,
      saleItems: [{ saleId: `l${i}_1`, category: "promotional", amount: 1000 + int(9000), submittedAt: at, verifiedAt: at, verificationStatus: rnd() < 0.3 ? "pending" : "verified", paidBy: rnd() < 0.4 ? "cash" : "bank" }],
    };
  }) as unknown as Lead[];
  for (const a of accounts) a.inside = entries.filter((e) => e.accountId === a.id && e.date === a.openingDate && rnd() < 0.5).map((e) => entryLine(e).key);
  const records: MoneyRecords = { entries, transfers, leads, payroll: [], settlements: [] };
  return { accounts, records, ledger: buildLedger({ ...records, accounts }) };
}
const BOOKS = Array.from({ length: 200 }, (_, n) => n);
const balances = (accounts: MoneyAccount[], ledger: LedgerLine[]) => new Map([...accountFigures(accounts, ledger)].map(([id, f]) => [id, f.balance]));

/** The accounts after a change was saved, as `services/moneyAccounts` stores it. */
function changed(records: MoneyRecords, accounts: MoneyAccount[], edit: AccountEdit): MoneyAccount[] {
  const { inputs, keep } = accountsChange(records, accounts, [edit]);
  return accounts.map((a) => ({
    ...a, ...(a.id === edit.id ? inputs[0] : edit.input.salesLand ? { salesLand: false } : {}), holds: [...(a.holds ?? []), ...(keep.get(a.id) ?? [])],
  }));
}

describe("two hundred made-up books", () => {
  it("have sales, entries and transfers in them", () => {
    const sources = new Set(BOOKS.flatMap((n) => book(n).ledger.map((l) => l.source)));
    expect([...sources].sort()).toEqual(["entry", "sale", "transfer"]);
  });

  it("the line under the total ends at the balance, and each of its days is the balance of that day", () => {
    for (const n of BOOKS) {
      const { accounts, ledger } = book(n), now = balances(accounts, ledger);
      for (const a of accounts) {
        const points = balanceSeries([a], ledger, null, TODAY);
        expect(points[points.length - 1].balance, `book ${n}`).toBeCloseTo(now.get(a.id)!, 2);
        const some = points[1 + int(points.length - 1)];
        expect(some.balance, `book ${n}, ${some.date}`).toBeCloseTo(accountFigures([a], ledger, { upTo: some.date }).get(a.id)!.balance, 2);
      }
    }
  });

  it("what an account held, and what came in and went out, is what it holds: in the account and in the report", () => {
    for (const n of BOOKS) {
      const { accounts, ledger } = book(n), a = pick(accounts);
      const from = bookStart(a), to = day(70 + int(17)), before = format(addDays(new Date(`${from}T00:00:00`), -1), "yyyy-MM-dd");
      const end = accountFigures([a], ledger, { upTo: to, window: { from, to } }).get(a.id)!;
      expect(accountFigures([a], ledger, { upTo: before }).get(a.id)!.balance + end.inflow - end.outflow, `book ${n}`).toBeCloseTo(end.balance, 2);
      const lines = ledger.filter((l) => isCounted(l, accounts));
      const report = reportOf({ of: "All", period: "", accounts: accounts.filter((x) => !x.archived), lines, bounds: { from: day(int(60)), to }, today: TODAY, made: "" });
      for (const row of report.accounts) expect(row.start + row.inflow - row.outflow, `book ${n}, ${row.name}`).toBeCloseTo(row.end, 2);
      expect(report.out.reduce((sum, s) => sum + s.total, 0), `book ${n}`).toBeCloseTo(report.expense, 2);
    }
  });

  it("what the form says an account will hold is what it holds after saving", () => {
    for (const n of BOOKS) {
      const { accounts, records, ledger } = book(n), was = pick(records.entries);
      if (!was) continue;
      const next: MoneyEntry = { ...was, amount: money(), date: day(int(87)), accountId: pick(accounts).id, kind: pick(["income", "expense"]) };
      const now = balances(accounts, ledger);
      const then = balances(accounts, buildLedger({ ...records, entries: records.entries.map((e) => (e === was ? next : e)), accounts }));
      for (const a of accounts) expect(balanceAfter(a, now.get(a.id)!, entryLine(next), entryLine(was)), `book ${n}, ${a.id}`).toBeCloseTo(then.get(a.id)!, 2);
    }
  });

  it("cash approved after the box was counted comes in once, and a balance typed after that holds it", () => {
    let came = 0;
    for (const n of BOOKS) {
      const { accounts, records } = book(n), one = pick(accounts.filter((a) => !a.archived)), typed = money();
      const type = (of: MoneyRecords, all: MoneyAccount[]) => {
        const a = all.find((x) => x.id === one.id)!;
        return changed(of, all, { id: a.id, existing: a, input: { ...a, openingBalance: typed, openingDate: TODAY, asOfNow: true } });
      };
      const held = (of: MoneyRecords, all: MoneyAccount[]) => balances(all, buildLedger({ ...of, accounts: all }).filter((l) => isCounted(l, all)));
      const later = { ...records, leads: records.leads.map((l) => ({ ...l, saleItems: l.saleItems!.map((s) => ({ ...s, verificationStatus: "verified" as const })) })) };
      const once = type(records, accounts), before = held(records, once), after = held(later, once);
      const cash = records.leads.flatMap((l) => l.saleItems!).filter((s) => s.verificationStatus === "pending" && s.paidBy === "cash").reduce((sum, s) => sum + s.amount, 0);
      const takes = one.id === (accounts.find((a) => a.kind === "cash" && !a.archived) ?? accounts[0]).id;
      if (takes) { expect(after.get(one.id)! - before.get(one.id)!, `book ${n}`).toBeCloseTo(cash, 2); if (cash) came++; }
      expect(held(later, type(later, once)).get(one.id), `book ${n}, typed again`).toBeCloseTo(typed, 2);
      const lines = (all: MoneyAccount[]) => buildLedger({ ...later, accounts: all }).filter((l) => isCounted(l, all)).length;
      expect(lines(type(later, once)), `book ${n}, the list`).toBe(lines(once));
    }
    expect(came).toBeGreaterThan(10);
  });

  it("another account for the sales, or a balance typed again, moves no other balance", () => {
    for (const n of BOOKS) {
      const { accounts, records, ledger } = book(n), now = balances(accounts, ledger);
      const other = accounts.find((a) => !a.archived && !a.salesLand);
      if (other) {
        const after = changed(records, accounts, { id: other.id, existing: other, input: { ...other, salesLand: true } });
        const then = balances(after, buildLedger({ ...records, accounts: after }));
        for (const a of accounts) expect(then.get(a.id), `book ${n}, sales to ${other.id}, ${a.id}`).toBeCloseTo(now.get(a.id)!, 2);
      }
      const one = pick(accounts.filter((a) => !a.archived)), typed = money();
      const after = changed(records, accounts, { id: one.id, existing: one, input: { ...one, openingBalance: typed, openingDate: TODAY, asOfNow: true } });
      const then = balances(after, buildLedger({ ...records, accounts: after }));
      for (const a of accounts) expect(then.get(a.id), `book ${n}, ${one.id} typed, ${a.id}`).toBeCloseTo(a.id === one.id ? typed : now.get(a.id)!, 2);
    }
  });
});
