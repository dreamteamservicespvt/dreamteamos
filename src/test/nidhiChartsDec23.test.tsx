process.env.TZ = "Asia/Kolkata";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Charts from "@/components/money/nidhi/charts";
import { NIDHI_TOOLS, talkPrompt, writePrompt, type NidhiBrief } from "@/utils/nidhi";
import { lookupOfWords } from "@/utils/nidhiAtHand";
import { lookUp, slicesOf, stepsOf, type FiguresCard, type LookBook } from "@/utils/nidhiLookup";
import { buildLedger, type MoneyAccount } from "@/utils/moneyAccounts";
import type { MoneyEntry } from "@/utils/moneyBook";
import { calls, says, settle, world } from "./nidhiWorld";

vi.mock("@/services/firebase", () => ({ auth: { currentUser: null }, db: {} }));

/** The charts in the talk with Nidhi (2026-12-23): their figures are the book's to the paisa, and a finger on them says the exact one. */

const today = "2026-12-23";
const account = (id: string, name: string, kind: MoneyAccount["kind"], openingBalance: number, order: number): MoneyAccount => ({ id, name, kind, openingBalance, openingDate: "2026-10-01", salesLand: id === "bank", archived: false, order });
const accounts = [account("bank", "DTS", "bank", 100_000, 1), account("cash", "Cash", "cash", 3_000, 2)];
let n = 0;
const entry = (date: string, amount: number, category: string, description: string, more: Partial<MoneyEntry> = {}): MoneyEntry => ({ id: `e${++n}`, kind: "expense", date, amount, category, description, accountId: "bank", createdAtSec: n, ...more });
const entries = [
  entry("2026-12-23", 500.5, "Travel", "Petrol", { party: "Ramesh" }), entry("2026-12-22", 350, "Food & refreshments", "Tea and snacks", { accountId: "cash" }),
  entry("2026-12-19", 380.25, "Food & refreshments", "tea and snacks", { accountId: "cash" }), entry("2026-12-19", 900, "Food & refreshments", "Lunch"),
  entry("2026-12-12", 41_000, "Ads spend", "Meta ads"), entry("2026-12-12", 700, "Rent", "Studio"), entry("2026-12-13", 650, "Electricity", "Current bill"),
  entry("2026-12-14", 90.1, "Equipment", "Cable"), entry("2026-12-15", 80.2, "Marketing", "Flex"), entry("2026-11-12", 20_000, "Ads spend", "Meta ads"),
  entry("2026-12-15", 60_000, "Other income", "Website balance", { kind: "income", party: "Lakshmi Stores" }),
];
const ledger = buildLedger({ entries, transfers: [], leads: [], payroll: [], accounts });
const look: LookBook = { today, accounts, ledger, nameOf: (id) => accounts.find((a) => a.id === id)?.name ?? "" };
const cardOf = (raw: object) => lookUp(raw, look).card as FiguresCard;
const book = { today, nameOf: look.nameOf, skins: new Map() };
const show = (raw: object) => render(<Charts card={cardOf(raw)} book={book} />);
const tid = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const paise = (list: number[]) => list.reduce((sum, x) => sum + Math.round(x * 100), 0);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("what is drawn is the book's", () => {
  it("the slices come to the whole, and what is small is Other", () => {
    const card = cardOf({ about: "spent", period: "this_month" }), slices = card.charts!.slices;
    expect(slices.map((s) => s.name)).toEqual(["Ads spend", "Food & refreshments", "Rent", "Electricity", "Travel", "Other"]);
    expect(slices[5]).toMatchObject({ total: 170.3, rest: 2 });
    expect(paise(slices.map((s) => s.total))).toBe(Math.round(card.value * 100));
    expect(slices.reduce((sum, s) => sum + s.pct, 0)).toBeCloseTo(100, 6);
  });
  it("six are six, and nothing is no slice", () => {
    expect(slicesOf(Array.from({ length: 6 }, (_, i) => ({ name: `c${i}`, total: i + 1 })))).toHaveLength(6);
    expect(slicesOf([])).toEqual([]);
  });
  it("every day is there, a day with nothing as a zero, up to today and not into the days to come", () => {
    const card = cardOf({ about: "overview", period: "this_month" }), steps = card.charts!.steps;
    expect(steps).toHaveLength(14); expect(steps[0]).toEqual({ from: "2026-12-10", to: "2026-12-10", spent: 0, received: 0 }); expect(steps[13].from).toBe(today);
    expect(steps[2]).toMatchObject({ from: "2026-12-12", spent: 41_700 }); expect(steps[5]).toMatchObject({ spent: 80.2, received: 60_000 });
    expect(paise(steps.map((s) => s.spent))).toBe(Math.round(card.spent! * 100)); expect(paise(steps.map((s) => s.received))).toBe(Math.round(card.received! * 100));
  });
  it("a long time is in the months of the book, 10th to 9th", () => {
    const steps = stepsOf(ledger, "2026-10-01", today);
    expect(steps.map((s) => [s.from, s.to])).toEqual([["2026-10-01", "2026-10-09"], ["2026-10-10", "2026-11-09"], ["2026-11-10", "2026-12-09"], ["2026-12-10", today]]);
    expect(steps[2].spent).toBe(20_000);
    expect(cardOf({ about: "spent", period: "all_time" }).charts!.steps[0].from).toBe("2026-11-12");
  });
  it("one category is what it was paid for, however it was written", () => {
    expect(cardOf({ about: "spent", category: "Food & refreshments", period: "this_month" }).charts).toMatchObject({ of: "Food & refreshments", slices: [{ name: "Lunch", total: 900 }, { name: /tea and snacks/i.exec("Tea and snacks")![0], total: 730.25 }] });
  });
  it("the balance line ends with what is held now", () => { const card = cardOf({ about: "balance" }); expect(card.charts!.held!.at(-1)).toEqual({ date: today, balance: card.value }); });
  it("she is told nothing more than before, also when she asks for a chart", () => {
    for (const raw of [{ about: "spent" }, { about: "spent", category: "Travel" }, { about: "overview", period: "all_time" }, { about: "balance" }]) {
      const { tell } = lookUp({ ...raw, chart: "pie" }, look);
      expect(tell).toEqual(lookUp(raw, look).tell); expect(JSON.stringify(tell)).not.toMatch(/Ramesh|Lakshmi|Petrol|slices|steps/);
    }
  });
});

describe("a chart is asked for", () => {
  it("by her: the tool takes it, and she is told how", () => {
    expect(JSON.stringify(NIDHI_TOOLS.find((t) => t.name === "look_up"))).toContain('"enum":["pie","bars","days"]');
    const brief: NidhiBrief = { today, name: "Srinu", accounts: [], usual: {}, expenseCategories: [], incomeCategories: [], habits: [], month: { from: today, to: today } };
    for (const words of [talkPrompt(brief), writePrompt(brief)]) expect(words).toContain("call look_up with chart");
  });
  it.each<[string, object | null]>([
    ["pie chart chupinchu", { about: "spent", period: "this_month", chart: "pie" }], ["graph chupinchu", { about: "spent", period: "this_month", chart: "pie" }], ["ee nela kharchu chart", { about: "spent", period: "this_month", chart: "pie" }],
    ["poyina nela roju vari graph chupinchandi", { about: "spent", period: "last_month", chart: "days" }], ["oka bar chart kavali", { about: "spent", period: "this_month", chart: "bars" }], ["balance pie chart", { about: "balance", chart: "pie" }],
    ["Ramesh pie chart chupinchu", null], ["chart ki 500 icha", null],
  ])("without internet: %s", (words, what) => { if (what) expect(lookupOfWords(words)).toEqual(what); else expect(lookupOfWords(words)).toBeNull(); });
});

describe("on the card", () => {
  it("a slice tapped says its exact figure in the middle; tapped again, it is the whole", () => {
    show({ about: "spent", period: "this_month" });
    const mid = () => tid("nidhi-pie-mid")!.textContent;
    expect(mid()).toBe("spent₹44,651.05");
    fireEvent.click(tid("nidhi-slice-0")!); expect(mid()).toBe("Ads spend₹41,00092%"); expect(tid("nidhi-part-0")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tid("nidhi-part-4")!); expect(mid()).toBe("Travel₹500.501%");
    fireEvent.click(tid("nidhi-part-4")!); expect(mid()).toBe("spent₹44,651.05");
    tid("nidhi-part-5")!.focus(); fireEvent.keyDown(tid("nidhi-part-5")!, { key: "ArrowDown" }); expect(mid()).toMatch(/^Ads spend/); expect(document.activeElement).toBe(tid("nidhi-part-0"));
  });
  it("the same answer as bars and by days, with one tap", () => {
    show({ about: "spent", period: "this_month" });
    expect(screen.getByRole("img", { name: /Pie chart, Ads spend 92%/ })).toBeInTheDocument();
    fireEvent.click(tid("nidhi-chart-bars")!); expect(tid("nidhi-bars")!.querySelectorAll("li")).toHaveLength(6); expect(tid("nidhi-pie-mid")).toBeNull();
    fireEvent.click(tid("nidhi-chart-days")!); expect(tid("nidhi-day")!.textContent).toBe("Ekkuva kharchu: Sat, 12 Dec₹41,700");
  });
  it("a finger along the days says each one, and lifted it leaves the day marked", () => {
    show({ about: "overview", period: "this_month" });
    const days = tid("nidhi-columns")!, said = () => tid("nidhi-day")!.textContent;
    vi.spyOn(days, "getBoundingClientRect").mockReturnValue({ left: 0, width: 140 } as DOMRect);
    const touch = (kind: "pointerDown" | "pointerMove" | "pointerUp", clientX: number) => { const e = new MouseEvent(kind.toLowerCase(), { bubbles: true, clientX }); Object.defineProperty(e, "pointerType", { value: "touch" }); fireEvent(days, e); };
    touch("pointerDown", 25); expect(said()).toBe("Sat, 12 DecIn ₹0Out ₹41,700");
    touch("pointerMove", 55); touch("pointerUp", 55); expect(said()).toBe("Tue, 15 DecIn ₹60,000Out ₹80.20");
    fireEvent.keyDown(days, { key: "End" }); expect(said()).toBe("TodayIn ₹0Out ₹500.50");
    touch("pointerDown", 135); touch("pointerUp", 135); expect(said()).toMatch(/^Ekkuva kharchu: Sat, 12 Dec/);
  });
  it("opens with the one asked for, and with what there is when that cannot be drawn", () => {
    show({ about: "spent", period: "this_month", chart: "bars" }); expect(tid("nidhi-bars")).toBeInTheDocument(); cleanup();
    show({ about: "balance" }); expect(tid("nidhi-bars")!.textContent).toContain("DTS"); fireEvent.click(tid("nidhi-chart-pie")!); expect(tid("nidhi-pie-mid")!.textContent).toMatch(/^total/); cleanup();
    show({ about: "spent", category: "Rent", period: "this_month", chart: "pie" }); expect(tid("nidhi-columns")).toBeInTheDocument(); expect(tid("nidhi-chart-pie")).toBeNull();
  });
  it("a card kept from before there were charts still has its bars", () => {
    const { charts: _none, ...old } = cardOf({ about: "spent", period: "this_month" });
    render(<Charts card={old} book={book} />); fireEvent.click(tid("nidhi-chart-bars")!); expect(tid("nidhi-bars")!.querySelectorAll("li")).toHaveLength(5);
  });
});

describe("in the talk", () => {
  it("the same answer wanted as a chart: the card that stands there turns to it, no second one", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T11:00:00+05:30"));
    try {
      const w = world(), ask = { about: "spent", period: "this_month" }; w.answers = [calls("look_up", ask), calls("look_up", { ...ask, chart: "pie" }), says("₹84,200 ayyindi")];
      w.nidhi.ask("ee nela pie chart chupinchu"); await settle();
      const cards = w.nidhi.get().items.flatMap((i) => (i.who === "card" && i.card.type === "figures" ? [i.card] : []));
      expect(cards).toHaveLength(1); expect(cards[0]).toMatchObject({ rows: [{ category: "Ads spend" }], charts: { asked: "pie" } });
    } finally { vi.useRealTimers(); }
  });
});
