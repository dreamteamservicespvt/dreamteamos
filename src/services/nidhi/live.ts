import { NIDHI_LIVE_MODEL } from "@/utils/nidhi";
import type { TalkKey } from "@/utils/nidhiBrain";
import { MIC_RATE, PIECE, fromBase64, toBase64 } from "@/utils/pcm";

/**
 * ── One spoken talk with Nidhi, over the open line to Google (2026-12-23) ──
 *
 * The device sends what the microphone hears and gets her voice back, both in small pieces, on one WebSocket. The line is opened with a one-time
 * key from our server; her instructions and tools are locked into that key. A line on a phone breaks (a lift, wifi to mobile data, Google closing it
 * after a while): then the talk is picked up where it was with the handle Google gave us, and only when that fails is a new one begun, with a
 * note of what was said. What she had not answered yet, and what is spoken meanwhile, she hears when the line is back. A line that is dead without
 * saying so (a lift: the phone goes on taking what is sent) is known by what does not leave the phone any more.
 *
 * No React, no audio objects: `Socket` and the clock can be given from outside, and the tests do.
 */

const LINE = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=";

/** The app's own word to her stands in square brackets, so none may be inside it: a bill, a description or an answer of hers may hold some. */
export const appNote = (note: string): string => `[${note.replace(/[[\]]/g, "")}]`;

export interface TurnDone { heard: string; said: string; tools: string[]; cut: boolean }
export interface LiveEvents {
  /** She can hear now. `again`: the line had broken. */
  ready(again: boolean): void;
  /** The line broke; it is being picked up again. */
  waiting(): void;
  /** The person's words so far in this turn, in Telugu letters. */
  heard(text: string): void;
  /** The person began / stopped speaking, as Google hears it. */
  spoke(on: boolean): void;
  /** A piece of her voice, 24,000 numbers a second. */
  voice(pcm: Int16Array): void;
  /** Her words so far in this turn. */
  said(text: string): void;
  /** Somebody spoke over her: be quiet at once. */
  cut(): void;
  /** She wants something done; the answer goes back to her. */
  tool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Her turn is over. */
  turn(done: TurnDone): void;
  /** It is over. `busy`: no key could open a line. `lost`: the line could not be picked up. */
  closed(why: "end" | "busy" | "lost"): void;
}

export interface LineSocket { readyState: number; /** Sent, and still on this phone: in bytes. */ bufferedAmount?: number; binaryType?: string; send(data: string): void; close(code?: number): void; onopen: unknown; onmessage: unknown; onclose: unknown; onerror: unknown }
export interface LiveDeps {
  key: (skip: string[]) => Promise<TalkKey>;
  /** Keys Google refused a short while ago (used up for the day), also in an earlier talk: none of them is tried first again. */
  refused?: { list(): string[]; add(ref: string): void; forget(): void };
  /** What was said so far, for a talk that has to begin anew. */
  recap: () => string;
  /** The line is back: what she has to know first, and what was said that she has not answered (none: what was said meanwhile). */
  back?: () => { note: string; sound: Int16Array[] };
  Socket?: new (url: string) => LineSocket;
  now?: () => number;
}

interface FunctionCall { id?: string; name: string; args?: Record<string, unknown> }
interface Message {
  setupComplete?: object;
  toolCall?: { functionCalls?: FunctionCall[] };
  toolCallCancellation?: { ids?: string[] };
  voiceActivity?: { type?: string };
  goAway?: { timeLeft?: string };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { data?: string } }[] };
    inputTranscription?: { text?: string }; outputTranscription?: { text?: string };
    interrupted?: boolean; turnComplete?: boolean; generationComplete?: boolean;
  };
}

/** A line that does not get ready within this time is a dead one. */
const READY_WITHIN = 7_000;
/** What is spoken while there is no line: twelve seconds of it. */
export const MOST_HELD = Math.round((12 * MIC_RATE) / PIECE);
/** Nothing has left the phone for so long, though it is given something 25 times a second: the line is dead. */
const STUCK_MS = 4_000;
/** Google says some time before that it will close the line. So long she may finish her sentence. */
const LAST_WORDS_MS = 8_000;

export class LiveTalk {
  private socket: LineSocket | null = null;
  private key: TalkKey | null = null;
  private handle = "";
  private isReady = false;
  private wasReady = false;
  private over = false;
  private held: string[] = [];
  private notes: object[] = [];
  private skip: string[] = [];
  private tries = 0;
  /** Google itself has said no to a key in this talk: the next one is fetched while this one is tried. */
  private picky = false;
  private next: Promise<TalkKey | null> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private cancelled = new Set<string>();
  /** Written to her since she spoke last: on a new line she is given it again. */
  private unanswered: object[] = [];
  private leaving = false;
  /** Given to this line, and how much of it had left the phone when that was last more than before. */
  private given = 0; private gone = 0; private goneAt = 0;
  private now: () => number;
  // The turn so far.
  private heard = ""; private said = ""; private tools: string[] = []; private wasCut = false;

  constructor(private readonly on: LiveEvents, private readonly deps: LiveDeps) {
    this.now = deps.now ?? Date.now;
    this.skip = deps.refused?.list() ?? [];
    this.picky = this.skip.length > 0;
  }

  get ready(): boolean { return this.isReady; }

  /** `first`: a key asked for beforehand, so that the line is open a second after the tap. */
  async open(first?: TalkKey | null): Promise<void> {
    try {
      this.key = first && first.openBy > this.now() + 5_000 ? first : await this.deps.key(this.skip).catch((e) => {
        // Every key was refused lately: one of them may be free again by now.
        if (this.skip.length === 0) throw e;
        this.skip = []; this.deps.refused?.forget();
        return this.deps.key([]);
      });
    } catch { return this.finish("busy"); }
    if (!this.over) this.dial();
  }

  /** A piece of the microphone, 40 ms. */
  hear(piece: Int16Array): void {
    if (this.over) return;
    const data = toBase64(piece);
    if (this.isReady && this.socket?.readyState === 1) { this.sendSound(data); if (this.stuck()) this.redial(); }
    else { this.held.push(data); if (this.held.length > MOST_HELD) this.held.shift(); }
  }
  private stuck(): boolean {
    const gone = this.given - (this.socket?.bufferedAmount ?? 0);
    if (gone > this.gone) { this.gone = gone; this.goneAt = this.now(); }
    return this.now() - this.goneAt > STUCK_MS;
  }
  /** This line is no good any more, whatever it says itself: pick the talk up on another. */
  redial(): void {
    const socket = this.socket;
    if (this.over || !socket || !this.isReady) return;
    try { socket.close(1000); } catch { /* already */ }
    this.broke(socket);
  }
  /** The microphone is off for a while: what was said until now is complete. */
  hush(): void { this.send({ realtimeInput: { audioStreamEnd: true } }); }
  /** Something she has to know, without her answering it. */
  tell(note: string): void { this.note({ clientContent: { turns: [{ role: "user", parts: [{ text: appNote(note) }] }], turnComplete: false } }); }
  /** Something she has to answer: typed words, or a note of the app. */
  say(text: string): void { this.note({ realtimeInput: { text } }); }

  close(): void { this.finish("end"); }

  private note(message: object): void {
    if (this.over) return;
    if (this.isReady && this.socket?.readyState === 1) this.give(message); else this.notes.push(message);
  }
  private give(message: object): void { if ("realtimeInput" in message) this.unanswered.push(message); this.send(message); }
  private sendSound(data: string): void { this.send({ realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${MIC_RATE}` } } }); }
  private send(message: object): void {
    if (this.socket?.readyState !== 1) return;
    const text = JSON.stringify(message);
    try { this.socket.send(text); this.given += text.length; } catch { /* it is closing: `onclose` follows */ }
  }

  private dial(): void {
    const Socket = this.deps.Socket ?? (globalThis.WebSocket as unknown as new (url: string) => LineSocket);
    const picking = this.handle;
    let socket: LineSocket;
    try { socket = new Socket(LINE + encodeURIComponent(this.key!.token)); } catch { return this.finish("lost"); }
    this.socket = socket;
    this.isReady = false;
    if (this.picky && !this.wasReady) this.next = this.deps.key([...this.skip, this.key!.ref]).catch(() => null);
    this.arm(READY_WITHIN, () => { try { socket.close(); } catch { /* already */ } this.broke(socket); });
    socket.onopen = () => socket.send(JSON.stringify({ setup: { model: `models/${NIDHI_LIVE_MODEL}`, ...(picking ? { sessionResumption: { handle: picking } } : {}) } }));
    let chain: Promise<void> = Promise.resolve();
    // Some phones hand the messages over as blobs, which are read one after the other: the order of her words must not change.
    socket.onmessage = (e: { data: unknown }) => {
      if (this.socket !== socket) return;
      if (typeof e.data === "string") this.take(e.data);
      else chain = chain.then(async () => { const text = await textOf(e.data); if (this.socket === socket) this.take(text); });
    };
    socket.onclose = (e?: { code?: number }) => this.broke(socket, e?.code);
    socket.onerror = () => { /* `onclose` follows */ };
  }

  private arm(ms: number, run: () => void): void { clearTimeout(this.timer); this.timer = setTimeout(run, ms); }

  /** The line is gone. Before it was ever ready the key is to blame; after that, the way. */
  private broke(socket: LineSocket, code = 1006): void {
    if (this.over || this.socket !== socket) return;
    this.socket = null;
    clearTimeout(this.timer);
    const ready = this.isReady;
    this.isReady = this.leaving = false;
    if (ready) {
      this.tries = 0;
      // Not answered yet: it is no turn, she hears it once more. Else it ends here, in the middle.
      if (this.said || this.tools.length > 0) this.endTurn(true); else { this.heard = ""; this.wasCut = false; this.notes.unshift(...this.unanswered.splice(0)); }
      this.on.waiting();
    }
    this.tries++;
    // Closed with a word of Google's own (the free talks of this key are used up): that takes a moment, and the next key may be fine. 1006 is the way there.
    const no = !ready && code !== 1006 && code !== 1005 && code !== 1000;
    if (no && this.key) { this.picky = true; this.deps.refused?.add(this.key.ref); }
    if (this.tries > (no ? 16 : 6)) return this.finish(this.wasReady ? "lost" : "busy");
    const wait = ready ? 150 : no ? 60 : Math.min(3_000, 300 * this.tries);
    const same = this.handle && this.tries <= 3 && this.key!.endsAt > this.now() + 60_000;
    this.arm(wait, () => { if (same) this.dial(); else void this.anew(); });
  }

  /** A new talk with a new key. She is told what was said, or she would ask everything again. */
  private async anew(): Promise<void> {
    if (this.key) this.skip.push(this.key.ref);
    this.handle = "";
    const next = this.next;
    this.next = null;
    try { this.key = (await next) ?? await this.deps.key(this.skip); } catch { return this.finish(this.wasReady ? "lost" : "busy"); }
    if (this.over) return;
    const recap = this.wasReady ? this.deps.recap() : "";
    if (recap) this.notes.unshift({ clientContent: { turns: [{ role: "user", parts: [{ text: appNote(`The line broke and is back. What was said before: ${recap} Go on from there; do not greet again.`) }] }], turnComplete: false } });
    this.dial();
  }

  private finish(why: "end" | "busy" | "lost"): void {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.timer);
    const socket = this.socket;
    this.socket = null;
    this.isReady = false;
    try { socket?.close(1000); } catch { /* already */ }
    this.on.closed(why);
  }

  private endTurn(cut: boolean): void {
    this.unanswered = [];
    if (!this.heard && !this.said && this.tools.length === 0) return;
    const done = { heard: this.heard.trim(), said: this.said.trim(), tools: this.tools, cut: cut || this.wasCut };
    this.heard = ""; this.said = ""; this.tools = []; this.wasCut = false;
    this.on.turn(done);
  }

  private take(text: string): void {
    let m: Message;
    try { m = JSON.parse(text) as Message; } catch { return; }
    if (m.setupComplete) {
      const again = this.wasReady;
      clearTimeout(this.timer);
      this.isReady = this.wasReady = true;
      this.given = this.gone = 0; this.goneAt = this.now();
      const back = again ? this.deps.back?.() : undefined, held = this.held.splice(0), notes = this.notes.splice(0);
      if (back?.note) this.tell(back.note);
      for (const note of notes) this.give(note);
      for (const piece of back?.sound.length ? back.sound.map(toBase64) : held) this.sendSound(piece);
      this.on.ready(again);
      return;
    }
    if (m.sessionResumptionUpdate?.newHandle) this.handle = m.sessionResumptionUpdate.newHandle;
    if (m.voiceActivity) this.on.spoke(m.voiceActivity.type === "ACTIVITY_START");
    // Google is about to close it: picked up at once, or after the sentence that is being said, where there is time for it.
    if (m.goAway) {
      const left = (parseFloat(m.goAway.timeLeft ?? "") || 0) * 1000 - 1_000;
      if (left > 0 && (this.heard || this.said || this.tools.length > 0)) { this.leaving = true; this.arm(Math.min(LAST_WORDS_MS, left), () => this.redial()); } else this.redial();
      return;
    }
    for (const id of m.toolCallCancellation?.ids ?? []) this.cancelled.add(id);
    if (m.toolCall?.functionCalls?.length) { this.tries = 0; this.tools.push(...m.toolCall.functionCalls.map((f) => f.name)); void this.run(m.toolCall.functionCalls); }

    const c = m.serverContent;
    if (!c) return;
    if (c.inputTranscription?.text) { this.tries = 0; this.heard += c.inputTranscription.text; this.on.heard(this.heard.trim()); }
    if (c.interrupted) { this.wasCut = true; this.on.cut(); }
    for (const p of c.modelTurn?.parts ?? []) if (p.inlineData?.data) this.on.voice(fromBase64(p.inlineData.data));
    if (c.outputTranscription?.text) { this.said += c.outputTranscription.text; this.on.said(this.said.trim()); }
    if (c.turnComplete) { this.endTurn(false); if (this.leaving) this.redial(); }
  }

  private async run(calls: FunctionCall[]): Promise<void> {
    const socket = this.socket, answers: object[] = [];
    for (const call of calls) {
      let response: Record<string, unknown>;
      try { response = await this.on.tool(call.name, call.args ?? {}); } catch { response = { error: "That did not work. Say so, and offer to try once more." }; }
      if (!call.id || !this.cancelled.delete(call.id)) answers.push({ ...(call.id ? { id: call.id } : {}), name: call.name, response });
    }
    // On another line than the one that asked, nobody waits for these answers any more.
    if (answers.length > 0 && this.socket === socket) this.send({ toolResponse: { functionResponses: answers } });
  }
}

async function textOf(data: unknown): Promise<string> {
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  const blob = data as Blob;
  if (typeof blob?.text === "function") return blob.text();
  if (typeof blob?.arrayBuffer === "function") return new TextDecoder().decode(await blob.arrayBuffer());
  return "";
}
