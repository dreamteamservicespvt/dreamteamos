import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import WrittenDown from "@/components/money/WrittenDown";
import type { LedgerLine } from "@/utils/moneyAccounts";
import { keepsTheRow, writtenStreak } from "@/utils/moneyStreak";

/** 2026-12-25 is a Friday, the 20th a Sunday. */
const FRIDAY = "2026-12-25";
const hand = (...dates: string[]) => dates.map((date) => ({ date, entry: {} }) as unknown as LedgerLine);
const sale = (date: string) => ({ date }) as unknown as LedgerLine;

describe("written down, days in a row (2026-12-25)", () => {
  it("counts the days with an entry by hand, today with them", () => {
    expect(writtenStreak(hand("2026-12-23", "2026-12-24", FRIDAY, FRIDAY), FRIDAY).days).toBe(3);
  });
  it("leaves today open, and does not break the row for it", () => {
    const { days, week } = writtenStreak(hand("2026-12-23", "2026-12-24"), FRIDAY);
    expect(days).toBe(2);
    expect(week.map((d) => d.state)).toEqual(["none", "rest", "none", "none", "written", "written", "open"]);
  });
  it("the first entry of today that goes on with the row is a moment of its own; a second one, or one for another day, is not", () => {
    const before = hand("2026-12-23", "2026-12-24");
    expect(keepsTheRow(before, FRIDAY, FRIDAY)).toBe(true);
    expect(keepsTheRow([...before, ...hand(FRIDAY)], FRIDAY, FRIDAY)).toBe(false);
    expect(keepsTheRow(before, "2026-12-24", FRIDAY)).toBe(false);
    expect(keepsTheRow([], FRIDAY, FRIDAY)).toBe(false);
  });
  it("a Sunday without an entry neither breaks nor counts; one with an entry counts", () => {
    expect(writtenStreak(hand("2026-12-19", "2026-12-21"), "2026-12-21").days).toBe(2);
    expect(writtenStreak(hand("2026-12-19", "2026-12-20", "2026-12-21"), "2026-12-21").days).toBe(3);
  });
  it("a sale that came by itself is not written down by anybody", () => {
    expect(writtenStreak([sale("2026-12-24"), ...hand(FRIDAY)], FRIDAY).days).toBe(1);
  });
  it("goes over the end of a month", () => {
    expect(writtenStreak(hand("2026-11-30", "2026-12-01", "2026-12-02"), "2026-12-02").days).toBe(3);
  });
  it("an empty book has no row, and one day is not shown as one", () => {
    expect(writtenStreak([], FRIDAY).days).toBe(0);
    const { container } = render(<WrittenDown lines={hand(FRIDAY)} today={FRIDAY} />);
    expect(container.innerHTML).toBe("");
  });
  it("says it in words, also to a screen reader", () => {
    render(<WrittenDown lines={hand("2026-12-23", "2026-12-24")} today={FRIDAY} />);
    expect(screen.getByTestId ? document.querySelector("[data-test='written-down']")!.textContent : "").toContain("2 days in a row");
    expect(screen.getByLabelText("Friday: still open")).toBeTruthy();
    expect(screen.getByLabelText("Sunday: a Sunday off")).toBeTruthy();
  });
});
