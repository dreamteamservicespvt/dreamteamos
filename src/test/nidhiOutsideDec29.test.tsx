import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** 2026-12-29: "app closed, Hey Nidhi does not come". Every missing step stood only in a menu; now Home says the next one until it works. */
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/140 Mobile Safari/537.36";
const NUMBERS = readFileSync("android-money/test/taught.json", "utf8"), J = "android-money/app/src/main/java/app/vercel/dtsmoney/";
const agent = (text: string) => { vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(text); };
beforeEach(() => { vi.resetModules(); vi.useFakeTimers({ now: new Date("2026-12-29T10:00:00") }); localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const open = async (address: string, taught = "") => {
  window.history.replaceState(null, "", address); vi.resetModules();
  const name = await import("@/components/money/nidhi/herName"), out = await import("@/components/money/nidhi/outside");
  if (taught) name.setTaught(taught);
  const teach = vi.fn();
  return { out, teach, offer: renderHook(() => out.useOutside(true, "Nidhi", teach)).result };
};

describe("the next step until she comes with the app closed", () => {
  it("a browser gets the app, an old app the new file, the new app teaching and then its switch; then nothing", async () => {
    agent(ANDROID);
    let v = await open("/money"); expect(v.offer.current!.go).toMatchObject({ label: "Download", href: "/dts-money/app/DTS-Money.apk" });
    v = await open("/money?in=android&app=4"); expect(v.offer.current!.words).toContain("Install it over the old app"); expect(v.offer.current!.go.href).toMatch(/\.apk$/);
    v = await open("/money?in=android&app=5"); v.offer.current!.go.onGo(); expect(v.teach).toHaveBeenCalled();
    v = await open("/money?in=android&app=5", NUMBERS); expect(v.offer.current!.go.href).toMatch(/^intent:\/\/hey#Intent;/);
    act(() => { v.offer.current!.go.onGo(); }); expect(v.offer.current).not.toBeNull(); // the link is still there to be followed
    act(() => { vi.advanceTimersByTime(600); }); expect(v.offer.current).toBeNull();
  });
  it("opened but never called: said once more after a day; a call ends it for good, a new voice begins again", async () => {
    agent(ANDROID); let v = await open("/money?in=android&app=5", NUMBERS); act(() => { v.offer.current!.go.onGo(); vi.advanceTimersByTime(600); });
    vi.advanceTimersByTime(25 * 3_600_000); v = await open("/money?in=android&app=5", NUMBERS); expect(v.offer.current!.go.label).toBe("Turn on");
    v.out.outsideWorks(); v = await open("/money?in=android&app=5", NUMBERS); expect(v.offer.current).toBeNull();
    expect(v.out.outsideStep(`${NUMBERS} `)).toBe("open");
  });
  it("put away it is quiet for three days, not for ever", async () => {
    agent(ANDROID); let v = await open("/money"); act(() => v.offer.current!.onClose()); expect(v.offer.current).toBeNull();
    vi.advanceTimersByTime(2 * 86_400_000); v = await open("/money"); expect(v.offer.current).toBeNull();
    vi.advanceTimersByTime(1.1 * 86_400_000); v = await open("/money"); expect(v.offer.current).not.toBeNull();
  });
  it("after Download it says how to install", async () => {
    agent(ANDROID); const v = await open("/money"); act(() => v.offer.current!.go.onGo()); expect(v.offer.current!.words).toContain("tap Install");
  });
  it("no iPhone and no computer hears of it", async () => {
    for (const a of ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", "Mozilla/5.0 (Windows NT 10.0)"]) { agent(a); expect((await open("/money")).offer.current).toBeNull(); }
  });
  it("the Android app: swiped away she is looked after within seconds, and a refused screen leaves the notification", () => {
    const ear = readFileSync(`${J}EarService.java`, "utf8");
    expect(ear).toMatch(/onTaskRemoved[^}]*Back\.look\(this, 4_000\)/); expect(ear).toContain("CalledActivity.seen != before) return;");
  });
});
