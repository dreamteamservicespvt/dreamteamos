import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { settle, world } from "@/test/nidhiWorld";

/** "Hey Nidhi" while the app is closed (Android app 2.2, 2026-12-28): she answers there at once, comes back by herself, and an older app is told to be updated. */
const J = "android-money/app/src/main/java/app/vercel/dtsmoney/", read = (f: string) => readFileSync(f, "utf8");
beforeEach(() => { vi.resetModules(); sessionStorage.clear(); localStorage.clear(); });

describe("called while the app was closed", () => {
  it("the app has said yes already: she listens and says no second hello", async () => {
    vi.useFakeTimers(); const hello = vi.fn(async () => null);
    const a = world({ hello }); a.nidhi.talk("answered"); await settle();
    expect(a.nidhi.get().mic).toBe("on"); expect(hello).not.toHaveBeenCalled(); a.nidhi.stop(); vi.useRealTimers();
  });
  it("an app from before 2.2 is known, also after the address has changed; the new one and a browser are not it", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/140 Mobile Safari/537.36");
    const at = async (a: string) => { window.history.replaceState(null, "", a); vi.resetModules(); return (await import("@/money/device")).oldAndroidApp(); };
    expect(await at("/money")).toBe(false);
    expect(await at("/money?in=android")).toBe(true); expect(await at("/money")).toBe(true);
    expect(await at("/money?in=android&app=4")).toBe(true); expect(await at("/money?in=android&app=5")).toBe(false); expect(await at("/money")).toBe(false);
  });
  it("her chosen voice goes with the link", async () => {
    const { heyScreen } = await import("@/money/device");
    expect(heyScreen("Nidhi", "{}", "te-in-training-1")).toMatch(/;S\.voice=te-in-training-1;end$/);
  });
  it("the Android app: every voice of the page has its yes, and a start by the phone itself never listens as it is", () => {
    for (const id of ["te-in-concierge-7", "te-in-training-1"]) expect(read(`${J}Reply.java`)).toContain(id);
    expect(read(`${J}EarService.java`)).toMatch(/intent == null && Build\.VERSION\.SDK_INT >= 30\) \{ state = ""; Back\.bring\(this\); stopSelf\(\)/);
    expect(read("android-money/app/src/main/AndroidManifest.xml")).toContain("in=android&amp;app=5");
  });
});
