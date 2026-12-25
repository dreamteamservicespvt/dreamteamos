import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { TakenPhoto } from "@/services/readPicture";

/**
 * "My details" (2026-12-25) from the tap to the database and back: a photo or a paste becomes a saved detail with its photo, everything lies sealed, a
 * full number needs somebody who has just shown who they are. The rules alone are in `moneyDetailsDec25`; the reader itself was measured with pictures.
 */
const who = vi.hoisted(() => ({ uid: "boss" }));
const taken = vi.hoisted(() => ({ next: null as unknown }));
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ default: {}, db: {}, auth: { get currentUser() { return { uid: who.uid, getIdToken: async () => "t" }; } } }));
vi.mock("@/services/readPicture", () => ({ takePhoto: async () => taken.next, warmReader: () => undefined }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => undefined;

const mem = await import("./memoryFirestore");
const { default: Details } = await import("@/money/details/Details");
const { forgetDetailKeys, closePhotos, openPhoto } = await import("@/services/moneyDetails");

const find = (n: string) => document.querySelector<HTMLElement>(`[data-test="${n}"]`);
const tid = (n: string) => { const el = find(n); if (!el) throw new Error(`no [data-test=${n}]`); return el; };
const come = (n: string) => waitFor(() => tid(n));
const tap = (n: string) => fireEvent.click(tid(n));
const type = (n: string, value: string) => fireEvent.change(tid(n), { target: { value } });
const value = (n: string) => (tid(n) as HTMLInputElement).value;
const tiles = () => [...document.querySelectorAll<HTMLElement>(".md-tile-open")];
const openTile = (words: RegExp) => fireEvent.click(tiles().find((t) => words.test(t.textContent ?? ""))!);

const KEYS: Record<string, string> = { company: Buffer.alloc(32, 7).toString("base64"), me: Buffer.alloc(32, 9).toString("base64") };
const server = vi.fn();
const clipboard = vi.fn(async (_: string) => undefined);
let held: (() => void) | null = null, isSure = true;
const sure = (run: () => void) => { if (isSure) run(); else held = run; };
const screen = (shut = false) => <Details uid={who.uid} locked={shut} shut={shut} sure={sure} onClose={() => undefined} />;
const start = () => render(screen());
const photo = (over: Partial<TakenPhoto> = {}): TakenPhoto => ({ drafts: [{ kind: "bank", title: "Union Bank 5277", extras: [], fields: { name: "RAVI KUMAR", number: "195145475277", ifsc: "UBIN0204056" } }], leftOut: [], unsure: [], photo: new Uint8Array([255, 216, 5, 6, 7]), covered: false, rows: "", failed: false, ...over });
const pick = () => fireEvent.change(tid("photo-album"), { target: { files: [new File([new Uint8Array(4)], "p.jpg", { type: "image/jpeg" })] } });
const stored = () => [...mem.__all("money_details"), ...mem.__all("money_detail_photos")];

beforeEach(async () => {
  localStorage.clear(); mem.__reset(); held = null; isSure = true; who.uid = "boss"; taken.next = photo();
  closePhotos(); await forgetDetailKeys();
  server.mockReset().mockImplementation(async (_: string, init: RequestInit) => new Response(JSON.stringify({ ok: true, key: KEYS[(JSON.parse(String(init.body)) as { of: string }).of] }), { status: 200 }));
  vi.stubGlobal("fetch", server);
  clipboard.mockClear();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function savedFromPhoto() {
  start(); await come("way-album"); pick(); await come("detail-save");
  tap("detail-save"); await come("detail-add");
}

describe("a photo is kept with what stands in it", () => {
  it("fills the form, saves both, and nothing readable reaches the database", async () => {
    start(); await come("way-album"); pick(); await come("detail-save");
    expect(value("field-number").replace(/\s/g, "")).toBe("195145475277");
    expect(value("field-ifsc")).toBe("UBIN0204056");
    tap("detail-save"); await come("detail-add");
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(mem.__all("money_details")).toHaveLength(1); expect(mem.__all("money_detail_photos")).toHaveLength(1);
    expect(JSON.stringify(stored())).not.toMatch(/195145475277|UBIN0204056|RAVI/);
  });

  it("the photo comes back out as it went in", async () => {
    await savedFromPhoto();
    const p = mem.__all("money_detail_photos")[0] as unknown as { id: string; owner: string };
    const blob = await openPhoto(p.id, p.owner, "boss");
    expect(blob.size).toBe(5);
  });

  it("a reader that did not work leaves the photo and an empty form", async () => {
    taken.next = photo({ drafts: [], failed: true });
    start(); await come("way-album"); pick(); await come("detail-save");
    expect(find("form-photo") ?? find("photo-rub")).toBeTruthy();
  });

  it("what could not be confirmed is pointed at", async () => {
    taken.next = photo({ unsure: ["bank.number"] });
    start(); await come("way-album"); pick(); await come("detail-save");
    expect(document.body.textContent).toMatch(/check this/i);
  });

  it("a detail deleted takes its photo along", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1));
    openTile(/5277/); await come("detail-delete"); tap("detail-delete");
    const yes = await waitFor(() => { const b = [...document.querySelectorAll<HTMLElement>(".mn-alert button")].find((x) => /delete/i.test(x.textContent ?? "")); if (!b) throw new Error("no question"); return b; });
    fireEvent.click(yes);
    await waitFor(() => expect(stored()).toHaveLength(0));
  });
});

describe("a paste", () => {
  it("fills the card, says the CVV was left out, and never stores it", async () => {
    start(); await come("way-paste"); tap("way-paste"); await come("paste-box");
    type("paste-box", "Card 4111 1111 1111 1111\nExp 08/29 CVV 123\nANIL KUMAR"); tap("paste-read"); await come("detail-save");
    expect(value("field-number").replace(/\s/g, "")).toBe("4111111111111111");
    expect(tid("detail-note").textContent).toMatch(/CVV/i);
    expect(document.body.textContent).not.toMatch(/\b123\b/);
  });
});

describe("a full number", () => {
  it("is masked, and shown or copied only to somebody who has just shown who they are", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1));
    isSure = false;
    openTile(/5277/); await come("detail-main");
    expect(tid("detail-main").textContent).not.toContain("195145475277".slice(0, 8));
    tap("copy-number"); expect(clipboard).not.toHaveBeenCalled(); expect(held).toBeTruthy();
    isSure = true; await act(async () => { held!(); });
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith("195145475277"));
  });
  it("the IFSC is no secret", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1));
    isSure = false; openTile(/5277/); await come("copy-ifsc"); tap("copy-ifsc");
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith("UBIN0204056"));
  });
});

describe("the app is locked while something is open", () => {
  const lockAndOpen = (page: ReturnType<typeof start>) => { page.rerender(screen(true)); page.rerender(screen()); };
  const one = async () => { const page = start(); await come("way-album"); pick(); await come("detail-save"); tap("detail-save"); await come("detail-add"); await waitFor(() => expect(tiles()).toHaveLength(1)); return page; };
  it("a photo is not there any more after the unlock", async () => {
    const page = await one(); openTile(/5277/); await come("photo-0"); tap("photo-0"); await come("photo-big");
    lockAndOpen(page);
    await come("detail-main"); expect(find("photo-big")).toBeNull();
  });
  it("a form is covered until who holds it proves it, and nothing typed is lost", async () => {
    const page = await one(); openTile(/5277/); await come("detail-edit"); tap("detail-edit"); await come("field-name"); type("field-name", "ANIL KUMAR");
    lockAndOpen(page);
    expect(find("field-number")).toBeNull(); expect(find("detail-save")).toBeNull();
    isSure = false; tap("detail-uncover"); expect(find("field-number")).toBeNull();
    isSure = true; await act(async () => { held!(); });
    expect(value("field-name")).toBe("ANIL KUMAR"); expect(value("field-number").replace(/\s/g, "")).toBe("195145475277");
  });
  it("the list and a detail need no uncovering", async () => {
    const page = await one(); lockAndOpen(page); expect(tiles()).toHaveLength(1);
    openTile(/5277/); await come("detail-edit"); tap("detail-edit"); await come("field-number"); expect(find("detail-uncover")).toBeNull();
  });
});

describe("company or mine", () => {
  it("moved to 'Only me' it lies under that person, with its photo, sealed with their key; the old ones are gone", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1));
    const before = stored().map((d) => (d as unknown as { owner: string }).owner), other = before[0] === "company" ? "owner-me" : "owner-company";
    openTile(/5277/); await come("detail-edit"); tap("detail-edit"); await come(other); tap(other); tap("detail-save");
    await waitFor(() => { const now = stored().map((d) => (d as unknown as { owner: string }).owner); expect(now).toHaveLength(2); expect(new Set(now)).toEqual(new Set([before[0] === "company" ? "boss" : "company"])); });
    const p = mem.__all("money_detail_photos")[0] as unknown as { id: string; owner: string };
    expect((await openPhoto(p.id, p.owner, "boss")).size).toBe(5);
  });
});

describe("no key", () => {
  it("says so and shows nothing wrong; trying again opens them", async () => {
    await savedFromPhoto(); cleanup(); closePhotos(); await forgetDetailKeys();
    server.mockImplementationOnce(async () => { throw new TypeError("offline"); });
    start(); await come("details-trouble");
    expect(tiles()).toHaveLength(0);
    fireEvent.click(tid("details-trouble").querySelector("button")!);
    await waitFor(() => expect(tiles()).toHaveLength(1));
  });
});
