import { Mic, canListen, wakeSound } from "@/services/nidhi/sound";
import { Speech, enoughFor, hears, unpacked } from "@/utils/wakeWord";

/**
 * ── The ear for "Hey Nidhi" (2026-12-23) ──
 *
 * The phone's microphone, open while the app is in front and nothing else needs it. What it hears stays here: it is compared with what the person taught
 * it (`wakeWord`) and thrown away. No speech service, no recording, nothing sent.
 */

/** One open microphone that gives what was said, piece by piece of talking. */
export class Ear {
  private mic: Mic | null = null;
  private over = false;
  /** `most`: `Speech`. `onLost`: the phone took the microphone away (a call, another app). */
  constructor(private readonly most: number, private readonly onSaid: (pcm: Int16Array) => void, private readonly onLost: () => void) {}

  /** `touch`: the phone gives no sound before a finger has touched the page. `no`: there is no microphone for us. */
  async open(): Promise<"on" | "touch" | "no"> {
    if (!canListen()) return "no";
    const ctx = wakeSound();
    if (!ctx) return "no";
    for (let i = 0; ctx.state !== "running" && i < 10; i++) await new Promise((r) => setTimeout(r, 40));
    if (this.over) return "no";
    if (ctx.state !== "running") return "touch";
    const speech = new Speech(this.most);
    const mic = this.mic = new Mic((piece) => {
      const said = this.over ? null : speech.push(piece);
      if (said) this.onSaid(said);
    }, () => { if (!this.over) { this.close(); this.onLost(); } });
    try { await mic.open(ctx); } catch { mic.close(); return "no"; }
    // Closed while the phone was still asking: this one must not stay open.
    if (this.over) { mic.close(); return "no"; }
    return "on";
  }
  close(): void { this.over = true; this.mic?.close(); this.mic = null; }
}

/** A finger on the page: a phone gives sound from then on. */
const TOUCHES = ["touchend", "click", "keydown"] as const;

/**
 * Listens until the function it gives is called. `onHeard`: the word was said; the microphone is closed by then. In the background it is closed, and open
 * again when the app is back; taken away, it is quiet until the next touch of the page; refused, until the app is come back to.
 */
export function listenFor(numbers: string, onHeard: () => void, onState: (on: boolean) => void): () => void {
  const model = unpacked(numbers);
  if (!model) return () => undefined;
  let ear: Ear | null = null, over = false;
  const unwait = () => { for (const t of TOUCHES) window.removeEventListener(t, begin, true); };
  const wait = () => { unwait(); if (!over) for (const t of TOUCHES) window.addEventListener(t, begin, { capture: true, passive: true }); };
  const rest = () => { ear?.close(); ear = null; onState(false); };
  function begin(): void {
    unwait();
    if (over || ear || document.visibilityState !== "visible") return;
    const mine = ear = new Ear(enoughFor(model!), (said) => {
      if (over || ear !== mine || document.visibilityState !== "visible" || !hears(model!, said)) return;
      stop();
      try { navigator.vibrate?.(30); } catch { /* a phone that does not */ }
      onHeard();
    }, () => { if (ear === mine) { rest(); wait(); } });
    void mine.open().then((how) => {
      if (ear !== mine) return;
      if (how === "on") { onState(true); return; }
      rest();
      // Said no to: not asked again at every touch, only when the app is opened or come back to.
      if (how === "touch") wait();
    });
  }
  const seen = () => { if (document.visibilityState === "visible") begin(); else { unwait(); rest(); } };
  function stop(): void {
    over = true;
    unwait();
    document.removeEventListener("visibilitychange", seen);
    rest();
  }
  document.addEventListener("visibilitychange", seen);
  begin();
  return stop;
}
