import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Three ways round the lock of DTS Money that a review found on 2026-12-24, each closed: a PIN typed under the lock, "just opened" without opening, and a question to the phone left open. */
const h = vi.hoisted(() => ({ yesAt: 0, open: null as Promise<unknown> | null, phone: true, proofs: 0 }));
vi.mock("@/money/lock", async (load) => ({
  ...(await load<object>()), phoneSaidYes: () => h.yesAt, openQuestion: () => h.open, phoneCanCheck: async () => true, setPhoneLock: async () => true,
  openWithPhone: async () => { h.proofs += 1; return h.phone; }, openWithPassword: async (p: string) => (p === "right" ? null : "That is not the password."),
}));
const { useAppLock } = await import("@/money/useAppLock");
const { keepLock, keepLockAfter } = await import("@/money/lock");
const { default: PinPad } = await import("@/money/PinPad");
const { LockBlock } = await import("@/money/Settings");

let sight: "visible" | "hidden" = "visible";
const go = (to: typeof sight) => act(async () => { sight = to; document.dispatchEvent(new Event("visibilitychange")); });
const find = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); Object.assign(h, { yesAt: 0, open: null, phone: true, proofs: 0 }); sight = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => sight);
  vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

/** An app with a lock that asks at once, opened a minute ago. */
const opened = async () => {
  keepLock("boss", { way: "phone", key: "k" }); keepLockAfter(0);
  const { result } = renderHook(() => useAppLock("boss"));
  expect(result.current.locked).toBe(true);
  act(() => result.current.open());
  vi.advanceTimersByTime(60_000);
  return result;
};

describe("a question to the phone does not hold the lock open", () => {
  it("answered with yes while it lay over the app: it stays open", async () => {
    const app = await opened();
    await go("hidden"); vi.advanceTimersByTime(9000); h.yesAt = Date.now(); vi.advanceTimersByTime(200);
    await go("visible");
    expect(app.current.locked).toBe(false);
  });
  it("refused, or an old yes: it locks like after any absence", async () => {
    const app = await opened();
    h.yesAt = Date.now() - 1000;
    await go("hidden"); vi.advanceTimersByTime(9000);
    await go("visible");
    expect(app.current.locked).toBe(true);
  });
  it("a yes, and then the phone was put away for hours: it locks", async () => {
    const app = await opened();
    await go("hidden"); h.yesAt = Date.now(); vi.advanceTimersByTime(3 * 3_600_000);
    await go("visible");
    expect(app.current.locked).toBe(true);
  });
  it("still open on the way back: covered until it has answered, then locked unless it was a yes", async () => {
    for (const yes of [false, true]) {
      const app = await opened();
      let end!: () => void;
      h.open = new Promise<void>((r) => { end = r; });
      await go("hidden"); vi.advanceTimersByTime(9000); await go("visible");
      expect(document.documentElement.dataset.cover).toBe("");
      await act(async () => { h.open = null; if (yes) h.yesAt = Date.now(); end(); });
      expect(app.current.locked).toBe(!yes);
      expect(document.documentElement.dataset.cover).toBeUndefined();
      cleanup(); sessionStorage.clear(); h.yesAt = 0;
    }
  });
  it("still open, and the app is left and touched meanwhile: the lock stays due, also for a page that loads itself again", async () => {
    keepLockAfter(5);
    const app = await opened();
    keepLockAfter(5);
    let end!: () => void;
    h.open = new Promise<void>((r) => { end = r; });
    await go("hidden"); vi.advanceTimersByTime(6 * 60_000); await go("visible");
    fireEvent.pointerDown(document.body);
    await go("hidden");
    expect(sessionStorage.getItem("dts.money.seen")).toBeNull();
    await act(async () => { h.open = null; end(); });
    vi.advanceTimersByTime(4000);
    await go("visible");
    expect(app.current.locked).toBe(true);
  });
});

it("only opening the lock proves somebody: choosing or changing one does not", async () => {
  const { result } = renderHook(() => useAppLock("boss"));
  act(() => result.current.change({ way: "password" }));
  act(() => result.current.again());
  expect([result.current.locked, result.current.proved]).toEqual([false, false]);
  act(() => result.current.open());
  expect(result.current.proved).toBe(true);
});

it("a pad under the lock hears no key; the lock's own does", async () => {
  const under = vi.fn(() => true), over = vi.fn(() => true);
  const type = async () => { for (const key of "2718") await act(async () => { fireEvent.keyDown(document.body, { key }); }); };
  const page = render(<><PinPad onPin={under} /><div data-lock=""><PinPad onPin={over} /></div></>);
  await type();
  expect([under.mock.calls.length, over.mock.calls.length]).toEqual([0, 1]);
  page.rerender(<><PinPad onPin={under} /></>);
  await type();
  expect(under).toHaveBeenCalledWith("2718");
});

describe("the lock is made another one only by its owner", () => {
  const user = { uid: "boss", name: "Anil", email: "a@b.c" } as never;
  it("the phone is asked first; a no changes nothing", async () => {
    const onLock = vi.fn();
    render(<LockBlock user={user} lock={{ way: "phone", key: "k" }} onLock={onLock} onAgain={vi.fn()} onShut={vi.fn()} />);
    h.phone = false;
    await act(async () => { fireEvent.click(find("lock-way-password")!); });
    expect(onLock).not.toHaveBeenCalled();
    expect(find("way-said")!.textContent).toContain("did not recognise you");
    h.phone = true;
    await act(async () => { fireEvent.click(find("lock-way-password")!); });
    expect(onLock).toHaveBeenCalledWith({ way: "password" });
    expect(h.proofs).toBe(2);
  });
  it("with the password as the lock, the password", async () => {
    const onAgain = vi.fn();
    render(<LockBlock user={user} lock={{ way: "password" }} onLock={vi.fn()} onAgain={onAgain} onShut={vi.fn()} />);
    await waitFor(() => expect(find("lock-way-phone")).toBeTruthy());
    fireEvent.click(find("lock-way-phone")!);
    expect(onAgain).not.toHaveBeenCalled();
    fireEvent.change(find("way-password")!, { target: { value: "right" } });
    await act(async () => { fireEvent.click(find("way-go")!); });
    await waitFor(() => expect(onAgain).toHaveBeenCalledTimes(1));
  });
});
