import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CalendarSheet from "@/components/money/CalendarSheet";
import TodayCard from "@/components/money/TodayCard";
import { useNewFromOthers } from "@/components/money/useNewFromOthers";
import type { LedgerLine } from "@/utils/moneyAccounts";
import { daySums, heatOf, monthGrid, monthStep, newFromOthers } from "@/utils/moneyDays";

const TODAY = "2026-12-25", NOW = new Date("2026-12-25T18:00:00+05:30").getTime(), SEC = NOW / 1000;
let n = 0;
const line = (over: Partial<LedgerLine>): LedgerLine => ({ key: `expense:${++n}`, kind: "expense", amount: 100, date: TODAY, accountId: "bank", category: "Food", description: "Tea", addedBy: "me", auto: false, entry: {}, createdAtSec: SEC - 60, ...over }) as unknown as LedgerLine;

describe("the book day by day (2026-12-25)", () => {
  it("adds up each day, and counts a transfer in no sum", () => {
    const d = daySums([line({ amount: 0.1 }), line({ amount: 0.2 }), line({ kind: "income", amount: 500 }), line({ kind: "transfer", amount: 9000 }), line({ date: "2026-12-24", amount: 7 })]);
    expect(d.get(TODAY)).toEqual({ out: 0.3, in: 500, count: 4 });
    expect(d.get("2026-12-24")).toEqual({ out: 7, in: 0, count: 1 });
  });
  it("the weeks begin on Sunday; February and the year's end are right", () => {
    const dec = monthGrid("2026-12"); // 1 December 2026 is a Tuesday
    expect(dec.slice(0, 3)).toEqual([null, null, "2026-12-01"]);
    expect(dec).toHaveLength(33);
    expect(monthGrid("2028-02").filter(Boolean)).toHaveLength(29);
    expect([monthStep("2026-12", 1), monthStep("2026-01", -1)]).toEqual(["2027-01", "2025-12"]);
  });
  it("one big rent does not make every other day pale", () => {
    expect([heatOf(0, 25000), heatOf(100, 25000), heatOf(3000, 25000), heatOf(25000, 25000), heatOf(5, 0)]).toEqual([0, 1, 2, 4, 0]);
  });
  it("what others wrote: newest person first, not mine, nothing automatic, nothing seen, nothing old", () => {
    const lines = [line({ key: "a", addedBy: "g", amount: 50, createdAtSec: SEC - 10 }), line({ key: "b", addedBy: "g", kind: "income", amount: 70, createdAtSec: SEC - 20 }), line({ key: "c", addedBy: "s", createdAtSec: SEC - 5 }),
      line({ addedBy: "me" }), line({ addedBy: "g", auto: true }), line({ addedBy: "g", createdAtSec: SEC - 500 }), line({ addedBy: "x", createdAtSec: SEC - 15 * 86400 }), line({ addedBy: "g", createdAtSec: NaN })];
    const found = newFromOthers(lines, "me", (who) => (who === "x" ? 0 : SEC - 100), NOW);
    expect(found.map((f) => f.uid)).toEqual(["s", "g"]);
    expect(found[1]).toMatchObject({ keys: ["a", "b"], out: 50, in: 70 });
  });
});

describe("new from the others, kept on the phone", () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
  it("the first time nothing is news; then what comes is, until it was seen, person by person", () => {
    const old = [line({ addedBy: "g", createdAtSec: SEC - 1000 })];
    const { result, rerender } = renderHook(({ l }) => useNewFromOthers(l, "me", true), { initialProps: { l: old } });
    expect(result.current.from).toEqual([]);
    const more = [line({ key: "g1", addedBy: "g", createdAtSec: SEC - 100 }), line({ key: "s1", addedBy: "s", createdAtSec: SEC - 200 }), ...old];
    rerender({ l: more });
    expect(result.current.from.map((f) => f.uid)).toEqual(["g", "s"]);
    act(() => result.current.seen("g"));
    expect(result.current.from.map((f) => f.uid)).toEqual(["s"]);
    // Opened again: still seen. Another login on the same phone has its own.
    expect(renderHook(() => useNewFromOthers(more, "me", true)).result.current.from.map((f) => f.uid)).toEqual(["s"]);
    expect(renderHook(() => useNewFromOthers(more, "s", true)).result.current.from).toEqual([]);
    act(() => result.current.seen());
    expect(result.current.from).toEqual([]);
    vi.useRealTimers();
  });
});

const card = (over: Partial<Parameters<typeof TodayCard>[0]> = {}) => {
  const did = { open: vi.fn(), all: vi.fn(), news: vi.fn(), seen: vi.fn(), calendar: vi.fn() };
  const view = render(<div className="mn"><TodayCard lines={[]} today={TODAY} loading={false} short={false} news={[]} freshKey={null} nameOfAccount={(id) => (id ? "Bank" : "No account")} nameOfUser={(u) => (u === "g" ? "Govardhan Rao" : "")} onOpen={did.open} onAll={did.all} onNews={did.news} onSeen={did.seen} onCalendar={did.calendar} {...over} /></div>);
  return { ...view, did };
};
const at = (test: string) => document.querySelector<HTMLElement>(`[data-test='${test}']`)!;
const all = (test: string) => [...document.querySelectorAll<HTMLElement>(`[data-test='${test}']`)];

describe("the Today card", () => {
  const lines = [1, 2, 3, 4].map((i) => line({ amount: i * 100, description: `Tea ${i}` })).concat(line({ date: "2026-12-24" }), line({ date: "2026-12-23" }));
  it("says what went out today, shows the last three, and leads to the rest", () => {
    const { did } = card({ lines });
    expect(at("today-sum").textContent).toContain("1,000");
    expect(at("today").textContent).toContain("3 days in a row");
    expect(all("today-line")).toHaveLength(3);
    fireEvent.click(all("today-line")[1]); expect(did.open).toHaveBeenCalledWith(lines[1]);
    fireEvent.click(at("today-all")); expect(did.all).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Thursday: written down")); expect(did.calendar).toHaveBeenCalledWith("2026-12-24");
  });
  it("a day without an entry is not scolded, and a row of days is told as still open", () => {
    card({ lines: lines.slice(4) });
    expect(at("today").textContent).toContain("Today is still open");
    expect(screen.getByLabelText("Friday: still open")).toBeTruthy();
    expect(screen.getByLabelText("Sunday: a Sunday off")).toBeTruthy();
    expect(at("today-sum")).toBeNull();
  });
  it("an empty book has no row of days", () => { card(); expect(at("today").textContent).toContain("Nothing yet"); expect(at("today").textContent).not.toContain("in a row"); });
  it("names who added something, and lets it be put away", () => {
    const news = [{ uid: "g", keys: ["a", "b"], out: 4500, in: 0, last: 1 }];
    const { did } = card({ news });
    expect(at("today-news").textContent).toMatch(/Govardhan Rao added 2 entries.*Out .4,500/);
    fireEvent.click(within(at("today-news")).getByRole("button")); expect(did.news).toHaveBeenCalledWith(news[0]);
    fireEvent.click(at("today-seen")); expect(did.seen).toHaveBeenCalled();
  });
  it("beside the open list the entries are not said twice", () => { card({ lines, short: true }); expect(all("today-line")).toHaveLength(0); expect(at("today-sum")).toBeTruthy(); });
  it("shows no figure while the book is still coming", () => { card({ lines, loading: true }); expect(at("today-sum")).toBeNull(); expect(all("today-line")).toHaveLength(0); });
});

describe("the calendar", () => {
  const lines = [line({ amount: 1200 }), line({ kind: "income", amount: 900, date: "2026-12-10" }), line({ amount: 300, date: "2026-11-30" })];
  const open = (over: Partial<Parameters<typeof CalendarSheet>[0]> = {}) => {
    const did = { at: vi.fn(), open: vi.fn(), add: vi.fn() };
    render(<div className="mn"><CalendarSheet at={{ id: 1, month: "2026-12", day: TODAY }} onAt={did.at} lines={lines} today={TODAY} since="2026-11-05" nameOfAccount={() => "Bank"} canEdit onOpen={did.open} onAdd={did.add} onClose={() => {}} {...over} /></div>);
    return did;
  };
  it("adds up the month, shows the chosen day, and opens its entry", () => {
    const did = open();
    expect(at("cal-sums").textContent).toMatch(/Out .1,200 · In .900/);
    expect(all("cal-line")).toHaveLength(1);
    fireEvent.click(at("cal-line")); expect(did.open).toHaveBeenCalledWith(lines[0]);
    fireEvent.click(at("day-2026-12-10")); expect(did.at).toHaveBeenCalledWith({ id: 1, month: "2026-12", day: "2026-12-10" });
  });
  it("a day to come cannot be chosen, nor a month after this one", () => {
    open();
    expect((at("day-2026-12-26") as HTMLButtonElement).disabled).toBe(true);
    expect((at("cal-after") as HTMLButtonElement).disabled).toBe(true);
  });
  it("the month before opens on its last day with something in it, and not before the book began", () => {
    const did = open();
    fireEvent.click(at("cal-before")); expect(did.at).toHaveBeenCalledWith({ id: 1, month: "2026-11", day: "2026-11-30" });
  });
  it("a forgotten entry is added for that very day; a day before the count began takes none", () => {
    const did = open({ at: { id: 1, month: "2026-12", day: "2026-12-12" } });
    expect(all("cal-line")).toHaveLength(0);
    fireEvent.click(at("cal-add")); expect(did.add).toHaveBeenCalledWith("2026-12-12");
  });
  it("says so when the day is before the count", () => { open({ at: { id: 1, month: "2026-11", day: "2026-11-02" } }); expect(at("cal-add")).toBeNull(); expect((at("cal-before") as HTMLButtonElement).disabled).toBe(true); });
  it("somebody who may only look is offered nothing to add", () => { open({ canEdit: false }); expect(at("cal-add")).toBeNull(); });
});
