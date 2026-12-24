import { EchoGate, MicStream, VOICE_RATE, loudness } from "@/utils/pcm";
import { MOUTH_RATE, MouthReader, shapeAt, type MouthShape } from "@/utils/mouthShape";

/**
 * ── The microphone and the loudspeaker for a talk with Nidhi (2026-12-23) ──
 *
 * A phone gives sound only to a finger: `wakeSound` has to run inside the tap itself, before anything is waited for, and the same `AudioContext`
 * serves until the page is closed. Everything here is about the device; what is said and done with it is `nidhi.ts`.
 */

let context: AudioContext | null = null;

/** Call it in the tap. Null where a browser has no sound of this kind. */
export function wakeSound(): AudioContext | null {
  try {
    const Kind = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Kind) return null;
    if (!context || context.state === "closed") context = new Kind({ latencyHint: "interactive" });
    if (context.state !== "running") void context.resume().catch(() => { /* the next tap */ });
    return context;
  } catch { return null; }
}

/** Whether a page that no finger has touched yet may sound: an installed app often may. Asked for a moment only. */
export async function soundAllowed(): Promise<boolean> {
  const made = wakeSound();
  if (!made) return false;
  if (made.state !== "running") await Promise.race([made.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 400))]);
  return (made.state as string) === "running";
}

/** An iPhone plays through the loudspeaker while it listens only when it is told what this is. */
function session(type: "play-and-record" | "auto"): void {
  try { const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (s) s.type = type; } catch { /* not this phone */ }
}

/** `denied`: somebody said no, or the phone does. `none`: there is no microphone, or another app holds it. */
export class NoMic extends Error { constructor(readonly why: "denied" | "none") { super(why); this.name = "NoMic"; } }

/** Taken away by a call, by Siri, by another app: given back within this time, or it is over. */
const LOST_MS = 3_000;

export const canListen = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== "undefined";

/** The phone's own question alone, before it is needed (the welcome, `src/money/Welcome.tsx`): nothing is listened to. */
export async function allowMic(): Promise<"yes" | NoMic["why"]> {
  if (!canListen()) return "none";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const t of stream.getTracks()) t.stop();
    return "yes";
  } catch (e) { return /NotAllowed|Security/.test((e as Error)?.name ?? "") ? "denied" : "none"; }
}

/** Microphones that are open or being opened, and when the last one was closed. A phone needs a moment between two of them. */
let open = 0, closedAt = -1e9;
/** How long it is still too early to ask the phone for the microphone again. */
const REST_MS = 350;
export const micRests = (): number => Math.max(0, closedAt + REST_MS - performance.now());

/** So much is kept while a talk opens: 12 seconds. */
const HELD = 300;
/** Nobody took it within this time: it is closed. */
const PASSED_MS = 8_000;
let passed: { mic: Mic; timer: ReturnType<typeof setTimeout> } | null = null;
/** Her name was called: this microphone stays open for the talk that begins now, and keeps what is said until it has. */
export function passMic(mic: Mic): void {
  dropMic();
  mic.hold();
  passed = { mic, timer: setTimeout(dropMic, PASSED_MS) };
}
export function dropMic(): void { if (!passed) return; clearTimeout(passed.timer); passed.mic.close(); passed = null; }
/** The one that was handed on, or a new one. */
export function micFor(onPiece: (piece: Int16Array) => void, onEnd: () => void): Mic {
  const was = passed;
  passed = null;
  if (was) { clearTimeout(was.timer); if (was.mic.take(onPiece, onEnd)) return was.mic; was.mic.close(); }
  return new Mic(onPiece, onEnd);
}

/** The microphone, as pieces of 40 ms at 16,000 a second. */
export class Mic {
  private stream: MediaStream | null = null;
  private nodes: AudioNode[] = [];
  private port: MessagePort | null = null;
  private closed = false;
  private unwatch = (): void => {};

  /** `onEnd`: the phone took the microphone away (a call came in, another app wants it). */
  constructor(private onPiece: (piece: Int16Array) => void, private onEnd: () => void) {}

  /** What it hears is somebody else's from now on; what it heard since `passMic` comes first, when that one opens it. */
  private held: Int16Array[] | null = null;
  hold(): void {
    const held: Int16Array[] = this.held = [];
    this.onPiece = (p) => { held.push(p); if (held.length > HELD) held.shift(); };
    this.onEnd = () => this.close();
  }
  /** False: the phone has taken it away meanwhile. */
  take(onPiece: (piece: Int16Array) => void, onEnd: () => void): boolean { this.next = { onPiece, onEnd }; return !this.closed && !!this.stream; }
  private next: { onPiece: (piece: Int16Array) => void; onEnd: () => void } | null = null;

  async open(ctx: AudioContext): Promise<void> {
    if (this.next) {
      const { onPiece, onEnd } = this.next, held = this.held ?? [];
      if (this.closed) throw new NoMic("none");
      Object.assign(this, { onPiece, onEnd, held: null, next: null });
      for (const p of held) onPiece(p);
      return;
    }
    if (!canListen()) throw new NoMic("none");
    this.counted = true;
    open++;
    session("play-and-record");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      this.uncount();
      throw new NoMic(/NotAllowed|Security/.test((e as Error)?.name ?? "") ? "denied" : "none");
    }
    this.stream = stream;
    try {
      if (ctx.state !== "running") await ctx.resume();
      try { await ctx.audioWorklet.addModule("/dts-money/mic-1.js"); } catch (e) {
        // It did not come, and this sound would never ask for it again: the next tap begins with a new one.
        if (context === ctx) context = null;
        void ctx.close().catch(() => undefined);
        throw e;
      }
      if (this.closed) { this.close(); return; }
      const source = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, "dts-mic", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const down = new MicStream(ctx.sampleRate);
      this.port = node.port;
      node.port.onmessage = (e: MessageEvent<Float32Array>) => { if (!this.closed) for (const piece of down.push(e.data)) this.onPiece(piece); };
      // Into the loudspeaker at nothing: some phones run only what ends there.
      const silent = ctx.createGain();
      silent.gain.value = 0;
      source.connect(node); node.connect(silent); silent.connect(ctx.destination);
      this.nodes = [source, node, silent];
      this.watch(ctx, stream.getAudioTracks()[0]);
    } catch {
      this.close();
      throw new NoMic("none");
    }
  }

  /** A phone does not say goodbye: the sound stands still, or the microphone gives nothing, and nobody hears anybody. */
  private watch(ctx: AudioContext, track: MediaStreamTrack | undefined): void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fine = () => ctx.state === "running" && !track?.muted;
    const over = () => { if (!this.closed) this.onEnd(); };
    const look = () => {
      if (this.closed) return;
      if (fine()) { clearTimeout(timer); timer = undefined; return; }
      if (ctx.state !== "running") void ctx.resume().catch(() => { /* not while the call lasts */ });
      timer ??= setTimeout(() => { timer = undefined; if (!fine()) over(); }, LOST_MS);
    };
    ctx.addEventListener("statechange", look);
    track?.addEventListener("ended", over); track?.addEventListener("mute", look); track?.addEventListener("unmute", look);
    this.unwatch = () => {
      clearTimeout(timer);
      ctx.removeEventListener("statechange", look);
      track?.removeEventListener("ended", over); track?.removeEventListener("mute", look); track?.removeEventListener("unmute", look);
    };
  }

  private counted = false;
  /** The phone's sound goes back to usual only when no other microphone is open: a late goodbye must not silence the one that came after it. */
  private uncount(): void {
    if (!this.counted) return;
    this.counted = false;
    closedAt = performance.now();
    if (--open === 0) session("auto");
  }
  close(): void {
    this.closed = true;
    this.unwatch();
    try { this.port?.postMessage("off"); } catch { /* gone */ }
    for (const n of this.nodes) try { n.disconnect(); } catch { /* gone */ }
    this.nodes = [];
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.uncount();
  }
}

/** What moves with the talk: how loud each of the two is, 0 to 1, and what her mouth does this moment (absent: nobody knows). */
export interface Levels { me: number; her: number; mouth?: MouthShape; /** Her voice itself, for whoever has to know what comes next (`talk.ts`). */ voice?: Heard }
export interface Heard {
  /** The second of the sound that is seen now. */
  at(): number;
  /** Her mouth at any second of it, as far as it has come. */
  shape(at: number): MouthShape;
  /** Something of her is still to be heard after now. */
  goes(): boolean;
}
/** Lips are seen a little before they are heard, as with people. */
const AHEAD = 0.045;

/** Her voice: pieces played one after the other without a gap, and silent at once when somebody speaks over her. */
export class Voice implements Heard {
  private readonly out: GainNode;
  private readonly ear: AnalyserNode;
  private readonly wave: Uint8Array<ArrayBuffer>;
  private playing = new Set<AudioBufferSourceNode>();
  private until = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wasOn = false;
  /** Where the sound's own clock was seen last, and when. */
  private clock = { at: -1, seen: 0 };
  /** What her mouth does during the pieces that are heard and still to come. */
  private readonly reader = new MouthReader();
  private mouths: { at: number; track: MouthShape[] }[] = [];

  /** `onChange`: she begins or stops to be heard. */
  constructor(private readonly ctx: AudioContext, private readonly onChange: (on: boolean) => void) {
    this.out = ctx.createGain();
    this.ear = ctx.createAnalyser();
    this.ear.fftSize = 512;
    this.wave = new Uint8Array(this.ear.fftSize);
    this.out.connect(this.ear); this.ear.connect(ctx.destination);
  }

  /** Is she heard now? A little longer than the sound itself: a room rings on. */
  sounding(after = 0): boolean { return this.ctx.currentTime < this.until + after && !this.stands(); }
  /** The phone has stopped the sound (a call): its clock stands still, and she would "speak" for ever. */
  private stands(): boolean {
    const at = this.ctx.currentTime, now = Date.now();
    if (at !== this.clock.at) this.clock = { at, seen: now };
    return now - this.clock.seen > 800;
  }
  /** Seconds of her that are still to come. */
  left(): number { return Math.max(0, this.until - this.ctx.currentTime); }

  push(pcm: Int16Array): void {
    if (pcm.length === 0) return;
    const buffer = this.ctx.createBuffer(1, pcm.length, VOICE_RATE), to = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) to[i] = pcm[i] / 32768;
    this.play(buffer);
  }
  /** A recording made beforehand (her hello). `wanted`: asked once more when it is ready to be heard. */
  async file(data: ArrayBuffer, wanted: () => boolean = () => true): Promise<void> {
    const buffer = await this.ctx.decodeAudioData(data);
    if (wanted()) this.play(buffer);
  }
  private play(buffer: AudioBuffer): void {
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.out);
    // The first piece waits a moment: a late second one leaves no hole, and her face knows what is coming.
    const at = Math.max(this.ctx.currentTime + (this.sounding() ? 0 : 0.12), this.until);
    node.start(at);
    // Another sentence begins: nothing of the last one belongs to its first syllable.
    if (at > this.until + 0.02) this.reader.fresh();
    this.mouths = this.mouths.filter((m) => m.at + m.track.length / MOUTH_RATE > this.ctx.currentTime - 1);
    try { this.mouths.push({ at, track: this.reader.read(buffer.getChannelData(0), buffer.sampleRate) }); } catch { /* she is heard all the same */ }
    this.until = at + buffer.duration;
    this.playing.add(node);
    node.onended = () => { this.playing.delete(node); };
    if (!this.wasOn) { this.wasOn = true; this.out.gain.cancelScheduledValues(0); this.out.gain.value = 1; this.onChange(true); }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.rest(), this.left() * 1000 + 60);
  }
  private rest(): void {
    const on = this.sounding();
    if (on !== this.wasOn) { this.wasOn = on; this.onChange(on); }
    // Stopped by the phone in the middle of a sentence: she goes on when the sound does.
    if (this.left() > 0) this.timer = setTimeout(() => this.rest(), on ? this.left() * 1000 + 60 : 400);
  }

  /** Quiet, now: faded within a blink, so that it does not click. */
  stop(): void {
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.012);
    for (const n of this.playing) try { n.stop(t + 0.06); } catch { /* not begun */ }
    this.playing.clear();
    this.mouths = [];
    this.until = t;
    clearTimeout(this.timer);
    // The next piece opens it again (`play`).
    if (this.wasOn) { this.wasOn = false; this.onChange(false); }
  }
  /** Somebody may be speaking over her: softer, until it is clear. */
  duck(on: boolean): void {
    if (!this.wasOn) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(on ? 0.18 : 1, t, 0.04);
  }

  /** How loud she is this moment, 0 to 1, for what moves with her voice. */
  level(): number {
    if (!this.sounding()) return 0;
    this.ear.getByteTimeDomainData(this.wave);
    let sum = 0;
    for (const v of this.wave) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / this.wave.length) * 4.5);
  }
  /** Her mouth at what comes out of the loudspeaker this moment (a phone plays what it was given a good while later, wireless earphones later still). */
  mouth(): MouthShape { return this.shape(this.at()); }
  at(): number { return this.ctx.currentTime - Math.min(0.5, this.ctx.outputLatency || this.ctx.baseLatency || 0) + AHEAD; }
  goes(): boolean { return this.at() < this.until && !this.stands(); }
  shape(t: number): MouthShape {
    for (let i = this.mouths.length - 1; i >= 0; i--) if (t >= this.mouths[i].at) return shapeAt(this.mouths[i].track, t - this.mouths[i].at);
    return { open: 0, wide: 0 };
  }
  close(): void { this.stop(); try { this.out.disconnect(); this.ear.disconnect(); } catch { /* gone */ } }
}

export { EchoGate, loudness };
