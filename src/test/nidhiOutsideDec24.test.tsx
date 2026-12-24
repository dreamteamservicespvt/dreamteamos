import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** "Hey <her name>" outside the app: what the page and the Android app (`android-money/`) say to each other. */
const agent = (text: string) => { vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(text); };
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/140 Mobile Safari/537.36";
const NUMBERS = readFileSync("android-money/test/taught.json", "utf8");
beforeEach(() => { vi.resetModules(); localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "/money"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the app for Android", () => {
  it("is known by the address it opens, also after the address has changed; nowhere else", async () => {
    agent(ANDROID);
    const { inAndroidApp } = await import("@/money/device");
    expect(inAndroidApp()).toBe(false);
    window.history.replaceState(null, "", "/money?in=android&ask=call&at=1"); expect(inAndroidApp()).toBe(true);
    window.history.replaceState(null, "", "/money"); expect(inAndroidApp()).toBe(true);
  });
  it("a computer that is given the same link is not it", async () => {
    agent("Mozilla/5.0 (Windows NT 10.0)"); window.history.replaceState(null, "", "/money?in=android");
    expect((await import("@/money/device")).inAndroidApp()).toBe(false);
  });
  it("the link to its screen says exactly this app, and its values cannot break out of it", async () => {
    const { heyScreen } = await import("@/money/device"), link = heyScreen("Nidhi;end", NUMBERS);
    expect(link).toMatch(/^intent:\/\/hey#Intent;scheme=dtsmoney;package=app\.vercel\.dtsmoney;S\.name=Nidhi%3Bend;S\.numbers=[^;]+;S\.word=[0-9a-f]{32};end$/);
    expect(decodeURIComponent(link.match(/S\.numbers=([^;]+)/)![1])).toBe(NUMBERS);
  });
  it("her name was called: believed only with the word the page itself gave the app", async () => {
    agent(ANDROID); window.history.replaceState(null, "", "/money?in=android");
    const { heyScreen, isCall } = await import("@/money/device"); expect(isCall(null)).toBe(false); expect(isCall("")).toBe(false);
    const word = heyScreen("Nidhi", NUMBERS).match(/S\.word=(\w+)/)![1]; expect(isCall(word)).toBe(true); expect(isCall(`${word}0`)).toBe(false);
    expect(heyScreen("Nidhi", NUMBERS)).toContain(word); sessionStorage.clear(); window.history.replaceState(null, "", "/money"); expect(isCall(word)).toBe(false);
  });
  it("the row stands in her menu only there, and only once her name was taught", async () => {
    vi.doMock("@/services/nidhi/sound", () => ({ canListen: () => true, wakeSound: () => null }));
    const show = async () => { const { default: HeyRows } = await import("@/components/money/nidhi/HeyRows"); render(<HeyRows open onSilence={() => {}} />); };
    agent(ANDROID); window.history.replaceState(null, "", "/money?in=android");
    await show(); expect(screen.queryByTestId("nidhi-hey-outside") ?? document.querySelector("[data-test=nidhi-hey-outside]")).toBeNull();
    const { setTaught } = await import("@/components/money/nidhi/herName"); act(() => setTaught(NUMBERS));
    const row = document.querySelector("[data-test=nidhi-hey-outside]") as HTMLAnchorElement;
    expect(row.getAttribute("href")).toContain("S.name=Nidhi;");
    fireEvent.click(document.querySelector("[data-test=nidhi-hey]")!); expect(document.querySelector("[data-test=nidhi-hey-outside]")).toBeNull();
    cleanup(); sessionStorage.clear(); window.history.replaceState(null, "", "/money"); act(() => setTaught(NUMBERS));
    await show(); expect(document.querySelector("[data-test=nidhi-hey-outside]")).toBeNull();
  });
  it("one package name everywhere, and the site vouches for it", () => {
    const [it_] = JSON.parse(readFileSync("public/.well-known/assetlinks.json", "utf8"));
    expect(it_.target.package_name).toBe("app.vercel.dtsmoney"); expect(it_.target.sha256_cert_fingerprints[0]).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(readFileSync("android-money/app/build.gradle", "utf8")).toContain('applicationId "app.vercel.dtsmoney"');
  });
});
