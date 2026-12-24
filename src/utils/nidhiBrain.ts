/**
 * ── What the server asks Google for Nidhi (2026-12-23) ──
 *
 * Two things: a ONE-TIME key for a spoken talk (`talkKey`), and the answer to something typed, photographed or recorded (`answer`). The app's own keys
 * never leave the server; the one-time key opens one talk with her instructions locked into it, and is worthless half an hour later.
 *
 * The keys are the company's free ones (AI Accounts), shared with the ad tool, so any of them may be used up, blocked or slow at any moment. That is
 * the normal case here, not the exception: a refused key hands over to the next at once, a model that takes its time gets company (a second
 * one is asked as well, and the first answer counts), and what was learned about a key is remembered while this server runs.
 *
 * Plain `fetch`, no Firestore, no HTTP of our own: `api/money-ai` puts it on the web, the tests and the live checks call it directly.
 */
import { keyFingerprint, readGeminiError, restAfter, thinkingFor } from "./geminiModels.js";
import { NIDHI_TOOLS, NIDHI_TOOL_NAMES, talkSetup, writePrompt, type NidhiBrief } from "./nidhi.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

// ── The keys ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The keys in turn, without those that are finished, or resting from this model. */
export class KeyRing {
  private readonly gone = new Set<string>();
  private readonly resting = new Map<string, number>();
  private at: number;
  private readonly keys: string[];
  /** `before`: the ring read earlier. Which keys rest until tomorrow is still true when the list is read anew; a finished one gets another chance. */
  constructor(keys: string[], dead: Iterable<string> = [], private readonly now: () => number = Date.now, start = Math.random(), before?: KeyRing) {
    if (before) for (const [what, until] of before.resting) if (until > now()) this.resting.set(what, until);
    this.keys = [...new Set(keys)];
    const known = new Set(dead);
    // A stale list must never switch her off: when it names every key, none of it is believed.
    if (this.keys.some((k) => !known.has(keyFingerprint(k)))) for (const k of this.keys) if (known.has(keyFingerprint(k))) this.gone.add(k);
    this.at = Math.floor(start * Math.max(1, this.keys.length));
  }
  get size(): number { return this.keys.length - this.gone.size; }
  /** The next key for this model; undefined when none is left to try. */
  next(model: string, not: ReadonlySet<string> = new Set()): string | undefined {
    for (let i = 0; i < this.keys.length; i++) {
      const key = this.keys[(this.at + i) % this.keys.length];
      if (this.gone.has(key) || not.has(key) || not.has(keyFingerprint(key)) || (this.resting.get(`${model}|${key}`) ?? 0) > this.now()) continue;
      this.at = (this.at + i + 1) % this.keys.length;
      return key;
    }
    return undefined;
  }
  /** Google said no to a talk with these, on somebody's phone: they are not tried first by the next one. Known by their fingerprints. */
  refused(model: string, refs: ReadonlySet<string>, ms: number): void { for (const k of this.keys) if (refs.has(keyFingerprint(k)) && (this.resting.get(`${model}|${k}`) ?? 0) <= this.now()) this.rest(model, k, ms); }
  finished(key: string): void { this.gone.add(key); }
  rest(model: string, key: string, ms: number): void { this.resting.set(`${model}|${key}`, this.now() + ms); }
}

export interface Deps {
  ring: KeyRing;
  fetch?: typeof fetch;
  /** Told about a key that is finished, by its fingerprint. */
  onDead?: (fingerprint: string) => void;
}

export class NidhiError extends Error {
  /** `busy`: every key is used up or Google is overloaded, it may work in a minute. `request`: what was sent is wrong. */
  constructor(readonly kind: "busy" | "request", message: string) { super(message); this.name = "NidhiError"; }
}

interface Reply { ok: boolean; status: number; text: string }
async function post(d: Deps, path: string, key: string, body: unknown, ms: number, stop?: AbortSignal): Promise<Reply> {
  const ctl = new AbortController(), off = () => ctl.abort();
  const timer = setTimeout(off, ms);
  stop?.addEventListener("abort", off);
  try {
    const res = await (d.fetch ?? globalThis.fetch)(`${BASE}/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body), signal: ctl.signal });
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch {
    return { ok: false, status: 0, text: ctl.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener("abort", off);
  }
}

/** What a refusal means for the key, remembered; true = another key may do it, false = the model or the request is the matter. */
function learn(d: Deps, r: Reply, model: string, key: string): { kind: string; another: boolean } {
  if (r.status === 0) return { kind: r.text, another: false };
  const info = readGeminiError({ message: r.text, status: r.status }, model);
  switch (info.kind) {
    case "dead_key": d.ring.finished(key); d.onDead?.(keyFingerprint(key)); return { kind: info.kind, another: true };
    case "rate_limited": d.ring.rest(model, key, restAfter(info, Date.now())); return { kind: info.kind, another: true };
    case "refused": case "not_for_key": d.ring.rest(model, key, 6 * 3_600_000); return { kind: info.kind, another: true };
    default: return { kind: `${info.kind}: ${info.message.slice(0, 160)}`, another: false };
  }
}

// ── A key for one talk ────────────────────────────────────────────────────────────────────────────────────────────

/** The talk may be opened within this time of asking: long enough to have the key ready before the finger touches the microphone. */
export const OPEN_WITHIN_MS = 10 * 60_000;
/** …and last this long; the device asks for a new one before that. */
export const TALK_MS = 30 * 60_000;
const LIVE = "live";
/** A key whose free talks were used up rests this long for every phone. */
const REFUSED_MS = 15 * 60_000;
/** The phone waits 25 seconds for a key: no new one is tried after this, and one that hangs is left. */
const KEY_TRIES_MS = 16_000;

export interface TalkKey { token: string; /** Which key it came from, to be left out when Google says it is used up. */ ref: string; openBy: number; endsAt: number }

export async function talkKey(brief: NidhiBrief, voice: string, skip: readonly string[], d: Deps, now = Date.now()): Promise<TalkKey> {
  const setup = talkSetup(brief, voice), not = new Set(skip.slice(0, 40));
  d.ring.refused(LIVE, not, REFUSED_MS);
  const began = Date.now();
  let last = "no key", slow = 0;
  // A key that says no answers at once, and on a busy day a whole row of them does: they are not what is counted, only Google itself being in trouble is.
  while (slow < 4 && Date.now() - began < KEY_TRIES_MS) {
    const key = d.ring.next(LIVE, not);
    if (!key) break;
    const openBy = now + OPEN_WITHIN_MS, endsAt = now + OPEN_WITHIN_MS + TALK_MS;
    const r = await post(d, "auth_tokens", key, {
      uses: 1, newSessionExpireTime: new Date(openBy).toISOString(), expireTime: new Date(endsAt).toISOString(), bidiGenerateContentSetup: setup,
    }, 8_000);
    if (r.ok) {
      const token = (JSON.parse(r.text) as { name?: unknown }).name;
      if (typeof token === "string" && token) return { token, ref: keyFingerprint(key), openBy, endsAt };
    }
    const { kind, another } = learn(d, r, LIVE, key);
    last = kind;
    not.add(key);
    // A request Google does not understand is refused by every key alike.
    if (!another && kind.startsWith("fatal")) throw new NidhiError("request", kind);
    if (!another) slow++;
  }
  throw new NidhiError("busy", last);
}

// ── An answer ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** A piece of what is said, as Google takes it. */
export interface Part {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  /** Her train of thought in Google's own seal: it goes back untouched with the same answer. */
  thoughtSignature?: string;
}
export interface Turn { role: "user" | "model"; parts: Part[]; /** Her turns: the model that made it, whose seals are in it. */ by?: string }

/**
 * The first is asked first. Timed on 2026-12-23 with a spoken, a typed and a photographed entry: 3.5 Flash-Lite 1.3 to 2.5 s without a mistake; 3.6 and
 * 3.8 Flash as good, but overloaded or 16 to 38 s on the free keys that day. The name with "latest" is the same small one today, with requests of its
 * own, and follows Google to the next. Left out: 2.5 Flash (that day already answered by 3.5 Flash-Lite under the old name, which will be switched
 * off), and 2.5 / 3.1 Flash-Lite, which heard another amount than the one that was said.
 */
export const ANSWER_MODELS: readonly string[] = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-flash-latest"];

const PICTURES = new Set(["image/jpeg", "image/png", "image/webp"]), SOUNDS = new Set(["audio/wav", "audio/x-wav"]);
/** A picture of 1600 px or 90 seconds of speech, as text. */
const MOST_DATA = 4_100_000;
const MOST_TURNS = 24;

/** What a device sent, with nothing in it but what a talk is made of; null when there is nothing to answer. */
export function readTurns(raw: unknown): Turn[] | null {
  if (!Array.isArray(raw)) return null;
  let data = 0;
  const turns = raw.slice(-MOST_TURNS).flatMap((t): Turn[] => {
    const o = t as { role?: unknown; parts?: unknown; by?: unknown } | null;
    const role = o?.role === "model" ? "model" as const : o?.role === "user" ? "user" as const : null;
    if (!role || !Array.isArray(o?.parts)) return [];
    const parts = o.parts.slice(0, 16).flatMap((p: Part | null): Part[] => {
      const seal = typeof p?.thoughtSignature === "string" && p.thoughtSignature.length < 60_000 ? { thoughtSignature: p.thoughtSignature } : {};
      if (typeof p?.text === "string" && p.text.trim()) return [{ text: p.text.slice(0, 4000), ...seal }];
      const name = p?.functionCall?.name ?? p?.functionResponse?.name;
      if (name && !NIDHI_TOOL_NAMES.some((n) => n === name)) return [];
      if (p?.functionCall) return [{ functionCall: { name: name!, args: p.functionCall.args ?? {}, ...(typeof p.functionCall.id === "string" ? { id: p.functionCall.id } : {}) }, ...seal }];
      if (p?.functionResponse) return [{ functionResponse: { name: name!, response: p.functionResponse.response ?? {}, ...(typeof p.functionResponse.id === "string" ? { id: p.functionResponse.id } : {}) } }];
      const blob = p?.inlineData;
      if (role === "user" && blob && typeof blob.data === "string" && (PICTURES.has(blob.mimeType) || SOUNDS.has(blob.mimeType))) {
        data += blob.data.length;
        return data <= MOST_DATA ? [{ inlineData: { mimeType: blob.mimeType, data: blob.data } }] : [];
      }
      return [];
    });
    return parts.length > 0 ? [{ role, parts, ...(role === "model" && ANSWER_MODELS.some((m) => m === o.by) ? { by: o.by as string } : {}) }] : [];
  });
  while (turns.length > 0 && (turns[0].role !== "user" || turns[0].parts.some((p) => p.functionResponse))) turns.shift(); // cut in the middle of an answer
  return turns.length > 0 && turns[turns.length - 1].role === "user" ? turns : null;
}

/**
 * The turns as this model takes them. A seal is good only for the model that made it, and one exchange can have several makers (the first is used up
 * half-way, the next goes on). Google refuses the whole request when the first call of any step comes without one, the 2.5 models included (tried on
 * 2026-12-23); for a step somebody else made there is a word that says "none" (Google's own). `from`: the maker of a turn that does not say.
 */
const NO_SEAL = "skip_thought_signature_validator";
export function sealedFor(model: string, turns: Turn[], from?: string): { role: Turn["role"]; parts: Part[] }[] {
  return turns.map(({ role, parts, by = from }) => {
    if (role === "user") return { role, parts };
    const own: Part[] = by === model ? parts : parts.map(({ thoughtSignature: _, ...p }) => p);
    const call = own.findIndex((p) => p.functionCall);
    if (call < 0 || own[call].thoughtSignature) return { role, parts: own };
    return { role, parts: own.map((p, i) => (i === call ? { ...p, thoughtSignature: NO_SEAL } : p)) };
  });
}

export interface Said { parts: Part[]; model: string }
const LIMIT_MS = 45_000;

/**
 * Her answer. One model is asked; when it is refused the next key or model follows at once, and when nothing has come after a few seconds a second
 * one is asked beside it. `from`: the model that gave the last answer of this exchange, asked first: it knows its own train of thought.
 */
export async function answer(brief: NidhiBrief, turns: Turn[], from: string | undefined, d: Deps): Promise<Said> {
  const heavy = turns.some((t) => t.parts.some((p) => p.inlineData));
  const models = [...new Set([...(from && ANSWER_MODELS.includes(from) ? [from] : []), ...ANSWER_MODELS])];
  const system = { parts: [{ text: writePrompt(brief) }] }, tools = [{ functionDeclarations: NIDHI_TOOLS }];
  const patience = heavy ? 5_000 : 3_500, each = heavy ? 32_000 : 20_000;
  const stop = new AbortController(), whole = setTimeout(() => stop.abort(), LIMIT_MS);

  let at = 0, tried = 0, asked = 0, last = "no key";
  const used = new Set<string>();
  /** The next model and key; `same`: stay with the model, another key may do. */
  const pick = (same: boolean): { model: string; key: string } | null => {
    if (!same || tried >= 4) { if (asked > 0) at++; tried = 0; }
    for (; at < models.length * 2; at++, tried = 0) {
      const model = models[at % models.length], key = d.ring.next(model, new Set([...used].filter((u) => u.startsWith(`${model}|`)).map((u) => u.slice(model.length + 1))));
      if (key) { used.add(`${model}|${key}`); tried++; asked++; return { model, key }; }
    }
    return null;
  };

  try {
    return await new Promise<Said>((resolve, reject) => {
      let running = 0, over = false, timer: ReturnType<typeof setTimeout> | undefined;
      const end = (run: () => void) => { if (over) return; over = true; clearTimeout(timer); run(); };
      stop.signal.addEventListener("abort", () => end(() => reject(new NidhiError("busy", "no answer in time"))));
      const go = (same: boolean) => {
        if (over) return;
        const next = asked < 14 ? pick(same) : null;
        if (!next) { if (running === 0) end(() => reject(new NidhiError(last.startsWith("fatal") ? "request" : "busy", last))); return; }
        running++;
        clearTimeout(timer);
        timer = setTimeout(() => go(false), patience);
        const thinking = thinkingFor(next.model, "fast");
        void post(d, `models/${next.model}:generateContent`, next.key, {
          systemInstruction: system, contents: sealedFor(next.model, turns, from), tools,
          generationConfig: { maxOutputTokens: 4096, ...(thinking ? { thinkingConfig: thinking } : {}) },
        }, each, stop.signal).then((r) => {
          running--;
          if (over) return;
          if (r.ok) {
            const parts = partsOf(r.text);
            if (parts.length > 0) return end(() => resolve({ parts, model: next.model }));
            last = "an empty answer";
            return go(false);
          }
          const { kind, another } = learn(d, r, next.model, next.key);
          last = kind;
          go(another);
        });
      };
      go(true);
    });
  } finally {
    clearTimeout(whole);
    stop.abort();
  }
}

function partsOf(text: string): Part[] {
  try {
    const parts = (JSON.parse(text) as { candidates?: { content?: { parts?: (Part & { thought?: boolean })[] } }[] }).candidates?.[0]?.content?.parts ?? [];
    return parts.filter((p) => !p.thought && (p.functionCall ? NIDHI_TOOL_NAMES.some((n) => n === p.functionCall!.name) : typeof p.text === "string" && (p.text.trim() || p.thoughtSignature)))
      .map(({ text: t, functionCall, thoughtSignature }) => ({ ...(functionCall ? { functionCall } : { text: t ?? "" }), ...(thoughtSignature ? { thoughtSignature } : {}) }));
  } catch { return []; }
}
