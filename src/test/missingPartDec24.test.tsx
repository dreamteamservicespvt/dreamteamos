import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";

/**
 * Blank pages in a Team Lead login (owner, 2026-12-24): a part of the app that once came back as a web page was kept by the browser for a
 * year, so "App Update Available" stood on every page and Reload changed nothing.
 */
const place = { pathname: "/team-leader/orders", search: "", hash: "", href: "http://localhost/", hostname: "localhost", origin: "http://localhost", reload: vi.fn() };
const MISSING = "Failed to fetch dynamically imported module: http://localhost/assets/Orders-abc123.js";
const html = () => new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
const script = () => new Response("export{}", { headers: { "content-type": "application/javascript" } });

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  vi.stubGlobal("location", place);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); place.reload.mockReset(); document.head.innerHTML = "";
  delete (navigator as { onLine?: boolean }).onLine;
});
/** The page again after a reload: the module starts anew, the session storage stays. */
const fresh = async () => { vi.resetModules(); return import("@/services/deploymentReload"); };

describe("a part of the app that did not come", () => {
  it("every browser's words for it are known, Safari's for a kept web page too", async () => {
    const { isMissingPart } = await fresh();
    for (const words of [MISSING, "error loading dynamically imported module: x", "Importing a module script failed.", "'text/html' is not a valid JavaScript MIME type.", "Unable to preload CSS for /assets/x.css"]) expect(isMissingPart(new Error(words))).toBe(true);
    expect(isMissingPart(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isMissingPart(null)).toBe(false);
  });

  it("reload, then mend the kept copy and reload, then tell the person", async () => {
    const asked: [string, string | undefined][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { asked.push([url, init?.cache]); return html(); }));
    expect((await fresh()).fetchMissingPart(MISSING)).toBe(true);
    expect(place.reload).toHaveBeenCalledTimes(1);
    expect(asked).toEqual([]);

    expect((await fresh()).fetchMissingPart(MISSING)).toBe(true);
    await waitFor(() => expect(place.reload).toHaveBeenCalledTimes(2));
    expect(asked).toEqual([["/assets/Orders-abc123.js", "force-cache"], ["/assets/Orders-abc123.js", "reload"]]);

    expect((await fresh()).fetchMissingPart(MISSING)).toBe(false);
    expect(place.reload).toHaveBeenCalledTimes(2);
  });

  it("a good kept copy is not fetched again, and nothing outside /assets/ is touched", async () => {
    document.head.innerHTML = '<link rel="modulepreload" href="/assets/good.js"><link rel="modulepreload" href="/assets/bad.js"><link rel="icon" href="https://other.test/assets/x.png"><link rel="manifest" href="/m.json">';
    const mended: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { if (init?.cache === "reload") mended.push(url); return url.includes("good") ? script() : html(); }));
    await (await fresh()).mendKeptParts();
    expect(mended).toEqual(["/assets/bad.js"]);
  });

  it("without internet nothing is reloaded: the open page would be lost", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    expect((await fresh()).fetchMissingPart(MISSING)).toBe(false);
    expect(place.reload).not.toHaveBeenCalled();
  });
});

describe("the page that shows an error", () => {
  const Boom = ({ say }: { say: string }) => { throw new Error(say); };

  it("one page that failed does not blank the next one", async () => {
    const { ErrorBoundary } = await import("@/components/common/ErrorBoundary");
    const view = render(<ErrorBoundary resetKey="/a"><Boom say="broken here" /></ErrorBoundary>);
    expect(screen.getByText("Something Went Wrong")).toBeTruthy();
    expect(screen.getByText("broken here")).toBeTruthy();
    view.rerender(<ErrorBoundary resetKey="/b"><p>Orders</p></ErrorBoundary>);
    expect(screen.getByText("Orders")).toBeTruthy();
  });

  it("while it repairs itself there is no message; when it could not, the button mends and reloads", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => html()));
    sessionStorage.setItem("dts_deployment_reload_ts", String(Date.now()));
    sessionStorage.setItem("dts_deployment_mended_ts", String(Date.now()));
    const { ErrorBoundary } = await import("@/components/common/ErrorBoundary");
    render(<ErrorBoundary><Boom say={MISSING} /></ErrorBoundary>);
    expect(screen.getByText("This Page Did Not Load")).toBeTruthy();
    fireEvent.click(screen.getByText("Reload Page"));
    expect(document.querySelector('[data-test="page-recovering"]')).toBeTruthy();
    await waitFor(() => expect(place.reload).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith("/assets/Orders-abc123.js", { cache: "reload" });
  });

  it("a reload that never came does not leave a spinner for good", async () => {
    vi.useFakeTimers();
    const { ErrorBoundary } = await import("@/components/common/ErrorBoundary");
    render(<ErrorBoundary><Boom say={MISSING} /></ErrorBoundary>);
    expect(document.querySelector('[data-test="page-recovering"]')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(12_100); });
    expect(screen.getByText("This Page Did Not Load")).toBeTruthy();
  });
});

describe("the server's answer for a file that is not there", () => {
  it("missing files go to api/gone before any page rewrite, and its answer is never kept", async () => {
    const { rewrites } = JSON.parse(readFileSync("vercel.json", "utf8")) as { rewrites: { source: string; destination: string }[] };
    expect(rewrites.slice(0, 2)).toEqual([{ source: "/assets/(.*)", destination: "/api/gone" }, { source: "/dts-money/(.*)", destination: "/api/gone" }]);
    const { default: gone } = await import("../../api/gone");
    const said: Record<string, unknown> = {};
    const res = { setHeader: (k: string, v: string) => { said[k] = v; }, status: (n: number) => { said.status = n; return res; }, send: () => res };
    gone({} as never, res as never);
    expect(said).toMatchObject({ status: 404, "Cache-Control": "no-store" });
  });
});
