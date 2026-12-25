import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { Cover, coverText, setCovered, useCovered } from "@/components/money/cover";
import { RollingRupees, Rupees } from "@/components/money/parts";

/** The eye by the total: every amount of the page is dots, nothing of its size or its sign is told. */
describe("an amount in words is covered", () => {
  it.each([
    ["₹1,25,000", "₹••••"], ["₹5", "₹••••"], ["₹120.50", "₹••••"], ["−₹300", "₹••••"], ["-₹300", "₹••••"], ["+₹300", "₹••••"], ["₹2.5L", "₹••••"], ["₹40k", "₹••••"], ["₹1.2Cr", "₹••••"],
    ["Out ₹4,500, in ₹200.", "Out ₹••••, in ₹••••."], ["3 entries", "3 entries"], ["₹1,000 on 5 Dec 2026", "₹•••• on 5 Dec 2026"], ["₹500 left", "₹•••• left"],
  ])("%s", (from, to) => { expect(coverText(from)).toBe(to); });
});

describe("the switch", () => {
  beforeEach(() => { localStorage.clear(); act(() => setCovered(false)); });
  const Page = () => { const on = useCovered(); return <><Cover.Provider value={on}><p data-testid="page"><Rupees value={-125000.5} /><RollingRupees value={99} still /></p></Cover.Provider><p data-testid="sheet"><Rupees value={700} /></p></>; };

  it("covers the page, not what is opened over it, and is kept", () => {
    render(<Page />);
    expect(screen.getByTestId("page").textContent).toContain("1,25,000");
    act(() => setCovered(true));
    expect(screen.getByTestId("page").textContent).not.toMatch(/\d/);
    expect(screen.getByTestId("sheet").textContent).toContain("700");
    expect(localStorage.getItem("dts.money.covered")).toBe("1");
    act(() => setCovered(false));
    expect(screen.getByTestId("page").textContent).toContain("1,25,000");
    expect(localStorage.getItem("dts.money.covered")).toBeNull();
  });
  it("a new start of the app is as it was left", async () => {
    localStorage.setItem("dts.money.covered", "1");
    vi.resetModules();
    const fresh = await import("@/components/money/cover");
    const Now = () => <i>{String(fresh.useCovered())}</i>;
    expect(render(<Now />).container.textContent).toBe("true");
  });
});

/** A new figure on the page must not slip past the eye: what the page's own parts write goes through `cover` or `Rupees`. */
it("no part of the page writes an amount past the eye", () => {
  const dir = "src/components/money/";
  const parts = ["BalanceChart", "ActivityList", "AddAgain", "UsualBills", "MoneyInsights", "Breakdown", "MonthBars", "TodayCard", "AccountTiles"];
  expect(readdirSync(dir)).toEqual(expect.arrayContaining(parts.map((p) => `${p}.tsx`)));
  for (const p of parts) {
    const text = readFileSync(`${dir}${p}.tsx`, "utf8");
    const bare = text.split("\n").filter((l) => !/emsOf\(format/.test(l) && /format(Money|RupeeAxis)\(/.test(l.replace(/cover\((`[^`]*`|format\w+\([^()]*(\([^()]*\))?[^()]*\))\)/g, "")));
    expect(bare, p).toEqual([]);
  }
});
