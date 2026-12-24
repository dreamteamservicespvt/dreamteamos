import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import AccountTiles from "@/components/money/AccountTiles";
import { accountObject } from "@/components/money/accountObject";
import { accountSkins, SKINS } from "@/components/money/accountStyle";
import type { AccountFigures, AccountKind, MoneyAccount } from "@/utils/moneyAccounts";

/** The accounts (2026-12-24, evening, owner: "I don't like it, change it" about the wallet of cards): tiles, all seen at once, none over another. */

const make = (id: string, over: object = {}) => ({ id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over }) as unknown as MoneyAccount;
const accounts = [make("DTS", { salesLand: true }), make("Cash", { kind: "cash", order: 2 }), make("Card", { order: 3 }), make("New", { kind: "personal", order: 4 })];
const figures = new Map(Object.entries({
  DTS: { balance: 123456789.5, inflow: 5000, outflow: 1200 }, Cash: { balance: 40000, inflow: 0, outflow: 300 }, Card: { balance: -700, inflow: 0, outflow: 700 }, New: { balance: 0, inflow: 0, outflow: 0 },
})) as unknown as Map<string, AccountFigures>;
const onSelect = vi.fn();
const at = (selected = "all", over: object = {}) => <AccountTiles accounts={accounts} skins={accountSkins(accounts)} figures={figures} selected={selected} onSelect={onSelect} loading={false} {...over} />;
const show = (selected?: string, over?: object) => render(at(selected, over));
const tile = (name: string) => document.querySelector<HTMLElement>(`[data-test="account-${name}"]`)!;
const text = (name: string, part: string) => tile(name).querySelector(part)?.textContent;
const names = ["DTS", "Cash", "Card", "New"];
const wide = () => [...document.querySelectorAll(".ma-tile")].map((t) => t.classList.contains("is-wide"));
const css = readFileSync("src/components/money/accounts.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

afterEach(() => { cleanup(); onSelect.mockReset(); });

describe("the accounts as tiles", () => {
  it("shows every account at once with its exact balance and its part of the money", () => {
    show();
    expect(names.map((n) => text(n, ".ma-sum"))).toEqual(["₹12,34,56,789.50", "₹40,000", "\u2212₹700", "₹0"]);
    expect(names.map((n) => text(n, ".ma-note"))).toEqual(["over 99% of total", "under 1% of total", "Below zero", "Nothing in it"]);
    expect(names.map((n) => tile(n).getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "false"]);
  });
  it("leaves no hole beside an odd one: the first takes the whole width, and says that the sales come there", () => {
    show(); expect(wide()).toEqual([false, false, false, false]);
    cleanup(); show("all", { accounts: accounts.slice(0, 3) }); expect(wide()).toEqual([true, false, false]);
    expect(text("DTS", ".ma-note")).toBe("over 99% of total · Sales come here");
    cleanup(); show("all", { accounts: accounts.slice(0, 1) }); expect(wide()).toEqual([true]);
    expect(text("DTS", ".ma-note")).toBe("All the money · Sales come here");
  });
  it("a tap chooses one; the same tile again, or the line under them, brings everything back", () => {
    show();
    expect(document.querySelector('[data-test="account-all"]')).toBeNull();
    fireEvent.click(tile("Cash")); expect(onSelect).toHaveBeenLastCalledWith("Cash");
    cleanup(); show("Cash");
    expect(names.map((n) => tile(n).getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
    fireEvent.click(tile("Cash")); expect(onSelect).toHaveBeenLastCalledWith("all");
    onSelect.mockReset(); cleanup(); show("Cash");
    fireEvent.click(document.querySelector('[data-test="account-all"]')!); expect(onSelect).toHaveBeenLastCalledWith("all");
  });
  it("says no figure and no part while the records load, and holds the place", () => {
    show("all", { loading: true });
    expect(document.body.textContent).not.toMatch(/₹|%|zero|Nothing/);
    cleanup(); show("all", { loading: true, accounts: [] });
    expect(wide()).toEqual([true, false, false]);
  });
  // Owner, 2026-12-24: "smooth ga ledhy". The page needs half a second for a year of lines.
  it("marks the tile at the tap, without waiting for the page; what the page chooses itself still counts", () => {
    const on = () => document.querySelector('[aria-pressed="true"]')?.getAttribute("data-test");
    const { rerender } = render(at("all"));
    fireEvent.click(tile("Cash")); expect(on()).toBe("account-Cash"); // the page has not answered yet: `selected` is still "all"
    rerender(at("Cash")); expect(on()).toBe("account-Cash");
    rerender(at("all")); expect(on()).toBeUndefined();
    rerender(at("DTS")); expect(on()).toBe("account-DTS");
  });
  it("cannot stutter: no tile is laid over another or moved to another place, and only what the screen moves by itself changes", () => {
    const heard = vi.spyOn(window, "addEventListener");
    const styles = (selected: string) => { cleanup(); show(selected); return names.map((n) => tile(n).getAttribute("style")); };
    expect(styles("Cash")).toEqual(styles("all"));
    expect(heard.mock.calls.map(([name]) => name)).not.toContain("deviceorientation");
    heard.mockRestore();
    const moved = [...css.matchAll(/transition:([^;}]+)/g)].flatMap((m) => m[1].split(/,(?![^(]*\))/)).map((s) => s.trim().split(" ")[0]);
    expect(moved.filter((name) => !["transform", "opacity", "none"].includes(name))).toEqual([]);
    expect(css).not.toMatch(/z-index|backdrop-filter|will-change|translate3d|filter:/);
  });
  it("every skin has an object of its own; without the picture the plain sign stands there", () => {
    const all = (Object.keys(SKINS) as AccountKind[]).flatMap((kind) => SKINS[kind].map((skin) => accountObject(kind, skin)));
    expect(new Set(all).size).toBe(all.length);
    expect(accountObject("cash", undefined)).toBe(accountObject("cash", SKINS.cash[0]));
    show();
    fireEvent.error(tile("Cash").querySelector("img")!);
    expect([tile("Cash").querySelector(".ma-thing svg"), tile("DTS").querySelector("img")].every(Boolean)).toBe(true);
  });
});
