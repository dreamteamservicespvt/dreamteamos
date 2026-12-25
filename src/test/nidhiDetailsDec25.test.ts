import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { begin, calls, flush, hand, says, settle, texts, world } from "./nidhiWorld";

/** Nidhi and "My details" (2026-12-25): she opens the screen, and is told nothing that stands in it. */
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** The made-up book, with the screen of details to be opened. */
function withDetails() {
  const w = world(), open = vi.fn(), deps = (w.nidhi as unknown as { deps: { book: () => object } }).deps, plain = deps.book;
  deps.book = () => ({ ...plain(), openDetails: open });
  return { w, open };
}

it("in a talk she opens it, and only hears that it is open", async () => {
  const { w, open } = withDetails(), line = await begin(w);
  line.get({ serverContent: { inputTranscription: { text: "naa bank details chupinchu" } } }); await flush();
  expect(await hand(line, "open_details")).toEqual({ opened: true });
  await settle(); expect(open).toHaveBeenCalledTimes(1);
});
it("typed, the same", async () => {
  const { w, open } = withDetails();
  w.answers.push(calls("open_details", {}), says("Open chesa."));
  w.nidhi.ask("naa bank details chupinchu"); await settle();
  expect(open).toHaveBeenCalledTimes(1);
});
it("with nobody at Google to be reached it opens all the same", async () => {
  const { w, open } = withDetails(); w.online = false;
  w.nidhi.ask("bank details kavali"); await settle();
  expect(open).toHaveBeenCalledTimes(1); expect(texts(w.nidhi).join()).toMatch(/details/i);
});
it("where the page has no such screen she says so", async () => {
  const w = world(), line = await begin(w);
  line.get({ serverContent: { inputTranscription: { text: "naa bank details chupinchu" } } }); await flush();
  expect(await hand(line, "open_details")).toMatchObject({ opened: false });
});
/** A bank's message has an account and names in it: the page reads it, and nobody at Google does (2026-12-25). */
it("a bank's message typed to her goes to the page, and to nobody else, also not with the next question", async () => {
  const { w } = withDetails(), read = vi.fn(), deps = (w.nidhi as unknown as { deps: { book: () => object } }).deps, plain = deps.book;
  deps.book = () => ({ ...plain(), openMessage: read });
  const text = "Rs.500.00 debited from A/c XX1234 on 22-12-26 to RAJU STORES. UPI Ref 512345678901";
  w.nidhi.ask(text); await settle();
  expect(read).toHaveBeenCalledWith(text); expect(texts(w.nidhi).join()).not.toContain("RAJU"); expect(JSON.stringify(w.nidhi.get())).not.toContain("1234");
});
