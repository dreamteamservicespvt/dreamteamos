import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

/** Onto the phone (2026-12-22): what the DTS Money address shows on an Android phone, on an iPhone and inside another app, before it is installed. */
const AGENTS = {
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  instagram: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0",
};
const usual = navigator.userAgent;
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);

async function open(agent: keyof typeof AGENTS) {
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: AGENTS[agent] });
  vi.resetModules();
  const { default: Install } = await import("@/money/Install");
  const device = await import("@/money/device");
  const onSkip = vi.fn();
  render(<Install onSkip={onSkip} />);
  return { onSkip, device };
}
beforeEach(() => { window.__moneyInstall = null; });
afterEach(() => { cleanup(); Object.defineProperty(navigator, "userAgent", { configurable: true, value: usual }); });

describe("before the app is on the phone", () => {
  it("Android: its own window, one tap away, as soon as the browser offers it", async () => {
    const { onSkip } = await open("android");
    expect(find("install-android")!.textContent).toContain("Add to Home screen"); // by hand, while there is no offer
    expect(find("install")).toBeNull();
    const prompt = vi.fn(async () => undefined);
    act(() => { window.__moneyInstall = { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) } as never; window.dispatchEvent(new Event("money-install")); });
    fireEvent.click(find("install")!);
    await waitFor(() => expect(find("install-done")!.textContent).toContain("DTS Money"));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(window.__moneyInstall).toBeNull();
    fireEvent.click(find("in-browser")!);
    expect(onSkip).toHaveBeenCalled();
  });
  it("Android: an offer that came before the page did is not lost, and a no brings back the steps", async () => {
    window.__moneyInstall = { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: "dismissed" }) } as never;
    await open("android");
    fireEvent.click(find("install")!);
    await waitFor(() => expect(find("install")).toBeNull());
    expect(find("install-android")!.textContent).toContain("Add to Home screen");
  });
  it("iPhone: shows the three steps only a person can do there", async () => {
    const { device } = await open("iphone");
    expect(find("install-apple")!.textContent).toMatch(/Share.*Add to Home Screen.*Open DTS Money/s);
    expect(device.isPhone && device.isApple).toBe(true);
    expect(device.platform).toBe("ios");
  });
  it("inside Instagram or Facebook nothing can be installed: it says where to go", async () => {
    await open("instagram");
    expect(find("install-elsewhere")!.textContent).toContain("dtsmoney.vercel.app");
    expect(find("in-browser")).toBeNull();
  });
  it("knows when it was opened from the home screen", async () => {
    const { device } = await open("iphone");
    expect(device.isInstalled()).toBe(false);
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    expect(device.isInstalled()).toBe(true);
    delete (navigator as { standalone?: boolean }).standalone;
  });
});
