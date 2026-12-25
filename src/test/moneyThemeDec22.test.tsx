import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

/**
 * Light or dark for the money pages only (owner, 2026-12-22): the switch at their top must never touch DTS-OS's own theme, and until it is
 * used they go with DTS-OS; in the DTS Money app they are light, also on a dark phone (owner, 2026-12-25).
 */
const os = vi.hoisted(() => ({ theme: "light" as string | undefined, setTheme: vi.fn() }));
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: os.theme, theme: os.theme, setTheme: os.setTheme }) }));

const KEY = "dts.money.theme";
const look = () => document.documentElement.dataset.mn;
const usualMedia = window.matchMedia;
const phoneIs = (dark: boolean) => { window.matchMedia = ((q: string) => ({ ...usualMedia(q), matches: dark && q.includes("prefers-color-scheme: dark") })) as typeof window.matchMedia; };

async function open() {
  vi.resetModules();
  const { default: ThemeSwitch } = await import("@/components/money/ThemeSwitch");
  const { useMoneyTheme } = await import("@/components/money/theme");
  const Auto = () => { const { own, setTheme } = useMoneyTheme(); return <button data-test="auto" onClick={() => setTheme("auto")}>{own ?? "none"}</button>; };
  const page = render(<><ThemeSwitch /><Auto /></>);
  const at = (name: string) => page.container.querySelector<HTMLElement>(`[data-test="${name}"]`)!;
  return { ...page, at, tap: (name: string) => fireEvent.click(at(name)) };
}

beforeEach(() => { localStorage.clear(); os.theme = "light"; os.setTheme.mockReset(); document.documentElement.className = "light"; delete document.documentElement.dataset.mn; });
afterEach(() => { cleanup(); window.matchMedia = usualMedia; });

describe("the look of the money pages", () => {
  it("goes with DTS-OS until somebody chooses", async () => {
    os.theme = "dark";
    const { at } = await open();
    expect(look()).toBe("dark");
    expect(at("money-theme")).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it("is light where there is no DTS-OS around it, also on a dark phone, until Automatic is chosen; and that is remembered", async () => {
    os.theme = undefined; phoneIs(true);
    const first = await open();
    expect(look()).toBe("light");
    expect(localStorage.getItem(KEY)).toBeNull();
    first.tap("auto");
    expect(look()).toBe("dark");
    first.unmount();
    await open();
    expect(look()).toBe("dark");
  });
  it("is the same before anything is drawn: the lines in money.html", () => {
    const script = readFileSync("money.html", "utf8").match(/<script>([\s\S]*?)<\/script>/)![1];
    document.head.innerHTML = '<meta name="theme-color" content="">';
    for (const [kept, dark, shown] of [[null, true, "light"], ["auto", true, "dark"], ["auto", false, "light"], ["dark", false, "dark"], ["light", true, "light"], ["purple", true, "light"]] as const) {
      localStorage.clear(); if (kept) localStorage.setItem(KEY, kept);
      phoneIs(dark);
      new Function("matchMedia", "addEventListener", script)(window.matchMedia, () => undefined);
      expect([kept, dark, look()]).toEqual([kept, dark, shown]);
    }
  });
  it("changes these pages alone: DTS-OS's own theme is not touched", async () => {
    const { tap, at } = await open();
    expect(look()).toBe("light");
    tap("money-theme");
    expect(look()).toBe("dark");
    expect(at("money-theme")).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem(KEY)).toBe("dark");
    expect(os.setTheme).not.toHaveBeenCalled();
    expect(document.documentElement).toHaveClass("light");
    tap("money-theme");
    expect(look()).toBe("light");
  });
  it("is remembered on this device, also when DTS-OS is changed later", async () => {
    const first = await open();
    first.tap("money-theme");
    first.unmount();
    os.theme = "light";
    await open();
    expect(look()).toBe("dark");
  });
  it("can be given back to DTS-OS", async () => {
    localStorage.setItem(KEY, "dark");
    const { tap } = await open();
    expect(look()).toBe("dark");
    tap("auto");
    expect(look()).toBe("light");
    expect(localStorage.getItem(KEY)).toBe("auto");
  });
  it("follows a choice made in another tab", async () => {
    await open();
    localStorage.setItem(KEY, "dark");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: KEY })); });
    expect(look()).toBe("dark");
  });
  it("takes no notice of something odd in the storage", async () => {
    localStorage.setItem(KEY, "purple");
    await open();
    expect(look()).toBe("light");
  });
  it("stays on when the page is left: a message can still be on the screen", async () => {
    const { tap, unmount } = await open();
    tap("money-theme");
    unmount();
    expect(look()).toBe("dark");
  });
});

describe("the strip behind the phone's clock", () => {
  const strip = () => document.querySelector('meta[name="theme-color"]')!.getAttribute("content");
  const cover = async () => { vi.resetModules(); const { pageUnderClock, useOverClock } = await import("@/components/money/theme"); return { pageUnderClock, Cover: ({ colour }: { colour: string }) => { useOverClock(colour); return null; } }; };
  beforeEach(() => { document.head.innerHTML = '<meta name="theme-color" content="#0b0d12">'; });
  it("has the page's colour, that of what covers it, and the page's again, also when that has changed meanwhile", async () => {
    const { pageUnderClock, Cover } = await cover();
    pageUnderClock("#f2f2f7"); expect(strip()).toBe("#f2f2f7");
    const her = render(<Cover colour="#bfbaac" />); expect(strip()).toBe("#bfbaac");
    pageUnderClock("#09090b"); expect(strip()).toBe("#bfbaac");
    her.rerender(<Cover colour="#f4ede4" />); expect(strip()).toBe("#f4ede4");
    her.rerender(<Cover colour="" />); expect(strip()).toBe("#09090b");
  });
  it("inside DTS-OS its own colour comes back", async () => {
    const { Cover } = await cover();
    const her = render(<Cover colour="#bfbaac" />); expect(strip()).toBe("#bfbaac");
    her.unmount(); expect(strip()).toBe("#0b0d12");
  });
});
