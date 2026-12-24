import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import AccountWallet from "@/components/money/AccountWallet";
import { accountSkins } from "@/components/money/accountStyle";
import type { AccountFigures, MoneyAccount } from "@/utils/moneyAccounts";

/** The accounts (2026-12-24, owner: 3D cards like Apple; no list, and nothing pushed sideways). */

const make = (id: string, over: object = {}) => ({ id, name: id, kind: "bank", openingBalance: 0, openingDate: "2026-12-01", salesLand: false, archived: false, order: 1, ...over }) as unknown as MoneyAccount;
const accounts = [make("DTS", { salesLand: true }), make("Cash", { kind: "cash", order: 2 }), make("Card", { order: 3 }), make("New", { kind: "personal", order: 4 })];
const figures = new Map(Object.entries({
  DTS: { balance: 123456789.5, inflow: 5000, outflow: 1200 }, Cash: { balance: 40000, inflow: 0, outflow: 300 }, Card: { balance: -700, inflow: 0, outflow: 700 }, New: { balance: 0, inflow: 0, outflow: 0 },
})) as unknown as Map<string, AccountFigures>;
const onSelect = vi.fn();
const show = (selected = "all", over: object = {}) => render(<AccountWallet accounts={accounts} skins={accountSkins(accounts)} figures={figures} total={123496089.5} selected={selected} onSelect={onSelect} loading={false} {...over} />);
const card = (name: string) => document.querySelector<HTMLElement>(`[data-test="account-${name}"]`)!;
const text = (name: string, part: string) => card(name).querySelector(part)?.textContent;
const names = ["all", "DTS", "Cash", "Card", "New"];
const place = (name: string) => parseInt(card(name).style.getPropertyValue("--y"));

afterEach(() => { cleanup(); onSelect.mockReset(); });

describe("the wallet of accounts", () => {
  it("shows every account at once with its exact balance; the card in front says where the money is", () => {
    show();
    expect(names.map((n) => text(n, ".mw-small"))).toEqual(["₹12,34,96,089.50", "₹12,34,56,789.50", "₹40,000", "\u2212₹700", "₹0"]);
    expect(card("all").hasAttribute("data-front")).toBe(true);
    expect(text("all", ".mw-note")).toBe("4 accounts");
    expect(text("all", ".mw-mix em")).toBe("over 99% of it is in DTS");
    expect(card("all").querySelectorAll(".mw-bar i")).toHaveLength(2); // who owes, or has nothing, holds no part
    expect([text("DTS", ".mw-note"), text("Cash", ".mw-share b"), text("Card", ".mw-share b")]).toEqual(["Sales come here", "under 1%", undefined]);
  });
  it("a tap takes a card out and the others close up in their order; the wallet keeps its height", () => {
    show();
    const height = document.querySelector<HTMLElement>(".mw")!.style.height, before = names.map(place);
    expect(before).toEqual([...before].sort((a, b) => a - b));
    fireEvent.click(card("Cash")); expect(onSelect).toHaveBeenLastCalledWith("Cash");
    cleanup(); show("Cash");
    expect(document.querySelector<HTMLElement>(".mw")!.style.height).toBe(height);
    expect(names.map((n) => card(n).getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false", "false"]);
    expect(["Cash", "all", "DTS", "Card", "New"].map(place)).toEqual(before);
    expect(text("Cash", ".mw-flows")).toContain("Came in₹0Went out₹300");
    expect([card("Cash"), card("DTS")].map((c) => c.querySelector(".mw-body")!.getAttribute("aria-hidden"))).toEqual(["false", "true"]);
  });
  it("the card in front tapped again, or the pocket, brings everything back", () => {
    show("Cash");
    fireEvent.click(card("Cash")); expect(onSelect).toHaveBeenLastCalledWith("all");
    onSelect.mockReset(); cleanup(); show("Cash");
    fireEvent.click(document.querySelector('[data-test="wallet-all"]')!); expect(onSelect).toHaveBeenLastCalledWith("all");
    cleanup(); show();
    expect(document.querySelector('[data-test="wallet-all"]')).toBeNull();
  });
  it("says no figure and no share while the records load", () => {
    show("all", { loading: true });
    expect(document.body.textContent).not.toMatch(/₹|%/);
    cleanup(); show("all", { loading: true, accounts: [] });
    expect(document.querySelectorAll(".mw-card")).toHaveLength(4); // "All accounts", and three that hold the place
  });
  // 2026-12-24, owner: "smooth ga ledhy". On the phone the page took half a second to move after a tap, and was drawn anew without end in a hand.
  it("moves its cards at the tap, without waiting for the page; what the page chooses itself still counts", () => {
    const at = (selected: string) => <AccountWallet accounts={accounts} skins={accountSkins(accounts)} figures={figures} total={1} selected={selected} onSelect={onSelect} loading={false} />;
    const front = () => document.querySelector("[data-front]")?.getAttribute("data-test");
    const { rerender } = render(at("all"));
    fireEvent.click(card("Cash"));
    expect(front()).toBe("account-Cash"); // the page has not answered yet: `selected` is still "all"
    rerender(at("Cash")); expect(front()).toBe("account-Cash");
    rerender(at("all")); expect(front()).toBe("account-all");
    rerender(at("DTS")); expect(front()).toBe("account-DTS");
  });
  // The same day, owner: "glitches". Seen picture by picture: the card jumped over the others at once, was empty on its way, and swung 30px over the heading.
  it("moves like real cards: no card changes its layer, none is empty on its way, nothing swings past its place", () => {
    const layers = (selected: string) => { cleanup(); show(selected); return names.map((n) => card(n).style.zIndex); };
    expect(layers("all")).toEqual(["1", "2", "3", "4", "5"]);
    for (const front of ["DTS", "Cash", "New"]) expect(layers(front)).toEqual(["1", "2", "3", "4", "5"]);
    const css = readFileSync("src/components/money/wallet.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/linear\(\d|--spring/);
    for (const [, y1, y2] of css.matchAll(/cubic-bezier\([^,]+,\s*([\d.]+),[^,]+,\s*([\d.]+)\)/g)) expect([+y1 <= 1, +y2 <= 1]).toEqual([true, true]);
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, name, what]) => [name.trim(), what] as const);
    expect(rules.filter(([name, what]) => /\.mw-body$/.test(name) && /opacity/.test(what))).toEqual([]);
    expect(rules.filter(([name, what]) => /data-front\][^:]*\.mw-face$/.test(name) && /shadow|origin/.test(what))).toEqual([]);
  });
  it("follows no sensor of the phone, and moves nothing that has to be drawn anew", () => {
    const heard = vi.spyOn(window, "addEventListener");
    show();
    expect(heard.mock.calls.map(([name]) => name)).not.toContain("deviceorientation");
    heard.mockRestore();
    const css = readFileSync("src/components/money/wallet.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const moved = [...css.matchAll(/transition:([^;}]+)/g)].flatMap((m) => m[1].split(/,(?![^(]*\))/)).map((s) => s.trim().split(" ")[0]);
    expect(moved.filter((name) => !["transform", "opacity", "none"].includes(name))).toEqual([]);
    expect(css).not.toMatch(/polygon|backdrop-filter/);
  });
});
