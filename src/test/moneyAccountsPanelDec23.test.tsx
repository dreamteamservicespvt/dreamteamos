import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import AccountWallet from "@/components/money/AccountWallet";
import { accountSkins } from "@/components/money/accountStyle";
import type { AccountFigures, MoneyAccount } from "@/utils/moneyAccounts";

/** The accounts on a phone (2026-12-23, owner: no cards pushed sideways): one panel, every account in it, the bar over them. */

const make = (id: string, over: object = {}) => ({ id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over }) as unknown as MoneyAccount;
const accounts = [make("DTS", { salesLand: true }), make("Cash", { kind: "cash", order: 2 }), make("Card", { order: 3 }), make("New", { kind: "personal", order: 4 })];
const figures = new Map(Object.entries({
  DTS: { balance: 123456789.5, inflow: 5000, outflow: 1200 }, Cash: { balance: 40000, inflow: 0, outflow: 300 }, Card: { balance: -700, inflow: 0, outflow: 700 }, New: { balance: 0, inflow: 0, outflow: 0 },
})) as unknown as Map<string, AccountFigures>;
const onSelect = vi.fn();
const show = (selected = "all", over: object = {}) => render(<AccountWallet accounts={accounts} skins={accountSkins(accounts)} figures={figures} total={123496089.5} selected={selected} onSelect={onSelect} stacked={false} loading={false} {...over} />);
const row = (name: string) => document.querySelector<HTMLElement>(`[data-test="account-${name}"]`)!;
const small = (name: string) => row(name).querySelector("small")?.textContent;
const pieces = () => [...document.querySelectorAll<HTMLElement>(".mn-held-bar i")];

afterEach(() => { cleanup(); onSelect.mockReset(); });

describe("the accounts on a phone", () => {
  it("shows every account at once with its exact balance; who holds money has a share and a piece of the bar", () => {
    show();
    expect(["all", "DTS", "Cash", "Card", "New"].map((n) => row(n).querySelector(".mn-held-bal")!.textContent)).toEqual(["₹12,34,96,089.50", "₹12,34,56,789.50", "₹40,000", "\u2212₹700", "₹0"]);
    expect(["all", "DTS", "Cash", "Card", "New"].map(small)).toEqual(["4 accounts", "over 99% of it · Sales come here", "under 1% of it", undefined, undefined]);
    expect(pieces()).toHaveLength(2);
    expect(row("all").getAttribute("aria-pressed")).toBe("true");
  });
  it("a tap narrows the page to the account, a second one or All accounts brings everything back", () => {
    show();
    fireEvent.click(row("Cash")); expect(onSelect).toHaveBeenLastCalledWith("Cash");
    cleanup(); show("Cash");
    expect(["all", "DTS", "Cash"].map((n) => row(n).getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
    expect(pieces().map((p) => p.hasAttribute("data-on"))).toEqual([false, true]);
    const more = (n: string) => row(n).querySelector(".mn-held-more")!;
    expect([more("Cash").getAttribute("aria-hidden"), more("DTS").getAttribute("aria-hidden")]).toEqual(["false", "true"]);
    expect(more("Cash").textContent).toBe("Came in ₹0Went out ₹300");
    fireEvent.click(row("Cash")); expect(onSelect).toHaveBeenLastCalledWith("all");
    fireEvent.click(row("all")); expect(onSelect).toHaveBeenLastCalledWith("all");
  });
  it("says no figure and no share while the records load", () => {
    show("all", { loading: true });
    expect(document.body.textContent).not.toMatch(/₹|%/);
    expect(pieces()).toHaveLength(0);
    cleanup(); show("all", { loading: true, accounts: [] });
    expect(document.querySelectorAll(".mn-held-row")).toHaveLength(4); // "All accounts", and three that hold the place
  });
});
