import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { TakenPhoto } from "@/services/readPicture";
import type { Detail } from "@/utils/moneyDetails";

/**
 * "My details" (2026-12-25) from the tap to the database and back: a photo or a paste becomes a saved detail with its photo, everything lies sealed, a
 * full number needs somebody who has just shown who they are. The rules alone are in `moneyDetailsDec25`; the reader itself was measured with pictures.
 */
const who = vi.hoisted(() => ({ uid: "boss" }));
const taken = vi.hoisted(() => ({ next: null as unknown, queue: [] as unknown[] }));
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ default: {}, db: {}, auth: { get currentUser() { return { uid: who.uid, getIdToken: async () => "t" }; } } }));
vi.mock("@/services/readPicture", () => ({ takePhoto: async () => (taken.queue.length ? taken.queue.shift() : taken.next), warmReader: () => undefined, warmReaderQuietly: () => undefined }));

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
const photo = (over: Partial<TakenPhoto> = {}): TakenPhoto => ({ drafts: [{ kind: "bank", title: "Union Bank 5277", extras: [], fields: { name: "RAVI KUMAR", number: "195145475277", ifsc: "UBIN0204056" } }], leftOut: [], unsure: [], photo: new Uint8Array([255, 216, 5, 6, 7]), covered: false, missed: false, rows: "", failed: false, ...over });
const aFile = () => new File([new Uint8Array(4)], "p.jpg", { type: "image/jpeg" });
const pick = (n = 1) => fireEvent.change(tid("photo-album"), { target: { files: Array.from({ length: n }, aFile) } });
const stored = () => [...mem.__all("money_details"), ...mem.__all("money_detail_photos")];

beforeEach(async () => {
  localStorage.clear(); mem.__reset(); held = null; isSure = true; who.uid = "boss"; taken.next = photo(); taken.queue = [];
  closePhotos(); await forgetDetailKeys();
  server.mockReset().mockImplementation(async (_: string, init: RequestInit) => new Response(JSON.stringify({ ok: true, key: KEYS[(JSON.parse(String(init.body)) as { of: string }).of] }), { status: 200 }));
  vi.stubGlobal("fetch", server);
  clipboard.mockClear();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function savedFromPhoto() {
  const page = start(); await come("way-album"); pick(); await come("kept");
  await waitFor(() => expect(mem.__all("money_details")).toHaveLength(1));
  tap("kept-done"); await come("detail-add");
  return page;
}

describe("a photo is kept with what stands in it", () => {
  it("fills everything in and keeps it by itself; nothing readable reaches the database", async () => {
    start(); await come("way-album"); pick(); await come("kept");
    expect(find("detail-save")).toBeNull();
    expect(tid("kept-number").textContent?.replace(/\s/g, "")).toContain("195145475277"); expect(tid("kept-ifsc").textContent).toContain("UBIN0204056");
    tap("kept-done"); await come("detail-add");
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

  it("a number that could not be confirmed is asked for and not kept until somebody looked", async () => {
    taken.next = photo({ unsure: ["bank.number"] });
    start(); await come("way-album"); pick(); await come("detail-save");
    expect(value("field-number").replace(/\s/g, "")).toBe("195145475277");
    expect(document.body.textContent).toMatch(/check this/i); expect(stored()).toHaveLength(0);
    tap("detail-save"); await waitFor(() => expect(stored()).toHaveLength(2));
  });
  it("a name that could not be confirmed is kept and marked; a tap on it goes there", async () => {
    taken.next = photo({ unsure: ["bank.name"] });
    start(); await come("way-album"); pick(); await come("kept");
    expect(tid("kept-name").textContent).toMatch(/Check/); expect(tid("kept-number").textContent).not.toMatch(/Check/);
    await waitFor(() => { tap("kept-name"); tid("field-name"); });
    type("field-name", "RAVI KUMAR V"); tap("detail-save"); await come("kept");
    await waitFor(() => expect(tid("kept-name").textContent).toMatch(/RAVI KUMAR V/)); expect(tid("kept-name").textContent).not.toMatch(/Check/);
  });
  it("Undo takes it away again, with its photo", async () => {
    start(); await come("way-album"); pick(); await come("kept"); await waitFor(() => expect(stored()).toHaveLength(2));
    await waitFor(() => { tap("kept-undo"); expect(stored()).toHaveLength(0); });
    await come("way-album"); expect(find("kept")).toBeNull();
  });
  it("front and back in one go are one card with two photos", async () => {
    const card = (fields: Record<string, string>) => photo({ drafts: [{ kind: "card", title: "HDFC Bank 1111", extras: [], fields }] });
    taken.queue = [card({ number: "4111111111111111", bank: "HDFC Bank" }), card({ number: "4111111111111111", expiry: "08/29" })];
    start(); await come("way-album"); pick(2); await come("kept");
    await waitFor(() => expect(mem.__all("money_detail_photos")).toHaveLength(2)); expect(mem.__all("money_details")).toHaveLength(1);
    expect(tid("kept-expiry").textContent).toContain("08/29");
  });
  it("the same passbook a second time is not kept twice", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1));
    tap("detail-add"); await come("way-album"); pick(); await come("kept");
    expect(tid("kept-saved").textContent).toMatch(/Filled up/); expect(mem.__all("money_details")).toHaveLength(1);
  });
  it("an identity paper is only one's own", async () => {
    localStorage.setItem("dts.money.detailOwner", "company");
    taken.next = photo({ drafts: [{ kind: "aadhaar", title: "Aadhaar Ravi", extras: [], fields: { number: "234567890124", name: "RAVI KUMAR" } }] });
    start(); await come("way-album"); pick(); await come("kept");
    await waitFor(() => expect(stored().map((d) => (d as unknown as { owner: string }).owner)).toEqual(["boss", "boss"]));
  });

  it("a detail deleted takes its photo along", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1));
    openTile(/5277/); await come("detail-delete"); tap("detail-delete");
    const yes = await waitFor(() => { const b = [...document.querySelectorAll<HTMLElement>(".mn-alert button")].find((x) => /delete/i.test(x.textContent ?? "")); if (!b) throw new Error("no question"); return b; });
    fireEvent.click(yes);
    await waitFor(() => expect(stored()).toHaveLength(0));
  });
});

describe("closed after the security look of 25 December", () => {
  const card = (over: Partial<TakenPhoto> = {}) => photo({ drafts: [{ kind: "card", title: "HDFC Bank 1111", extras: [], fields: { number: "4111111111111111", bank: "HDFC Bank" } }], ...over });
  const back = (over: Partial<TakenPhoto> = {}) => photo({ drafts: [], ...over });
  const owners = () => new Set(stored().map((d) => (d as unknown as { owner: string }).owner));

  it("a card's back with a CVV that was not found is not kept before somebody looked", async () => {
    for (const other of [back(), back({ failed: true }), back({ missed: true })]) {
      taken.queue = [card(), other]; const page = start(); await come("way-album"); pick(2); await come("detail-save");
      expect(tid("detail-note").textContent).toMatch(/CVV/); expect(stored()).toHaveLength(0);
      page.unmount();
    }
    taken.queue = [card(), back({ covered: true })]; start(); await come("way-album"); pick(2); await come("kept");
    expect(mem.__all("money_details")).toHaveLength(1);
  });
  it("what was saved before does not come back with the next one", async () => {
    await savedFromPhoto(); tap("detail-add"); await come("way-type"); tap("way-type"); await come("detail-kind");
    fireEvent.change(tid("detail-kind"), { target: { value: "upi" } }); type("field-upi", "ravi@okaxis"); tap("detail-save");
    await come("detail-add"); expect(find("kept")).toBeNull();
    await waitFor(() => expect(tiles()).toHaveLength(2));
  });
  it("'Saved' covers itself after a while; to see it or change it again takes a proof", async () => {
    const now = vi.spyOn(Date, "now"); const real = Date.now();
    start(); await come("way-album"); pick(); await come("kept"); await waitFor(() => expect(mem.__all("money_details")).toHaveLength(1));
    expect(tid("kept-number").textContent?.replace(/\s/g, "")).toContain("195145475277"); expect(find("kept-eye")).toBeNull();
    // Away to the photo of the other side and back, half a minute later.
    now.mockReturnValue(real + 60_000); taken.next = new Promise(() => undefined);
    fireEvent.change(tid("kept-photo"), { target: { files: [aFile()] } }); await waitFor(() => expect(find("kept")).toBeNull());
    fireEvent.click(document.querySelector<HTMLElement>('[aria-label="Back"]')!); await come("kept");
    expect(tid("kept-number").textContent).not.toContain("1951"); expect(tid("kept-number").textContent).toContain("5277");
    isSure = false; tap("kept-number"); expect(find("field-number")).toBeNull(); expect(held).toBeTruthy();
    held = null; tap("kept-eye"); expect(tid("kept-number").textContent).not.toContain("1951");
    await act(async () => { held!(); }); expect(tid("kept-number").textContent?.replace(/\s/g, "")).toContain("195145475277");
    now.mockRestore();
  });
  it("what was there already stays covered when a photo fills it up or asks about it", async () => {
    await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1)); isSure = false;
    tap("detail-add"); await come("way-album"); pick(); await come("kept");
    expect(tid("kept-saved").textContent).toMatch(/Filled up/); expect(tid("kept-number").textContent).not.toContain("1951");
    tap("kept-more"); await come("way-album"); taken.next = photo({ failed: true }); pick(); await come("detail-uncover");
    expect(find("field-number")).toBeNull(); isSure = true; tap("detail-uncover"); await come("field-number");
  });
  it("what turns out to be a PAN is only one's own, unless Company was chosen for it; and it teaches the next one nothing", async () => {
    localStorage.setItem("dts.money.detailOwner", "company");
    const pan = async () => { await come("detail-kind"); fireEvent.change(tid("detail-kind"), { target: { value: "pan" } }); type("field-pan", "ABCPE1234F"); };
    const page = start(); await come("way-type"); tap("way-type"); await pan(); tap("detail-save");
    await waitFor(() => expect(owners()).toEqual(new Set(["boss"]))); expect(localStorage.getItem("dts.money.detailOwner")).toBe("company");
    page.unmount(); mem.__reset();
    start(); await come("way-type"); tap("way-type"); await come("owner-me"); tap("owner-me"); tap("owner-company"); await pan(); tap("detail-save");
    await waitFor(() => expect(owners()).toEqual(new Set(["company"])));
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
  const one = async () => { const page = await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1)); return page; };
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

describe("found by reading it through, the night of 25 December", () => {
  const kept1 = async () => { await savedFromPhoto(); await waitFor(() => expect(tiles()).toHaveLength(1)); };
  const photoIds = () => mem.__all("money_detail_photos").map((p) => p.id);
  it("Undo of a detail that was only filled up, after it was moved to the other owner, leaves its old photo", async () => {
    await kept1();
    tap("detail-add"); await come("way-album"); pick(); await come("kept");
    expect(tid("kept-saved").textContent).toMatch(/Filled up/);
    await waitFor(() => expect(photoIds()).toHaveLength(2));
    const names = photoIds(), to = (stored()[0] as unknown as { owner: string }).owner === "company" ? "kept-me" : "kept-company";
    tap(to); await waitFor(() => { expect(photoIds()).toHaveLength(2); expect(photoIds().some((id) => names.includes(id))).toBe(false); });
    await waitFor(() => { tap("kept-undo"); expect(photoIds()).toHaveLength(1); });
    expect(mem.__all("money_details")).toHaveLength(1);
    const p = mem.__all("money_detail_photos")[0] as unknown as { id: string; owner: string };
    expect((await openPhoto(p.id, p.owner, "boss")).size).toBe(5);
  });
  it("more than four photos of one thing: four are kept, and it is said", async () => {
    start(); await come("way-album"); pick(6); await come("kept");
    await waitFor(() => expect(photoIds()).toHaveLength(4));
    expect(tid("kept").textContent).toContain("keeps 4 photos");
  });
  it("deleted on another phone while its form was open: said, and the next Save keeps it as a new one", async () => {
    await kept1(); openTile(/5277/); await come("detail-edit"); tap("detail-edit"); await come("field-name"); type("field-name", "ANIL KUMAR");
    const id = mem.__all("money_details")[0].id;
    await act(async () => { await mem.deleteDoc(mem.doc(null, "money_details", id)); });
    tap("detail-save"); await waitFor(() => expect(document.body.textContent).toContain("deleted on another phone"));
    expect(mem.__all("money_details")).toHaveLength(0); expect(value("field-name")).toBe("ANIL KUMAR");
    tap("detail-save"); await waitFor(() => expect(mem.__all("money_details")).toHaveLength(1));
    expect(mem.__all("money_details")[0].id).not.toBe(id);
  });
  it("changed on another phone while its form was open: said before anything is written over", async () => {
    await kept1(); openTile(/5277/); await come("detail-edit"); tap("detail-edit"); await come("field-name"); type("field-name", "ANIL KUMAR");
    const { listenDetails, saveDetail } = await import("@/services/moneyDetails");
    await act(async () => {
      const had = await new Promise<Detail>((found) => { const stop = listenDetails("boss", (s) => { if (s.ready) { found(s.all[0]); setTimeout(() => stop()); } }); });
      const { kind, title, extras, fields } = had;
      await saveDetail({ kind, title, extras, fields: { ...fields, branch: "Kakinada" } }, had.owner, "boss", { keep: had.photos, add: [] }, had, () => undefined);
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); }); // opened on this phone too
    const then = JSON.stringify(mem.__all("money_details"));
    tap("detail-save"); await waitFor(() => expect(document.body.textContent).toContain("changed on another phone"));
    expect(JSON.stringify(mem.__all("money_details"))).toBe(then);
    tap("detail-save"); await waitFor(() => expect(JSON.stringify(mem.__all("money_details"))).not.toBe(then));
  });
});
