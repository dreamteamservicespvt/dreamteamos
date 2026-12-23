import { Mic, canListen, passMic, wakeSound } from "@/services/nidhi/sound";
import { loudness } from "@/utils/pcm";
import { Wake, readEar, unpacked, type EarModel } from "@/utils/wakeWord";

/**
 * ── The ear for "Hey Nidhi" (2026-12-23) ──
 *
 * The phone's microphone, open while the app is in front and nothing else needs it. What it hears stays here: it is compared with what the person taught
 * it (`wakeWord`) and thrown away. No speech service, no recording, nothing sent. What is said after the name is the beginning of the talk: the microphone
 * itself is handed on (`passMic`), so that "Hey Nidhi, petrol ki 500" loses no word.
 */

/** Phones keep these for ever: a changed file needs a new folder (`public/dts-money/hey/1/README.txt`). */
const FILES = "/dts-money/hey/1/";
async function fetched(name: string, most: number): Promise<ArrayBuffer> {
  const r = await fetch(FILES + name), file = r.ok ? await r.arrayBuffer() : null;
  // Vercel answers a file that is not there with the page.
  if (!file || file.byteLength < most / 2 || file.byteLength > most) throw new Error(`${name} did not come`);
  return file;
}
let model: Promise<EarModel> | null = null;
/** The network that hears (0.7 MB): once, for as long as the page is open. */
export const earModel = (): Promise<EarModel> => (model ??= fetched("ear.bin", 1_000_000).then((f) => readEar(f)).catch((e) => { model = null; throw e; }));
/** Eleven minutes of people reading aloud, as numbers (0.8 MB): only while the name is taught. */
export const ordinaryTalk = (): Promise<Int8Array> => fetched("ordinary.bin", 1_000_000).then((f) => new Int8Array(f));

/** One open microphone. */
export class Ear {
  private mic: Mic | null = null;
  private over = false;
  /** `onLost`: the phone took the microphone away (a call, another app). */
  constructor(private readonly onPiece: (piece: Int16Array) => void, private readonly onLost: () => void) {}

  /** `touch`: the phone gives no sound before a finger has touched the page. `no`: there is no microphone for us. */
  async open(): Promise<"on" | "touch" | "no"> {
    if (!canListen()) return "no";
    const ctx = wakeSound();
    if (!ctx) return "no";
    for (let i = 0; ctx.state !== "running" && i < 10; i++) await new Promise((r) => setTimeout(r, 40));
    if (this.over) return "no";
    if (ctx.state !== "running") return "touch";
    const mic = this.mic = new Mic((piece) => { if (!this.over) this.onPiece(piece); }, () => { if (!this.over) { this.close(); this.onLost(); } });
    try { await mic.open(ctx); } catch { mic.close(); return "no"; }
    // Closed while the phone was still asking: this one must not stay open.
    if (this.over) { mic.close(); return "no"; }
    return "on";
  }
  /** Not ours any more, and still open. */
  handOn(): void { const { mic } = this; this.mic = null; this.over = true; if (mic) passMic(mic); }
  close(): void { this.over = true; this.mic?.close(); this.mic = null; }
}

/** Two soft notes: she has heard her name. Over before the first word after it. */
export function chime(): void {
  const ctx = wakeSound();
  if (!ctx || ctx.state !== "running") return;
  [659, 988].forEach((note, i) => {
    const at = ctx.currentTime + i * 0.075, tone = ctx.createOscillator(), loud = ctx.createGain();
    tone.frequency.value = note;
    loud.gain.setValueAtTime(0, at); loud.gain.linearRampToValueAtTime(0.07, at + 0.012); loud.gain.exponentialRampToValueAtTime(0.0008, at + 0.17);
    tone.connect(loud); loud.connect(ctx.destination);
    tone.start(at); tone.stop(at + 0.18);
  });
}

/** A finger on the page: a phone gives sound from then on. */
const TOUCHES = ["touchend", "click", "keydown"] as const;
/** The last sound of her name is not the first of what follows: so many pieces at most are waited for it to end. */
const RINGS = 4;

/**
 * Listens until the function it gives is called. `onHeard`: the word was said; the microphone waits for the talk by then. In the background it is closed, and open
 * again when the app is back; taken away, it is quiet until the next touch of the page; refused, until the app is come back to.
 */
export function listenFor(numbers: string, onHeard: () => void, onState: (on: boolean) => void): () => void {
  const taught = unpacked(numbers);
  if (!taught) return () => undefined;
  let ear: Ear | null = null, over = false;
  const unwait = () => { for (const t of TOUCHES) window.removeEventListener(t, begin, true); };
  const wait = () => { unwait(); if (!over) for (const t of TOUCHES) window.addEventListener(t, begin, { capture: true, passive: true }); };
  const rest = () => { ear?.close(); ear = null; onState(false); };
  function begin(): void {
    unwait();
    if (over || ear || document.visibilityState !== "visible") return;
    let wake: Wake | null = null, rings = -1, top = 0;
    const mine = ear = new Ear((piece) => {
      if (over || ear !== mine || !wake || document.visibilityState !== "visible") return;
      const level = loudness(piece);
      if (rings < 0) {
        top = Math.max(top * 0.96, level);
        if (!wake.push(piece)) return;
        rings = 0;
        try { navigator.vibrate?.(30); } catch { /* a phone that does not */ }
      }
      if (level > top * 0.35 && rings++ < RINGS) return;
      mine.handOn();
      stop();
      onHeard();
    }, () => { if (ear === mine) { rest(); wait(); } });
    // First what hears, then the microphone: it is never open for nothing.
    void earModel().then((e) => { wake = new Wake(e, taught!); return ear === mine ? mine.open() : "no" as const; }, () => "no" as const).then((how) => {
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
    window.removeEventListener("online", begin);
    rest();
  }
  document.addEventListener("visibilitychange", seen);
  window.addEventListener("online", begin);
  begin();
  return stop;
}
