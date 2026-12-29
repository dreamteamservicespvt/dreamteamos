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
    agent(ANDROID); window.history.replaceState(null, "", "/money?in=android&app=5");
    await show(); expect(screen.queryByTestId("nidhi-hey-outside") ?? document.querySelector("[data-test=nidhi-hey-outside]")).toBeNull();
    const { setTaught } = await import("@/components/money/nidhi/herName"); act(() => setTaught(NUMBERS));
    const row = document.querySelector("[data-test=nidhi-hey-outside]") as HTMLAnchorElement;
    expect(row.getAttribute("href")).toContain("S.name=Nidhi;");
    fireEvent.click(document.querySelector("[data-test=nidhi-hey]")!); expect(document.querySelector("[data-test=nidhi-hey-outside]")).toBeNull();
    cleanup(); sessionStorage.clear(); window.history.replaceState(null, "", "/money"); act(() => setTaught(NUMBERS));
    await show(); expect(document.querySelector("[data-test=nidhi-hey-outside]")).toBeNull();
    // In the browser's own app on the same phone: the file to install stands there instead.
    const app = document.querySelector("[data-test=nidhi-hey-app]") as HTMLAnchorElement;
    expect(app.getAttribute("href")).toBe("/dts-money/app/DTS-Money.apk"); act(() => setTaught(""));
    // Also for who never taught her name: it is the way to one tap on the home screen (2026-12-25).
    expect(document.querySelector("[data-test=nidhi-hey-app]")).not.toBeNull(); expect(document.querySelector("[data-test=nidhi-home]")).toBeNull();
  });
  it("her place on the phone's home screen: offered in that app without teaching anything, and an old app is led to the new file", async () => {
    vi.doMock("@/services/nidhi/sound", () => ({ canListen: () => true, wakeSound: () => null }));
    agent(ANDROID); window.history.replaceState(null, "", "/money?in=android");
    const { default: HeyRows } = await import("@/components/money/nidhi/HeyRows"); render(<HeyRows open onSilence={() => {}} />);
    expect(document.querySelector("[data-test=nidhi-app-new]")!.getAttribute("href")).toBe("/dts-money/app/DTS-Money.apk"); // before 2.2
    const link = document.querySelector("[data-test=nidhi-home]")!.getAttribute("href")!;
    expect(link).toMatch(/^intent:\/\/home#Intent;scheme=dtsmoney;package=app\.vercel\.dtsmoney;S\.word=[0-9a-f]{32};S\.browser_fallback_url=[^;]+;end$/);
    expect(decodeURIComponent(link.match(/fallback_url=([^;]+)/)![1])).toBe("https://dtsmoney.vercel.app/dts-money/app/DTS-Money.apk");
    expect(document.querySelector("[data-test=nidhi-hey-app]")).toBeNull();
    expect(readFileSync("android-money/app/src/main/AndroidManifest.xml", "utf8")).toContain('android:scheme="dtsmoney" android:host="home"');
  });
  it("the file is offered to no iPhone, no computer and not inside another app", async () => {
    for (const [text, can] of [[ANDROID, true], ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", false], ["Mozilla/5.0 (Windows NT 10.0)", false], [`${ANDROID} Instagram 300`, false]] as const) {
      vi.resetModules(); agent(text); expect((await import("@/money/device")).canHaveApp()).toBe(can);
    }
  });
  it("the file that is offered is there: a whole app, signed, and the worker never keeps an old one", () => {
    const apk = readFileSync("public/dts-money/app/DTS-Money.apk"); expect(apk.subarray(0, 2).toString()).toBe("PK"); expect(apk.includes("APK Sig Block 42")).toBe(true);
    expect(readFileSync("public/money-sw.js", "utf8")).toContain('startsWith("/dts-money/app/")) return undefined;');
  });
  it("one package name everywhere, and the site vouches for it", () => {
    const [it_] = JSON.parse(readFileSync("public/.well-known/assetlinks.json", "utf8"));
    expect(it_.target.package_name).toBe("app.vercel.dtsmoney"); expect(it_.target.sha256_cert_fingerprints[0]).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(readFileSync("android-money/app/build.gradle", "utf8")).toContain('applicationId "app.vercel.dtsmoney"');
  });
});
