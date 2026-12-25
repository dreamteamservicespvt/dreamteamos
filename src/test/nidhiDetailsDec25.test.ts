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
