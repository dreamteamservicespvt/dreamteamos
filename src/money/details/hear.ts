/**
 * A few words said to find a detail ("my HDFC account"), 2026-12-25. The phone's own speech service writes them down; numbers are never dictated here, so
 * all it hears is what somebody looks for. Where the phone can do it without the internet, it does.
 */
interface Heard extends Event { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Listener { lang: string; interimResults: boolean; continuous: boolean; processLocally?: boolean; onresult: ((e: Heard) => void) | null; onerror: ((e: Event & { error?: string }) => void) | null; onend: (() => void) | null; start: () => void; abort: () => void }
type Maker = { new (): Listener; available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> };
const maker = (): Maker | undefined => { const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker }; return w.SpeechRecognition ?? w.webkitSpeechRecognition; };

export const canHear = (): boolean => !!maker();
const LANG = "en-IN";

/** `soFar` as it is said, `done` once: the words, "" when nothing was said, null when the phone does not allow it. Returns how to stop. */
export function hearWords(soFar: (words: string) => void, done: (words: string | null) => void): () => void {
  const Maker = maker()!, one = new Maker();
  let words = "", over = false;
  const end = (what: string | null) => { if (over) return; over = true; clearTimeout(late); done(what); };
  const late = setTimeout(() => { one.abort(); end(words); }, 9000);
  one.lang = LANG; one.interimResults = true; one.continuous = false;
  one.onresult = (e) => { words = Array.from(e.results, (r) => r[0].transcript).join(" ").trim(); if (!over) soFar(words); };
  one.onerror = (e) => end(/not-allowed|service|audio-capture|language/.test(e.error ?? "") ? null : words);
  one.onend = () => end(words);
  const go = () => { if (over) return; try { one.start(); } catch { end(null); } };
  const here = Maker.available?.({ langs: [LANG], processLocally: true });
  if (here) void here.then((a) => { if (a === "available") one.processLocally = true; }, () => undefined).then(go); else go();
  return () => { if (over) return; over = true; clearTimeout(late); try { one.abort(); } catch { /* it had not begun */ } };
}
