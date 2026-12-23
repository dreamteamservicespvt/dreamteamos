import { vi } from "vitest";
import type { LineSocket } from "@/services/nidhi/live";
import { Nidhi, type NidhiBook, type NidhiDeps, type Picture } from "@/services/nidhi/nidhi";
import { NidhiOut } from "@/services/nidhi/api";
import type { Said, TalkKey, Turn } from "@/utils/nidhiBrain";
import { buildLedger, type MoneyAccount, type Transfer } from "@/utils/moneyAccounts";
import { categoriesByUse, categoryOfParty, type MoneyEntry } from "@/utils/moneyBook";
import { saveOf, type Draft } from "@/utils/nidhiDrafts";
import type { EntryRef } from "@/services/moneyBook";
import type { Spoken } from "@/services/nidhi/kept";
import { PIECE } from "@/utils/pcm";

/** A made-up line to Google, a made-up book and a made-up microphone, for the tests of Nidhi's conversation (`nidhiTalk`, `nidhiSaving`). */

export const today = "2026-12-23";
export const flush = async (n = 12) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

// ── A line that is not one ──
export class Line implements LineSocket {
  static all: Line[] = [];
  static get last(): Line { return Line.all[Line.all.length - 1]; }
  readyState = 0; sent: Record<string, any>[] = []; closed = false; // eslint-disable-line @typescript-eslint/no-explicit-any
  onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  constructor(readonly url: string) { Line.all.push(this); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen(); }
  get(message: object) { this.onmessage({ data: JSON.stringify(message) }); }
  ready() { this.open(); this.get({ setupComplete: {} }); }
  drop() { this.readyState = 3; this.onclose({ code: 1006 }); }
  /** One turn of hers. */
  says(heard: string, said: string) { this.get({ serverContent: { ...(heard ? { inputTranscription: { text: heard } } : {}) } }); this.get({ serverContent: { outputTranscription: { text: said }, modelTurn: { parts: [{ inlineData: { data: "AAAA" } }] } } }); this.get({ serverContent: { turnComplete: true } }); }
}
export const keyOf = (n: number): TalkKey => ({ token: `auth_tokens/t${n}`, ref: `r${n}`, openBy: Date.now() + 600_000, endsAt: Date.now() + 2_400_000 });
export const loud = (level = 9000) => Int16Array.from({ length: PIECE }, (_, i) => (i % 2 ? level : -level));
export const quiet = () => new Int16Array(PIECE);

// ── A book that is not one ──
const account = (id: string, name: string, kind: MoneyAccount["kind"], openingBalance: number): MoneyAccount => ({ id, name, kind, openingBalance, openingDate: "2026-12-10", salesLand: id === "dts", archived: false, order: 1 });
export function world(over: Partial<NidhiDeps> = {}) {
  const accounts = [account("dts", "DTS", "bank", 100_000), account("cash", "Cash", "cash", 12_150)];
  const entries: MoneyEntry[] = [{ id: "e0", kind: "expense", date: "2026-12-20", amount: 84_200, category: "Ads spend", description: "Meta ads", accountId: "dts", createdAtSec: 1 }];
  const transfers: Transfer[] = [];
  let ids = 0;
  const w = {
    saved: [] as Draft[], attached: [] as { refs: EntryRef[]; voice?: { data: Uint8Array; spoken: Spoken }; picture?: Picture }[], reminded: [] as string[], online: true, refuse: false,
    /** What she writes back, in order; a promise = it takes its time. */
    answers: [] as (Said | Error | Promise<Said>)[], asked: [] as Turn[][], pieces: null as null | ((p: Int16Array) => void), sounding: false, played: 0, stopped: 0, ducked: [] as boolean[], micOpen: 0, micFails: "" as string, keyFails: false,
    voiceChange: (_on: boolean) => {},
    /** The book takes its time with a saving until this is over. */
    slow: null as Promise<void> | null,
    undone: [] as EntryRef[],
    /** The day the book thinks it is. */
    day: today,
    nidhi: null as unknown as Nidhi,
  };
  const book = (): NidhiBook => {
    const ledger = buildLedger({ entries, transfers, leads: [], payroll: [], accounts });
    return {
      today: w.day, accounts, ledger, nameOf: (id) => accounts.find((a) => a.id === id)?.name ?? "No account", categories: (k) => categoriesByUse(entries, k), categoryOf: (k, p) => categoryOfParty(entries, k, p), usualAccount: () => "dts",
      brief: { today: w.day, name: "Srinu", accounts: accounts.map(({ name, kind }) => ({ name, kind })), usual: {}, expenseCategories: [], incomeCategories: [], habits: [], month: { from: "2026-12-10", to: "2027-01-09" } },
      online: w.online,
      save: async (drafts) => {
        if (w.slow) await w.slow;
        if (w.refuse) throw Object.assign(new Error("Missing permissions"), { code: "permission-denied" });
        const refs = drafts.map((d): EntryRef => {
          const id = `n${++ids}`, s = saveOf(d);
          if (s.type === "transfer") transfers.push({ id, ...s.input, createdAtSec: 9 }); else entries.push({ id, ...s.input, createdAtSec: 9 });
          return { kind: d.kind, id };
        });
        w.saved.push(...drafts);
        return { refs, kept: !w.online };
      },
      undo: async (refs) => { w.undone.push(...refs); for (const r of refs) { const at = entries.findIndex((e) => e.id === r.id); if (at >= 0) entries.splice(at, 1); } },
      attach: (refs, what) => { w.attached.push({ refs, ...what }); },
      remind: async (what, date) => { w.reminded.push(`${date} ${what}`); },
    };
  };
  let keys = 0;
  w.nidhi = new Nidhi({
    book, answer: async (_b, turns) => { w.asked.push(structuredClone(turns)); const a = w.answers.shift(); if (!a) throw new Error("no answer was made up"); if (a instanceof Error) throw a; return await a; },
    key: async () => { if (w.keyFails) throw new NidhiOut("busy"); return keyOf(++keys); },
    wake: () => ({}) as AudioContext,
    mic: (onPiece) => ({ open: async () => { if (w.micFails) throw Object.assign(new Error(), { why: w.micFails }); w.micOpen++; w.pieces = onPiece; }, close: () => { w.pieces = null; } }),
    voice: (_c, onChange) => { w.voiceChange = (on) => { w.sounding = on; onChange(on); }; return { sounding: () => w.sounding, push: () => { w.played++; }, file: async () => {}, stop: () => { w.stopped++; w.voiceChange(false); }, duck: (on) => { w.ducked.push(on); }, level: () => 0, close: () => {} }; },
    hello: async () => null, voiceId: () => "te-in-csagent-5", micKnown: () => true, Socket: Line, ...over,
  });
  return w;
}
export const says = (text: string): Said => ({ model: "gemini-3.5-flash-lite", parts: [{ text }] });
export const calls = (name: string, args: object, text = ""): Said => ({ model: "gemini-3.5-flash-lite", parts: [...(text ? [{ text }] : []), { functionCall: { name, args: args as Record<string, unknown> } }] });
export const tea = { entries: [{ type: "expense", amount: 350, what_for: "Tea", category: "Food & refreshments", paid_by: "cash" }] };
export const texts = (n: Nidhi) => n.get().items.map((i) => (i.who === "card" ? `card:${i.card.type}` : i.who === "saved" ? `saved:${i.lines.map((l) => l.what).join()}${i.undone ? ":undone" : ""}` : i.who === "dropped" ? `dropped:${i.drafts.map((d) => d.description).join()}` : `${i.who}:${i.text}`));
export const settle = async () => { await flush(); await vi.advanceTimersByTimeAsync(80); await flush(); };


/** A talk, with the line open. */
export const begin = async (w: ReturnType<typeof world>): Promise<Line> => { w.nidhi.talk(); await flush(); Line.last.ready(); await flush(); return Line.last; };
export const speak = (w: ReturnType<typeof world>, n = 20): void => { for (let i = 0; i < n; i++) w.pieces?.(loud()); };
export const hush = (w: ReturnType<typeof world>, n = 40): void => { for (let i = 0; i < n; i++) w.pieces?.(quiet()); };
/** She uses one of her hands on the open line; what the app answers her. */
let hands = 0;
export const hand = async (line: Line, name: string, args: object = {}): Promise<Record<string, any>> => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const id = `h${++hands}`;
  line.get({ toolCall: { functionCalls: [{ id, name, args }] } });
  for (let i = 0; i < 30; i++) {
    await flush();
    const got = line.sent.flatMap((m) => m.toolResponse?.functionResponses ?? []).find((r: { id: string }) => r.id === id);
    if (got) return got.response;
    await vi.advanceTimersByTimeAsync(60);
  }
  throw new Error(`${name} was not answered`);
};
/** Something that is over when the test says so. */
export const later = <T = void,>(): { done: (v: T) => void; job: Promise<T> } => { let done!: (v: T) => void; const job = new Promise<T>((r) => { done = r; }); return { done, job }; };
