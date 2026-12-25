/**
 * Every Gemini call of the app from the browser: which key, which model, how long it may think and how long it may take.
 * In a file of its own since 2026-12-26 (it was the first part of `geminiService`): reading the amount off one payment screenshot fetched the whole
 * ads engine with it, 957 KB, which an iPhone before iOS 16.4 cannot even load.
 */
import { GoogleGenAI, type ThinkingConfig } from "@google/genai";
import {
  GEMINI_MODELS, GeminiRequestTimeout, GeminiUnavailableError, MAX_REQUEST_TIMEOUTS, REQUEST_LIMIT_TIMER, describeRest, geminiUnavailable,
  nextQuotaReset, readGeminiError, requestLimitFor, restAfter, thinkingFor,
  type Effort, type GeminiErrorInfo, type GeminiThinking,
} from "@/utils/geminiModels";

// Multi-API Key Fallback System
// Checks both VITE_API_KEY_* and API_KEY_* (for Vercel deployments)
const API_KEYS: string[] = [
  import.meta.env.VITE_API_KEY_1 || import.meta.env.API_KEY_1 || '',
  import.meta.env.VITE_API_KEY_2 || import.meta.env.API_KEY_2 || '',
  import.meta.env.VITE_API_KEY_3 || import.meta.env.API_KEY_3 || '',
  import.meta.env.VITE_API_KEY_4 || import.meta.env.API_KEY_4 || '',
  import.meta.env.VITE_API_KEY_5 || import.meta.env.API_KEY_5 || '',
  import.meta.env.VITE_API_KEY_6 || import.meta.env.API_KEY_6 || '',
  import.meta.env.VITE_API_KEY_7 || import.meta.env.API_KEY_7 || '',
  import.meta.env.VITE_API_KEY_8 || import.meta.env.API_KEY_8 || '',
  import.meta.env.VITE_API_KEY_9 || import.meta.env.API_KEY_9 || '',
  import.meta.env.VITE_API_KEY_10 || import.meta.env.API_KEY_10 || '',
  import.meta.env.VITE_API_KEY_11 || import.meta.env.API_KEY_11 || '',
  import.meta.env.VITE_API_KEY_12 || import.meta.env.API_KEY_12 || '',
  import.meta.env.VITE_API_KEY_13 || import.meta.env.API_KEY_13 || '',
  import.meta.env.VITE_API_KEY_14 || import.meta.env.API_KEY_14 || '',
  import.meta.env.VITE_API_KEY_15 || import.meta.env.API_KEY_15 || '',
  import.meta.env.VITE_API_KEY_16 || import.meta.env.API_KEY_16 || '',
  import.meta.env.VITE_API_KEY_17 || import.meta.env.API_KEY_17 || '',
  import.meta.env.VITE_API_KEY_18 || import.meta.env.API_KEY_18 || '',
  import.meta.env.VITE_API_KEY_19 || import.meta.env.API_KEY_19 || '',
  import.meta.env.VITE_API_KEY_20 || import.meta.env.API_KEY_20 || '',
  import.meta.env.VITE_API_KEY_21 || import.meta.env.API_KEY_21 || '',
  import.meta.env.VITE_API_KEY_22 || import.meta.env.API_KEY_22 || '',
  import.meta.env.VITE_API_KEY_23 || import.meta.env.API_KEY_23 || '',
  import.meta.env.VITE_API_KEY_24 || import.meta.env.API_KEY_24 || '',
  import.meta.env.VITE_API_KEY_25 || import.meta.env.API_KEY_25 || '',
  import.meta.env.VITE_API_KEY_26 || import.meta.env.API_KEY_26 || '',
  import.meta.env.VITE_API_KEY_27 || import.meta.env.API_KEY_27 || '',
  import.meta.env.VITE_API_KEY_28 || import.meta.env.API_KEY_28 || '',
  import.meta.env.VITE_API_KEY_29 || import.meta.env.API_KEY_29 || '',
  import.meta.env.VITE_API_KEY_30 || import.meta.env.API_KEY_30 || '',
].filter(key => key.length > 0); // Remove empty keys

// Never print a key or part of one: this file runs in every staff member's browser, and its console is open to
// anyone at the desk (a "DEBUG" block here printed each key's first 6 and last 4 characters until 2026-10-18).
if (API_KEYS.length === 0 && !(import.meta.env.VITE_API_KEY || import.meta.env.API_KEY || import.meta.env.GEMINI_API_KEY)) {
  console.warn('[Gemini] No API keys are configured for this deployment.');
}

// Fallback to single API_KEY if no numbered keys are set
if (API_KEYS.length === 0 && (import.meta.env.VITE_API_KEY || import.meta.env.API_KEY || import.meta.env.GEMINI_API_KEY)) {
  API_KEYS.push(import.meta.env.VITE_API_KEY || import.meta.env.API_KEY || import.meta.env.GEMINI_API_KEY);
}

/**
 * Which API key is active — starting from the last key that WORKED on this device.
 *
 * Every page load used to start on key 1, and key 1 is invalid: the first call of every session failed,
 * then the second (key 2 cannot serve gemini-2.5-flash), and only then did work begin. The index of the
 * last good key — never the key itself — is kept in this browser and a new session starts there.
 */
const LAST_GOOD_KEY = 'dts.gemini.lastGoodKey';
let currentKeyIndex = (() => {
  try {
    const saved = Number(globalThis.localStorage?.getItem(LAST_GOOD_KEY));
    return Number.isInteger(saved) && saved >= 0 && saved < API_KEYS.length ? saved : 0;
  } catch {
    return 0;
  }
})();
let savedGoodKey = currentKeyIndex;
const rememberGoodKey = (keyIndex: number) => {
  if (savedGoodKey === keyIndex) return;
  savedGoodKey = keyIndex;
  try { globalThis.localStorage?.setItem(LAST_GOOD_KEY, String(keyIndex)); } catch { /* private mode */ }
};

// ── What the call layer knows ───────────────────────────────────────────────────────────────────────
// Shared by every call, and only FACTS learnt from Google's answers: which models are retired, which keys are
// dead, which key rests from which model and until when, which model is busy for a moment. Never a "current
// model" that one call moves under the others — that was the 2026-10-10 bug (see callWithFallback).

/** The models, best first — `utils/geminiModels.GEMINI_MODELS` (each answered live on 2026-10-10). */
const MODEL_LIST = GEMINI_MODELS;

/**
 * Models Google has shut down (a 404 "This model models/x is no longer available"), and when each was found —
 * kept in this browser for a week, so no call, on this page load or the next, asks one again. Until 2026-10-10
 * this lived only in memory, and the list still held gemini-2.0-flash and gemini-2.0-flash-lite (shut down on
 * 1 June 2026): every page load asked both again. A saved record that covers EVERY model is not trusted — that
 * can only be a misreading, and it would stop all generation in this browser for a week.
 */
const RETIRED_MODELS_STORAGE = 'dts.gemini.retiredModels';
const RETIRED_FOR_MS = 7 * 24 * 3600 * 1000;
const retiredModels = new Map<string, number>();
try {
  const saved = JSON.parse(globalThis.localStorage?.getItem(RETIRED_MODELS_STORAGE) || 'null');
  const fresh = Object.entries(saved ?? {}).filter(([, at]) => typeof at === 'number' && Date.now() - at < RETIRED_FOR_MS) as [string, number][];
  if (!MODEL_LIST.every(m => fresh.some(([model]) => model === m))) for (const [model, at] of fresh) retiredModels.set(model, at);
} catch { /* no storage, or nothing saved */ }
const retireModel = (model: string) => {
  retiredModels.set(model, Date.now());
  try { globalThis.localStorage?.setItem(RETIRED_MODELS_STORAGE, JSON.stringify(Object.fromEntries(retiredModels))); } catch { /* private mode */ }
};

/**
 * Models unavailable on ONE key, as "keyIndex|model".
 *
 * A 404 used to kill the model for the whole session and every key. But a 404 is often about the key,
 * not the model: Google stopped offering gemini-2.5-flash "to new users", so a key from a newer project
 * gets 404 while every older key still serves it. In live testing key 2 was one of those — its single
 * 404 removed gemini-2.5-flash for all 30 keys, and every generation, script, frame and video prompt
 * then ran on the lite models instead. A "not available to new users" 404 now puts the model away for that
 * key only; a 404 that names the model and says nothing of new users means Google retired the model itself
 * (`retiredModels`).
 */
const deadModelKeys = new Set<string>();
const modelKeyId = (keyIndex: number, model: string) => `${keyIndex}|${model}`;

/**
 * Keys that can never answer — invalid, expired, or "reported as leaked" by Google (live on 2026-10-10: keys 1,
 * 12 and 18 invalid; 13, 16 and 23–28 leaked). Every page load used to start on key 1 (invalid) and then key 2
 * (no gemini-2.5-flash for new projects), so the first call of every session failed twice. Remembered, they are
 * skipped.
 */
const deadKeys = new Set<number>();

/**
 * How long a key rests from a MODEL after a 429, as "keyIndex|model" → until when (ms).
 *
 * Google's free tier counts requests per project PER MODEL (~20 a day on each Flash model, a few a minute). This
 * used to be one rest per KEY, so a key that had used up gemini-2.5-flash for the day was also kept off every
 * other model it could still serve. Now only the pair rests: for the seconds Google asks ("retry in 41s"), or —
 * when the day's requests are gone — until they come back at midnight Pacific time (`restAfter`).
 */
const restingUntil = new Map<string, number>();
/** A key Google refused (401 / 403) for a model, the key otherwise alive, is left alone this long. */
const REFUSED_REST_MS = 30 * 60 * 1000;

/**
 * Models whose free requests look used up for the day on every key: after DAY_GONE_AFTER keys in a row said so,
 * with no answer from the model in between, it is asked only when no other model can answer — once per call at
 * most — until the daily reset, or until it answers again. Requests are spread evenly over the keys, so their
 * daily limits run out within minutes of each other; without this, the first call to meet a used-up model asked
 * every remaining key in turn (up to nineteen failed round trips) before trying the next model, and on a day when
 * EVERY model was used up a call made over a hundred failed requests before it could say so.
 */
const DAY_GONE_AFTER = 3;
const LAST_RESORT_TRIES = 1;
const dailyMisses = new Map<string, number>();
const dayGoneUntil = new Map<string, number>();

/**
 * Dead keys, keys lacking a model, pairs resting for the DAY and models used up for the day are remembered in
 * this browser under a fingerprint of the key set — never the keys — so a new session does not spend its first
 * calls rediscovering them (each costs a failed round trip), and a new set of keys starts clean.
 */
const DEAD_KEYS_STORAGE = 'dts.gemini.deadKeys';
const keySetFingerprint = (() => {
  let h = 2166136261;
  for (const k of API_KEYS) for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
})();
/** Only rests this long are worth remembering across a reload — a day's limit, not a minute's. */
const REMEMBERED_REST_MS = 10 * 60 * 1000;
try {
  const saved = JSON.parse(globalThis.localStorage?.getItem(DEAD_KEYS_STORAGE) || 'null');
  if (saved?.fingerprint === keySetFingerprint && Date.now() - saved.at < 24 * 3600 * 1000 && Array.isArray(saved.keys)) {
    for (const k of saved.keys) if (Number.isInteger(k) && k >= 0 && k < API_KEYS.length) deadKeys.add(k);
    // …and the keys that cannot serve a particular model ("no longer available to new users").
    if (Array.isArray(saved.modelKeys)) for (const id of saved.modelKeys) if (typeof id === 'string') deadModelKeys.add(id);
  }
  // A rest carries its own end, so it is kept whatever the record's age — and so does a day's "used up".
  if (saved?.fingerprint === keySetFingerprint) {
    for (const [id, until] of Object.entries(saved.resting ?? {})) if (typeof until === 'number' && until > Date.now()) restingUntil.set(id, until);
    for (const [model, until] of Object.entries(saved.dayGone ?? {})) if (typeof until === 'number' && until > Date.now()) dayGoneUntil.set(model, until);
  }
} catch { /* no storage, or nothing saved */ }
const saveKeyHealth = () => {
  const now = Date.now();
  const resting = Object.fromEntries([...restingUntil].filter(([, until]) => until - now >= REMEMBERED_REST_MS));
  const dayGone = Object.fromEntries([...dayGoneUntil].filter(([, until]) => until > now));
  try {
    globalThis.localStorage?.setItem(DEAD_KEYS_STORAGE, JSON.stringify({
      fingerprint: keySetFingerprint, at: now, keys: [...deadKeys], modelKeys: [...deadModelKeys], resting, dayGone,
    }));
  } catch { /* private mode */ }
};

/**
 * Models answering "high demand" / 5xx, until when (ms). Every call skips one for half a minute, then comes back
 * to it. The old rotation moved ONE shared "current model" pointer instead, so a single busy answer moved every
 * later call of the session down the list for good — off gemini-2.5-flash onto a lite model, which reads like a
 * prompt problem in the scripts and is not one.
 */
const coolingUntil = new Map<string, number>();
const BUSY_COOL_MS = 30 * 1000;

/** Models that refused the thinking setting this layer added (a 400) — asked without one from then on. */
const plainThinking = new Set<string>();

/**
 * How long a call may THINK before it answers.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────────────────────────
 * Measured on a live 4-clip run (2026-09-29): 129 seconds, 13 calls, and 20,693 "thinking" tokens
 * against 6,736 tokens of actual output. gemini-2.5-flash thinks by default, as long as it likes, on
 * every call — 2,000–2,800 tokens before writing a 150-word answer — and that is what made each call
 * take 10–16 seconds. Most of these calls are extraction, formatting or a directed edit, where the
 * thinking buys nothing. So each call says how hard it needs to think:
 *   fast      — no thinking: reading files, formatting, splitting, B-roll and overlay prompts;
 *   standard  — a short think: repairs, the core message, the scene plan, frames, the Veo director;
 *   deep      — a real think, still bounded: writing the script, reviewing it, judging it.
 * A call that says nothing keeps the model's own default, as before. What each model takes — a token budget on
 * gemini-2.5-flash, a level on the Gemini 3 Flash models (2026-10-10), nothing on the lite models — is
 * `utils/geminiModels.thinkingFor`.
 */
export type { Effort };

/**
 * The client, with this call's thinking setting put into every request it makes (a request's own setting wins),
 * and the signal that cancels a request past its limit (2026-10-23 — the browser drops the open connection).
 */
const withThinking = (ai: GoogleGenAI, thinking: GeminiThinking | undefined, signal?: AbortSignal): GoogleGenAI => {
  if (!thinking && !signal) return ai;
  const models = ai.models;
  const generateContent = models.generateContent.bind(models);
  const bounded = Object.create(models);
  bounded.generateContent = (params: Parameters<typeof models.generateContent>[0]) => generateContent({
    ...params,
    config: {
      ...params.config,
      // The SDK types the level as its own enum; the API takes these same strings.
      ...(thinking ? { thinkingConfig: params.config?.thinkingConfig ?? (thinking as unknown as ThinkingConfig) } : {}),
      ...(signal && !params.config?.abortSignal ? { abortSignal: signal } : {}),
    },
  });
  return new Proxy(ai, { get: (target, prop, receiver) => (prop === 'models' ? bounded : Reflect.get(target, prop, receiver)) });
};

/**
 * One request, given at most `limitMs` to answer (utils/geminiModels REQUEST_LIMIT_MS — a live request once hung for
 * 250 s). Past it the request is cancelled and GeminiRequestTimeout is thrown, which the call layer reads as a busy model.
 */
const withinLimit = async <T>(model: string, limitMs: number, request: (signal?: AbortSignal) => Promise<T>): Promise<T> => {
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
  // The browser's timer (an id) and Node's (an object, under vite-node) — both are cleared the same way.
  let timer: ReturnType<typeof globalThis.setTimeout> | number | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = globalThis.setTimeout(() => {
      controller?.abort();
      reject(new GeminiRequestTimeout(model, limitMs));
    }, limitMs, REQUEST_LIMIT_TIMER);
  });
  try {
    return await Promise.race([request(controller?.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
};

/** What one call has done so far — what it may not do again. */
interface CallState {
  /** Models this request cannot use ("… is not supported for this model"). */
  skipModels: Set<string>;
  /** How often this call has asked each model that is used up for the day (`LAST_RESORT_TRIES`). */
  lastResortAsked: Map<string, number>;
}

const isDayGone = (model: string, now: number) => (dayGoneUntil.get(model) ?? 0) > now;
/** A model this call may still consider: live, not excluded, and — if used up for the day — not yet tried as a last resort. */
const mayAsk = (call: CallState, model: string, now: number) =>
  !retiredModels.has(model) && !call.skipModels.has(model)
  && !(isDayGone(model, now) && (call.lastResortAsked.get(model) ?? 0) >= LAST_RESORT_TRIES);

/**
 * The route for a call's next request: the FIRST model in order that is live, not busy and not excluded for this
 * request, with the next key after the round-robin pointer that can ask it. A model used up for the day comes
 * last (`dayGoneUntil`).
 *
 * Every call — and every retry — starts again from the top of the list, so the best model that can answer now
 * always does. Each request takes the NEXT key, not the one the last call used: with a few requests a minute per
 * key, one key carrying a whole run meant a 429 every few calls; spread across the keys, a run's fifteen-odd calls
 * never meet the limit, and the daily quota is used evenly.
 */
const routeNow = (call: CallState, now: number): { model: string; key: number } | null => {
  for (const lastResort of [false, true]) {
    for (const model of MODEL_LIST) {
      if (!mayAsk(call, model, now) || (coolingUntil.get(model) ?? 0) > now) continue;
      if (isDayGone(model, now) !== lastResort) continue;
      for (let step = 1; step <= API_KEYS.length; step++) {
        const key = (currentKeyIndex + step) % API_KEYS.length;
        if (!deadKeys.has(key) && !deadModelKeys.has(modelKeyId(key, model)) && (restingUntil.get(modelKeyId(key, model)) ?? 0) <= now) {
          return { model, key };
        }
      }
    }
  }
  return null;
};

/**
 * When nothing can be asked this second: the route that frees up FIRST (a rest or a busy spell ending), the
 * better model winning a tie — or null when no live model has a working key left at all.
 */
const firstFreeRoute = (call: CallState, now: number): { model: string; key: number; at: number } | null => {
  let first: { model: string; key: number; at: number } | null = null;
  for (const model of MODEL_LIST) {
    if (!mayAsk(call, model, now)) continue;
    for (let step = 1; step <= API_KEYS.length; step++) {
      const key = (currentKeyIndex + step) % API_KEYS.length;
      if (deadKeys.has(key) || deadModelKeys.has(modelKeyId(key, model))) continue;
      const at = Math.max(restingUntil.get(modelKeyId(key, model)) ?? 0, coolingUntil.get(model) ?? 0);
      if (!first || at < first.at) first = { model, key, at };
    }
  }
  return first;
};

/** What one failed request teaches every call. */
const learnFrom = (info: GeminiErrorInfo, model: string, key: number) => {
  const pair = modelKeyId(key, model);
  const now = Date.now();
  switch (info.kind) {
    case 'retired':
      console.warn(`Gemini: Google has retired ${model}${info.successor ? ` (it suggests ${info.successor})` : ''} — it will not be asked again.`);
      retireModel(model);
      return;
    case 'not_for_key':
      console.warn(`Gemini: ${model} is not offered to API key ${key + 1}'s project — that key will not ask it again.`);
      deadModelKeys.add(pair);
      saveKeyHealth();
      return;
    case 'dead_key':
      console.warn(`Gemini: API key ${key + 1} no longer works (${info.message.slice(0, 90)}) — it will not be asked again.`);
      deadKeys.add(key);
      saveKeyHealth();
      return;
    case 'rate_limited':
    case 'refused': {
      const rest = info.kind === 'refused' ? REFUSED_REST_MS : restAfter(info, now);
      restingUntil.set(pair, now + rest);
      const why = info.kind === 'refused' ? `was refused ${model} (${info.status})` : `is at its ${info.daily ? 'daily' : 'per-minute'} limit for ${model}`;
      console.warn(`Gemini: API key ${key + 1} ${why} — resting that pair ${describeRest(rest, now)}.`);
      if (info.daily) {
        const misses = (dailyMisses.get(model) ?? 0) + 1;
        dailyMisses.set(model, misses);
        if (misses >= DAY_GONE_AFTER && !((dayGoneUntil.get(model) ?? 0) > now)) {
          dayGoneUntil.set(model, nextQuotaReset(now));
          console.warn(`Gemini: ${model} looks used up for the day — other models are asked first until the daily reset.`);
        }
      }
      if (rest >= REMEMBERED_REST_MS) saveKeyHealth();
      return;
    }
    case 'busy':
      console.warn(`Gemini: ${model} is busy (${info.status ?? 'unavailable'}) — the next model answers for ${BUSY_COOL_MS / 1000}s.`);
      coolingUntil.set(model, now + BUSY_COOL_MS);
      return;
    case 'thinking_unsupported':
      console.warn(`Gemini: ${model} refused the thinking setting (${info.message.slice(0, 90)}) — asking it without one.`);
      plainThinking.add(model);
      return;
    case 'model_cannot':
      console.warn(`Gemini: ${model} cannot take this request (${info.message.slice(0, 90)}) — the next model is asked.`);
      return;
    case 'network':
      console.warn(`Gemini: the request did not reach Google (${info.message.slice(0, 90)}).`);
      return;
  }
};

/**
 * A model that answers is not used up; and the console says when the answering model changes — a fallback
 * model writes differently, and that should never be mistaken for a prompt problem.
 */
let lastAnswered = '';
const noteAnswered = (model: string) => {
  dailyMisses.delete(model);
  if (dayGoneUntil.delete(model)) saveKeyHealth();
  if (model !== lastAnswered && (lastAnswered || model !== MODEL_LIST[0])) {
    console.info(`Gemini: answered by ${model}${model === MODEL_LIST[0] ? '' : ` (${MODEL_LIST[0]} cannot answer right now)`}.`);
  }
  lastAnswered = model;
};

/** How long one call may wait, in all, for a per-minute limit or a busy model to free up — rather than fail. */
const MAX_WAIT_MS = 75 * 1000;

/**
 * Every Gemini call in the app: the best model that can answer now, on the next key that can ask it.
 *
 * ── Why it was rewritten (2026-10-10) ───────────────────────────────────────────────────────────────
 * The owner saw Google's raw 404 for gemini-2.0-flash-lite on the screen, and runs that sometimes did not
 * finish. The old loop shared ONE "current model" pointer and ONE "current key" between the parallel calls of a
 * run; each call counted the keys and models it had tried while the others moved both, so on a busy free-tier day
 * a call decided every key and model had failed and gave up — with live models never asked — and showed Google's
 * last error as raw JSON (reproduced in src/test/geminiModelFallback.test.ts: 1 of 8 parallel calls failed that
 * way). Now the shared state holds only facts, and each request picks its own route from them (`routeNow`).
 *
 * Each failed request is read once (`utils/geminiModels.readGeminiError`) and teaches every call (`learnFrom`):
 *   retired              → the model is never asked again (in this browser, for a week);
 *   not_for_key          → that key never asks that model again;
 *   dead_key             → the key is never asked again;
 *   rate_limited/refused → that key rests from that model (Google's delay, or until the daily reset);
 *   busy                 → the model is skipped by every call for 30 seconds;
 *   thinking_unsupported → the same model again, without the thinking setting;
 *   model_cannot         → the next model, for this request;
 *   network              → once more on another key after a moment, then a clear message;
 *   fatal                → thrown at once: the request itself is wrong. An error the call's own code threw (a
 *                          reply it could not read) passes through unchanged; Google's is given in its words.
 * When nothing can answer this second, the call waits for the first route to free up if that is soon (a
 * per-minute limit, a busy spell), and otherwise stops with a sentence a member can act on
 * (`utils/geminiModels.geminiUnavailable` — the daily limit and when it resets, keys to replace, Google busy),
 * never Google's JSON. A call always asks Google at least once, so what this browser remembers can never fail a
 * call on its own.
 */
const callWithFallback = async <T>(
  apiCall: (ai: GoogleGenAI, model: string) => Promise<T>,
  options: number | {
    effort?: Effort;
    maxRetries?: number;
    /** This call's own per-request limit — for an answer far longer than its effort's (the frame prompts). */
    requestLimitMs?: number;
  } = {}
): Promise<T> => {
  if (API_KEYS.length === 0) {
    throw new Error("No API keys configured. Please set API_KEY_1, API_KEY_2, etc. in your environment.");
  }
  const { effort, maxRetries = API_KEYS.length * MODEL_LIST.length + 3, requestLimitMs } =
    typeof options === 'number' ? { maxRetries: options } : options;
  const limitMs = requestLimitFor(effort, requestLimitMs);
  const state: CallState = { skipModels: new Set(), lastResortAsked: new Map() };
  /** What Google answered, for the sentence a member sees if nothing can answer. */
  const answers: GeminiErrorInfo[] = [];
  let asked = 0;
  let waited = 0;
  let networkFailures = 0;
  let timeouts = 0;

  while (asked < maxRetries) {
    const now = Date.now();
    let route = routeNow(state, now);
    if (!route) {
      const free = firstFreeRoute(state, now);
      if (!free) break;
      const wait = free.at - now;
      // A call always asks Google at least once: what this browser remembers can never fail a call on its own.
      if (asked === 0 || wait <= 0) route = free;
      else if (waited + wait <= MAX_WAIT_MS) {
        console.warn(`Gemini: nothing can answer this second — waiting ${describeRest(wait, now)} for ${free.model}.`);
        await new Promise(r => setTimeout(r, wait));
        waited += wait;
        continue;
      } else break;
    }
    const { model, key } = route;
    currentKeyIndex = key;
    asked++;
    if (isDayGone(model, now)) state.lastResortAsked.set(model, (state.lastResortAsked.get(model) ?? 0) + 1);
    const thinking = plainThinking.has(model) ? undefined : thinkingFor(model, effort);
    try {
      const result = await withinLimit(model, limitMs, signal => apiCall(withThinking(new GoogleGenAI({ apiKey: API_KEYS[key] }), thinking, signal), model));
      rememberGoodKey(key);
      noteAnswered(model);
      return result;
    } catch (error: any) {
      const info = readGeminiError(error, model);
      if (error instanceof GeminiRequestTimeout) {
        console.warn(`Gemini: ${error.message} — asking the next model.`);
        // This call does not ask that model again; three slow models in a row = Google is overloaded right now.
        state.skipModels.add(model);
        if (++timeouts >= MAX_REQUEST_TIMEOUTS) {
          answers.push(info);
          learnFrom(info, model, key);
          break;
        }
      }
      if (info.kind === 'fatal' || (info.kind === 'thinking_unsupported' && !thinking)) {
        throw info.status === undefined
          ? error
          : Object.assign(new Error(`Gemini could not process this request: ${info.message}`), { status: info.status, cause: error });
      }
      answers.push(info);
      learnFrom(info, model, key);
      if (info.kind === 'model_cannot') state.skipModels.add(model);
      if (info.kind === 'network') {
        if (++networkFailures >= 2) break;
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  }

  const failure = geminiUnavailable({
    errors: answers,
    workingKeys: API_KEYS.length - deadKeys.size,
    totalKeys: API_KEYS.length,
    liveModels: MODEL_LIST.filter(m => !retiredModels.has(m)).length,
    models: MODEL_LIST,
    now: Date.now(),
  });
  console.error(`Gemini: ${failure.message}`, answers);
  throw failure;
};

/**
 * The key + model rotation used by every Gemini call in the app.
 *
 * Exported so other services share this rotation instead of reimplementing it. The
 * cinematic ads service used to pin `gemini-2.5-flash` with key rotation but no model
 * fallback, which meant every one of its steps failed outright on an API key whose
 * project cannot serve that model — the exact case the notes above describe.
 */
export const callGeminiWithFallback = callWithFallback;
/** How many keys this deployment has: with none, a run stops before its first call. */
export const geminiKeyCount = API_KEYS.length;
