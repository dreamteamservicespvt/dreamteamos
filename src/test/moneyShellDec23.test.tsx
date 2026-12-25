import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

/**
 * What the DTS Money app does around a deployment and before it is installed (2026-12-23): a part that does not load never costs what is being
 * typed, a new version keeps what a link asked for, and the install screen has an address of its own. The app itself is in `moneyAppDec22`.
 */
vi.mock("@/services/firebase", () => ({ default: {}, db: {}, auth: { currentUser: null } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/pages/shared/IncomeExpenses", () => ({ default: () => null }));
vi.mock("@/money/push", () => ({ startWorker: async () => null, stopRinging: async () => undefined, refreshPhone: async () => null, turnOnPush: async () => ({}), pushState: () => "none" }));

const usual = navigator.userAgent;
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
const place = { pathname: "/money", search: "", hash: "", href: "http://localhost/money", hostname: "localhost", origin: "http://localhost", reload: vi.fn(), replace: vi.fn() };

afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); sessionStorage.clear(); document.body.innerHTML = "";
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: usual });
  delete (navigator as { onLine?: boolean }).onLine;
});

describe("a part of the app that does not load", () => {
  const { gone, listeners } = vi.hoisted(() => ({ gone: (type: string, more: object = {}) => Object.assign(new Event(type, { cancelable: true }), more), listeners: [] as [string, EventListener][] }));
  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal("location", place);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation((type: string, run: EventListenerOrEventListenerObject) => { listeners.push([type, run as EventListener]); add(type, run); });
  });
  afterEach(() => { vi.restoreAllMocks(); for (const [type, run] of listeners.splice(0)) window.removeEventListener(type, run); });
  const watch = async (onAnyFailedFetch: boolean) => (await import("@/services/deploymentReload")).reloadWhenDeployed({ onAnyFailedFetch });
  /** True: whoever asked for the part hears that it failed. */
  const heard = (type = "vite:preloadError", more?: object) => window.dispatchEvent(gone(type, more));

  it("with a form open it stays, and whoever asked for it hears of it", async () => {
    await watch(false);
    document.body.innerHTML = '<div role="dialog">Add an expense</div>';
    expect(heard()).toBe(true);
    expect(heard("unhandledrejection", { reason: new Error("Failed to fetch dynamically imported module: /assets/x.js") })).toBe(true);
    expect(place.reload).not.toHaveBeenCalled();
  });
  it("without internet too: the same page again would not have it either", async () => {
    await watch(false);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    expect(heard()).toBe(true);
    expect(place.reload).not.toHaveBeenCalled();
  });
  it("with nothing open it takes the new version, once", async () => {
    await watch(false);
    expect(heard()).toBe(false);
    heard();
    expect(place.reload).toHaveBeenCalledTimes(1);
  });
  it("DTS-OS goes on as before", async () => {
    await watch(true);
    document.body.innerHTML = '<div role="dialog">Add a sale</div>';
    expect(heard()).toBe(false);
    expect(place.reload).toHaveBeenCalledTimes(1);
  });
});

describe("taking a new version", () => {
  it("DTS Money keeps what a notification asked for, and is not held up by anything", async () => {
    vi.stubGlobal("location", { ...place, search: "?entry=expense%23e1&v=5" });
    const { openNewVersion } = await import("@/services/appUpdate");
    openNewVersion();
    const to = new URL(place.replace.mock.calls[0][0], "http://localhost");
    expect(to.pathname).toBe("/money");
    expect(to.searchParams.get("entry")).toBe("expense#e1");
    expect(to.searchParams.getAll("v")).toEqual([expect.stringMatching(/^\d{13}$/)]);
  });
  it("once it is here the mark leaves the address, and only the mark", async () => {
    const { forgetUpdateMark } = await import("@/services/appUpdate");
    const kept = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    for (const search of ["?entry=expense%23e1&v=5", "?v=5", "?entry=x"]) { vi.stubGlobal("location", { ...place, search, hash: "" }); forgetUpdateMark(); }
    expect(kept.mock.calls.map((c) => c[2])).toEqual(["/money?entry=expense%23e1", "/money"]);
    kept.mockRestore();
  });
  it("DTS-OS starts at the page's own address, as before", async () => {
    vi.stubGlobal("location", { ...place, pathname: "/main-admin/money", search: "?entry=x" });
    const { applyUpdate } = await import("@/services/appUpdate");
    await applyUpdate();
    expect(place.replace.mock.calls[0][0]).toMatch(/^\/main-admin\/money\?v=\d{13}$/);
  });
});

describe("the install screen", () => {
  it("has its own address, so that a notification never finds it in place of the app", async () => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" });
    vi.resetModules();
    localStorage.setItem("dts.money.welcomed", "1"); // Nidhi's welcome is over: `moneyTourDec23`
    const { default: MoneyApp } = await import("@/money/MoneyApp");
    let address = "";
    const Where = () => { const at = useLocation(); address = at.pathname + at.search; return null; };
    render(<MemoryRouter initialEntries={["/money?entry=expense%23e1"]}><Where /><MoneyApp /></MemoryRouter>);
    expect(find("install-android")).not.toBeNull();
    await waitFor(() => expect(address).toBe("/money/install?entry=expense%23e1"));
    fireEvent.click(find("in-browser")!);
    await waitFor(() => expect(address).toBe("/money?entry=expense%23e1"));
    expect(find("sign-in")).not.toBeNull();
  });
});
