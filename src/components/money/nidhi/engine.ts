import { askAnswer, askTalkKey } from "@/services/nidhi/api";
import { keepTalk, talkOf } from "@/services/nidhi/kept";
import { Nidhi, type NidhiBook } from "@/services/nidhi/nidhi";
import { Voice, micFor, wakeSound } from "@/services/nidhi/sound";
import { MET, MIC_KNOWN, helloOf, voiceNow } from "@/components/money/nidhi/clips";
import { isQuiet } from "@/components/money/nidhi/say";

/**
 * Nidhi with this device's microphone, loudspeaker and store around her. This file and what it needs is its own part of the app: it comes after the
 * page is drawn (`useNidhi`), so the balance is on the screen as fast as it was without her.
 */

export { default as Room } from "@/components/money/nidhi/NidhiRoom";
export { makePicture } from "@/services/nidhi/picture";

const read = (key: string): string => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: until the page is closed */ } };

/** Keys whose free talks were used up a short while ago. A talk begins with one of the others, so that she answers a second after the tap. */
const REFUSED = "dts.money.nidhi.refused", REFUSED_MS = 45 * 60_000;
const refusals = (): [string, number][] => {
  try { return (JSON.parse(read(REFUSED) || "[]") as [string, number][]).filter(([ref, at]) => typeof ref === "string" && Date.now() - at < REFUSED_MS).slice(-24); } catch { return []; }
};
const refused = {
  list: () => refusals().map(([ref]) => ref),
  add: (ref: string) => keep(REFUSED, JSON.stringify([...refusals().filter(([r]) => r !== ref), [ref, Date.now()]])),
  forget: () => keep(REFUSED, "[]"),
};

export const makeNidhi = (book: () => NidhiBook, onLine: (on: boolean) => void, onOver: () => void): Nidhi =>
  new Nidhi({
    book, onLine, onOver, quiet: isQuiet, answer: askAnswer, key: askTalkKey, refused, wake: wakeSound,
    mic: (onPiece, onEnd) => {
      const mic = micFor(onPiece, onEnd);
      return { open: async (ctx) => { await mic.open(ctx); keep(MIC_KNOWN, "1"); }, close: () => mic.close() };
    },
    voice: (ctx, onChange) => new Voice(ctx, onChange),
    // The first time she says who she is.
    hello: (voice) => { const first = !read(MET); keep(MET, "1"); return helloOf(voice, first); },
    voiceId: voiceNow, micKnown: () => read(MIC_KNOWN) === "1",
  });

/** Today's talk on this device: brought back, and written down as it goes on, until the function it gives is called. */
export function remember(nidhi: Nidhi, uid: string): () => void {
  nidhi.recall(talkOf(uid));
  let timer: ReturnType<typeof setTimeout> | undefined, was = nidhi.get();
  const write = () => { clearTimeout(timer); timer = undefined; keepTalk(uid, nidhi.memory()); };
  const off = nidhi.watch(() => {
    const before = was, now = was = nidhi.get();
    // What waits to be saved is written down at once, and so is that it does not wait any more. The words can wait a moment for the next ones.
    if (now.drafts !== before.drafts || now.saving !== before.saving) return write();
    if (now.items !== before.items) { clearTimeout(timer); timer = setTimeout(write, 700); }
  });
  // An app in the background may be closed by the phone without another word.
  const last = () => { if (timer !== undefined && document.visibilityState === "hidden") write(); };
  document.addEventListener("visibilitychange", last);
  return () => { off(); document.removeEventListener("visibilitychange", last); if (timer !== undefined) write(); };
}
export type Engine = typeof import("./engine");
