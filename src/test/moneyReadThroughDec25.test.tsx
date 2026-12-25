import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Cover } from "@/components/money/cover";
import NidhiBar from "@/components/money/nidhi/NidhiBar";
import NumberPad, { usePad } from "@/components/money/NumberPad";
import { drawReport } from "@/components/money/tools/reportPaper";
import { readBankMessage } from "@/utils/bankMessage";
import { buildLedger, toTransfer, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import { nameKey, sortEntries, toMoneyEntry } from "@/utils/moneyBook";
import { standingsOf } from "@/utils/moneyLent";
import { namesLike } from "@/utils/moneyNames";
import { reportOf } from "@/utils/moneyReport";
import { suggestionsFor } from "@/utils/moneySuggest";
import type { Draft } from "@/utils/nidhiDrafts";

/** Faults found by reading the money book through with fresh eyes, the night of 25 December 2026. */
afterEach(cleanup);
const raw = (over: object = {}) => ({ date: "2026-12-20", category: "Food", description: "Lunch", amount: 100, accountId: "cash", ...over });
const sent = { createdAt: { seconds: 1_798_000_000 } }, unsent = { createdAt: null };

describe("a name in Telugu", () => {
  const RAVI = "\u0c30\u0c35\u0c3f", RAVU = "\u0c30\u0c3e\u0c35\u0c41";
  it("keeps its vowel signs: two people are two people", () => {
    expect(nameKey(RAVI)).not.toBe(nameKey(RAVU));
    expect(nameKey(` ${RAVI}. `)).toBe(nameKey(RAVI));
    const loan = (id: string, who: string) => toTransfer(id, { date: "2026-12-20", amount: 100, fromId: "cash", toId: `with:${who}`, ...sent });
    expect(standingsOf([loan("a", RAVI), loan("b", RAVU)]).map((s) => s.net)).toEqual([100, 100]);
  });
  it("is found, and offered, as it is typed", () => {
    const entries = [toMoneyEntry("expense", "a", raw({ party: RAVI, ...sent })), toMoneyEntry("expense", "b", raw({ party: RAVU, ...sent }))];
    const ledger = buildLedger({ entries, transfers: [], accounts: [], leads: [], payroll: [], settlements: [] });
    expect(namesLike(ledger, RAVI).map((n) => n.name)).toEqual([RAVI]);
    expect(suggestionsFor(entries, "expense", "party", RAVI.slice(0, 2), "2026-12-21").map((s) => s.party)).toEqual([RAVI]);
  });
});

describe("an entry the server has not answered yet", () => {
  it("is the newest of its day, and one without a time stays the oldest", () => {
    const all = [toMoneyEntry("expense", "old", raw()), toMoneyEntry("expense", "new", raw(unsent)), toMoneyEntry("expense", "sent", raw(sent))];
    expect(sortEntries(all).map((e) => e.id)).toEqual(["new", "sent", "old"]);
    const t = toTransfer("t", { date: "2026-12-20", amount: 5, fromId: "cash", toId: "with:Ravi", ...unsent });
    const ledger = buildLedger({ entries: all.filter((e) => e.id !== "new"), transfers: [t], accounts: [], leads: [], payroll: [], settlements: [] });
    expect(ledger[0].transfer?.id).toBe("t");
    // The "seen" clock of the others' entries counts with this: it must not hear of a time nobody gave.
    expect(ledger[0].createdAtSec).toBe(0);
  });
});

describe("a card in a shop is no cash", () => {
  const cash = (text: string) => { const m = readBankMessage(text, "2026-12-25"); if ("not" in m) throw new Error(m.not); return m.cash; };
  it.each([
    "Rs.499.00 spent using ATM/Debit Card XX1234 at AMAZON on 24-12-26",
    "Rs.850 debited from A/c XX1234 for purchase using ATM card at RELIANCE FRESH on 24-12-26",
    "Rs.850 debited from A/c XX1234 using ATM-cum-Debit card at MORE on 24-12-26",
    "Rs.300 withdrawn from your wallet and paid to SWIGGY on 24-12-26",
  ])("%s", (text) => expect(cash(text)).toBe(false));
  it.each([
    "Rs.5000 withdrawn from A/c XX1234 at ATM KAKINADA on 24-12-26. Avl Bal Rs 700.",
    "Rs.2000 withdrawn using ATM card XX1234 at SBI ATM on 24-12-26",
    "A/c XX1234 debited by Rs.2000 at ATM S1AB on 24-12-26",
    "Rs.9000 credited to A/c XX1234 by cash deposit at CDM on 24-12-26",
  ])("%s", (text) => expect(cash(text)).toBe(true));
});

describe("the number pad", () => {
  const Form = () => { const [v, set] = useState("1200"), pad = usePad(v, set, true); return <><output>{pad.words || v}</output><NumberPad pad={pad} /></>; };
  it("shows + at once, and takes it away again", () => {
    const usual = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
    try {
      render(<Form />);
      const shown = () => screen.getByRole("status").textContent;
      fireEvent.pointerDown(screen.getByRole("button", { name: "Plus" }));
      expect(shown()).toMatch(/1,200\s*\+/);
      fireEvent.pointerDown(screen.getByRole("button", { name: "Delete the last digit" }));
      expect(shown()).toBe("1200");
    } finally { window.matchMedia = usual; }
  });
});

it("the eye covers what waits on Nidhi's bar too", () => {
  const waiting = [{ kind: "expense", description: "Petrol", amount: 500 }] as unknown as Draft[];
  const bar = <NidhiBar docked waiting={waiting} away={false} opening={false} disabled={false} onOpen={vi.fn()} onTalk={vi.fn()} onPhoto={vi.fn()} />;
  const { rerender } = render(bar);
  expect(document.body.textContent).toContain("\u20b9500");
  rerender(<Cover.Provider value>{bar}</Cover.Provider>);
  expect(document.body.textContent).toContain("Petrol");
  expect(document.body.textContent).not.toContain("500");
});

describe("the report with a loan in it", () => {
  const A = (id: string) => ({ id, name: id, kind: "bank", openingBalance: 1000, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1 }) as unknown as MoneyAccount;
  const L = (over: Partial<LedgerLine>) => ({ key: `k${Math.random()}`, kind: "expense", date: "2026-12-15", amount: 100, category: "Food", description: "", accountId: "a", createdAtSec: 1, auto: false, ...over }) as LedgerLine;
  const report = (lines: LedgerLine[]) => reportOf({ of: "All accounts", period: "December", today: "2026-12-22", made: "", bounds: { from: "2026-12-10", to: "2026-12-31" }, accounts: [A("a"), A("b")], lines });
  const words = (r: ReturnType<typeof report>) => {
    const out: string[] = [];
    const c = new Proxy({}, { get: (_t, k) => (k === "fillText" ? (s: string) => out.push(s) : k === "measureText" ? () => ({ width: 1 }) : () => {}), set: () => true });
    drawReport({ getContext: () => c } as unknown as HTMLCanvasElement, r, "DTS");
    return out.join("\n");
  };
  it("the accounts and the boxes add up, and the page says why; nobody is named", () => {
    const r = report([L({}), L({ kind: "income", amount: 700 }), L({ kind: "transfer", amount: 2000, accountId: "a", toAccountId: "with:Ravi" }), L({ kind: "transfer", amount: 50.5, accountId: "with:Ravi", toAccountId: "b" }), L({ kind: "transfer", amount: 10, accountId: "a", toAccountId: "b" })]);
    expect(r.lent).toBe(-1949.5);
    const moved = r.accounts.reduce((n, a) => n + a.end - a.start, 0);
    expect(Math.round((r.net + r.lent - moved) * 100)).toBe(0);
    expect(words(r)).toMatch(/1,949\.50? of what left the accounts was lent/);
    expect(words(r)).not.toMatch(/Ravi/);
  });
  it("a full page still ends above its foot", () => {
    const low: number[] = [], share = (i: number) => ({ name: `C${i}`, total: 5, pct: 5 });
    const c = new Proxy({}, { get: (_t, k) => (k === "fillText" ? (_s: string, _x: number, y: number) => low.push(y) : k === "rect" ? (_x: number, y: number, _w: number, h: number) => low.push(y + h) : k === "measureText" ? () => ({ width: 1 }) : k === "roundRect" ? undefined : () => {}), set: () => true });
    const r = { ...report([]), lent: -5, archived: { came: 1, went: 1, moved: 1 }, moreAccounts: 3, accounts: Array.from({ length: 6 }, (_, i) => ({ name: `A${i}`, start: 1, inflow: 1, outflow: 1, end: 1 })), out: Array.from({ length: 8 }, (_, i) => share(i)), came: Array.from({ length: 5 }, (_, i) => share(i)) };
    drawReport({ getContext: () => c } as unknown as HTMLCanvasElement, r, "DTS");
    expect(Math.max(...low.filter((y) => y !== 1083))).toBeLessThan(1064);
  });
  it("an account archived since is not in the list, and the page says what went through it (2026-12-26)", () => {
    const lines = [L({}), L({ accountId: "old", amount: 900 }), L({ accountId: "old", kind: "income", amount: 40.5 }), L({ kind: "transfer", amount: 300, accountId: "a", toAccountId: "old" })];
    const r = reportOf({ of: "All accounts", period: "December", today: "2026-12-22", made: "", bounds: null, accounts: [A("a"), A("b")], gone: [A("old")], lines });
    expect(r.archived).toEqual({ came: 40.5, went: 900, moved: 300 });
    const moved = r.accounts.reduce((n, a) => n + a.end - a.start, 0);
    expect(Math.round((r.net - r.archived.came + r.archived.went - r.archived.moved - moved) * 100)).toBe(0);
    expect(words(r)).toMatch(/Archived accounts, not in this list: ₹40\.50? came in, ₹900 went out, ₹300 was moved to them\./);
    expect(words(report([L({})]))).not.toMatch(/archived/);
  });
  it("says nothing of loans when there are none, or none through these accounts", () => {
    const r = report([L({}), L({ kind: "transfer", amount: 10, accountId: "a", toAccountId: "b" }), L({ kind: "transfer", amount: 10, accountId: "outside", toAccountId: "with:Ravi" })]);
    expect(r.lent).toBe(0);
    expect(words(r)).not.toMatch(/lent|borrowed/);
  });
});
