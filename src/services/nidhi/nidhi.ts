import { inCalendar, whyNotSaved } from "@/utils/moneyBook";
import { accountFigures } from "@/utils/moneyAccounts";
import type { EntryRef } from "@/services/moneyBook";
import { NidhiOut, type NidhiTrouble } from "@/services/nidhi/api";
import { LiveTalk, MOST_HELD, appNote, type LiveDeps, type LiveEvents, type TurnDone } from "@/services/nidhi/live";
import type { Spoken } from "@/services/nidhi/kept";
import { Recorder, SPEECH, pictureOf, recordingOf, sourceOf, together, type Picture, type Source } from "@/services/nidhi/source";
import type { NidhiBrief } from "@/utils/nidhi";
import type { Part, Said, TalkKey, Turn } from "@/utils/nidhiBrain";
import { looksLikeBankMessage } from "@/utils/bankMessage";
import { asksDetails, draftOfWords, lookupOfWords } from "@/utils/nidhiAtHand";
import { asksMove, feelingsOfHeard } from "@/utils/nidhiFeelings";
import { LOAN_NAME } from "@/utils/moneyLent";
import { agrees, claimsSaved, draftProblem, keptDrafts, loanOfDraft, lookedUp, matchDrafts, missingIn, namesDropping, namesSaving, onlyEveryday, plainNo, readDrafts, sameDraft, saysSave, soundsSaved, yesOrNo, type Draft, type DraftBook } from "@/utils/nidhiDrafts";
import { findEntries, lookUp, type AnswerCard, type LookBook } from "@/utils/nidhiLookup";
import { askedToSave, numbersOf, saidAlone, saidDeaf, saidDrafts, saidDropped, saidReminder, saidSaved, saidTrouble, saidUndone, saidUnheard, saysNew, strangeFigures, type SavedLine } from "@/utils/nidhiWords";
import { EchoGate, MIC_RATE, PIECE, loudness, toBase64 } from "@/utils/pcm";
import type { Levels } from "@/services/nidhi/sound";
import { saysBye, saysStop } from "@/utils/nidhiStop";
import { hasTelugu, tenglish } from "@/utils/tenglish";

/**
 * ── Nidhi on the device: the talk, what is typed, the drafts, the saving (2026-12-23) ──
 *
 * One object for as long as the page is open; the screen (`components/money/nidhi`) only draws its `state` and calls its methods. It knows neither
 * React nor Firestore: the page gives it the book (`NidhiBook`), and the tests a made-up one.
 *
 * The three ways in are one conversation:
 *   talk      the line to Google is open, she hears and speaks (`LiveTalk`);
 *   typed     words and pictures go to our server, she writes back (`answer`), one message after the other;
 *   note      the line cannot be opened (keys used up, a poor connection): what was said is sent as one recording and she writes back.
 * And when nobody at Google can be reached at all, a plain sentence ("petrol 500 cash") is read by the app itself (`draftOfWords`).
 *
 * ── Who saves ──
 * Only `write()` writes, and of the drafts only what is on the screen. She asks for it with a tool, and gets it when the person has seen the drafts and
 * agreed (`saveByHer`); a tap on Save asks for it; a typed yes to her question is carried out by the app itself (`plainly`); and when somebody clearly
 * said yes and she only SPOKE of saving, the app does it (`guard`). Whatever she says, the card shows what is true.
 *
 * ── What belongs to what ──
 * Everything said, typed or shown is an `Exchange` that ends with her answer. A draft remembers the recordings and photos it was made from (`made`), by
 * its own number and not by its place in the list; what led to no entry goes with none (`source.ts`).
 */

export type { Picture } from "@/services/nidhi/source";
/** "Stop" was heard: so long it waits whether it was only the beginning of a sentence. */
const STOP_MS = 700;
/** Called by her name: so long she waits whether more is said. */
const DETAILS_OPEN = "Mee details open chesa.";
const CALLED_MS = 700;
/** By her name; `answered`: the Android app has said "yes" already, in her voice. */
export type Called = boolean | "answered";

export type Mood = "idle" | "hello" | "listen" | "think" | "talk" | "lively" | "happy" | "caring";

export type Item = { id: number } & (
  | { who: "me"; text: string; picture?: string; spoken?: boolean }
  | { who: "her"; text: string; spoken?: boolean; /** Holds a figure the book did not give her. */ guess?: boolean }
  | { who: "card"; card: AnswerCard }
  | { who: "saved"; lines: SavedLine[]; refs: EntryRef[]; /** No internet: on this phone so far. */ kept?: boolean; undone?: boolean; /** What the one account it touched holds now. */ now?: { account: string; balance: number } }
  /** Taken off the screen unsaved; one tap brings it back. */
  | { who: "dropped"; drafts: Draft[] }
  | { who: "note"; text: string; /** It can be tried again as it was. */ again?: boolean; /** The mic is not allowed: how to allow it. */ mic?: boolean; /** The form still works. */ form?: boolean; /** The same trouble came again: only its button is left here. */ brief?: boolean; /** The mic went off as it should: nothing is wrong. */ calm?: boolean }
);
type NewItem = Item extends infer I ? (I extends { id: number } ? Omit<I, "id"> : never) : never;

export interface NidhiState {
  items: Item[];
  /** Understood, on the screen, not saved. */
  drafts: Draft[];
  saving: boolean;
  /** She is thinking about something typed or shown. */
  busy: boolean;
  line: "off" | "opening" | "on" | "again";
  mic: "off" | "on" | "muted" | "note";
  /** Her voice is heard. */
  speaking: boolean;
  /** The person is speaking. */
  hearing: boolean;
  mood: Mood;
}

/** What they came for is done: something was saved, nothing waits, and nobody has said or asked anything since. */
export function allDone(s: NidhiState): boolean {
  if (s.drafts.length > 0 || s.busy || s.saving) return false;
  const at = s.items.map((i) => i.who === "saved" && !i.undone).lastIndexOf(true);
  return at >= 0 && s.items.slice(at + 1).every((i) => i.who === "her");
}

export interface NidhiBook extends LookBook, DraftBook {
  brief: NidhiBrief;
  online: boolean;
  /** Writes them, all or none; `kept`: without internet, on this phone. Throws when the book refuses. */
  save(drafts: Draft[]): Promise<{ refs: EntryRef[]; kept: boolean }>;
  undo(refs: EntryRef[]): Promise<void>;
  /** The recording and the picture these entries were made from. */
  attach(refs: EntryRef[], what: { voice?: { data: Uint8Array; spoken: Spoken }; picture?: Picture }): void;
  remind(what: string, date: string): Promise<void>;
  /** "My details" on the screen; absent where the page has none (inside DTS-OS). She is given nothing out of it. */
  openDetails?(): void;
  /** A bank's message, with its account and its names: the page reads it, and Google never gets it. */
  openMessage?(text: string): void;
}

interface MicLike { open(ctx: AudioContext): Promise<void>; close(): void }
interface VoiceLike { sounding(after?: number): boolean; push(pcm: Int16Array): void; file(data: ArrayBuffer): Promise<void>; stop(): void; duck(on: boolean): void; level(): number; close(): void }
export interface NidhiDeps {
  book: () => NidhiBook;
  answer: (brief: NidhiBrief, turns: Turn[], from?: string) => Promise<Said>;
  key: (brief: NidhiBrief, voice: string, skip: string[]) => Promise<TalkKey>;
  /** Keys Google refused lately, kept on this phone (`LiveDeps.refused`). */
  refused?: LiveDeps["refused"];
  wake: () => AudioContext | null;
  /** `onEnd`: the phone took the microphone away. */
  mic: (onPiece: (p: Int16Array) => void, onEnd: () => void) => MicLike;
  voice: (ctx: AudioContext, onChange: (on: boolean) => void) => VoiceLike;
  /** Her hello, recorded beforehand; null when there is none. */
  hello: (voice: string) => Promise<ArrayBuffer | null>;
  voiceId: () => string;
  /** Allowed before on this device: then the line is opened at the tap, without waiting for the answer. */
  micKnown: () => boolean;
  /** Asked to be without her voice (an office, a bus): she is read and not heard. */
  quiet?: () => boolean;
  /** A line is open or not: the screen stays on, the app does not take a new version. */
  onLine?: (on: boolean) => void;
  /** The talk ended by itself, and there is nothing left to do here. */
  onOver?: () => void;
  Socket?: LiveDeps["Socket"];
  now?: () => number;
}

/** What one of her tools answered. `tell`: to her. `words`: what the app can say itself; undefined = she has to put it into words. */
interface Answer { tell: Record<string, unknown>; words?: string }

/** Once back and forth: what the person said, typed or showed, until she has answered it. */
interface Exchange {
  /** The person's own words in it, as they were written or heard. */
  words: string;
  /** A picture without a word: nobody asked for anything to be done. */
  mute: boolean;
  tools: string[];
  /** Something in the book or on the screen was changed by her: it is not asked for a second time. */
  changed: boolean;
  saved: boolean;
  /** Before it she had asked whether to save what is on the screen. */
  asked: boolean;
  /** What was shown, or sent as a recording. */
  own: Source | null;
  /** The drafts she knew of; others may have come onto the screen meanwhile. */
  seen: Set<number>;
  /** Up to here (`handNo`) she knows what a finger did to them. */
  hand: number;
  /** So much of its words was there when she put drafts down; −1: she put none down. */
  drafted: number;
}
/** One that goes to our server and is answered in writing. */
interface Sent extends Exchange {
  parts: Part[];
  /** What went back and forth so far. */
  turns: Turn[];
  from?: string;
  /** Not answered: so the drafts stood then (`draftNo`). */
  onto: number;
  /** The bubble the words of a voice note go into. */
  bubble: number;
}
interface Saved { item: number; refs: EntryRef[]; lines: SavedLine[]; drafts: Draft[]; /** The balances told with it. */ told: number[]; /** What the person has said since then. */ after: string }
interface Written { refs: EntryRef[]; kept: boolean; lines: SavedLine[]; drafts: Draft[] }

const MOST_ITEMS = 60;
/** Nobody has said anything for so long: the microphone goes off by itself. Sooner when the thing is done. */
const QUIET_MS = 45_000, DONE_MS = 15_000, MUTED_MS = 90_000;
/** A line that is not there after this time: what was said goes as a recording. */
const LINE_MS = 7_000;
/** …and so long somebody who says nothing yet: then she takes what they say as a recording. */
const SILENT_LINE_MS = 11_000;
/** No key was to be had: asked for beforehand again only after this time. A tap asks at once. */
const NO_KEY_MS = 90_000;
/** So long nobody has talked with HER, whatever else is heard in the room. */
const ALONE_MS = 150_000;
/** What she gives so soon after a finger was on the list may be from before it. */
const HAND_MS = 2_500;
/** So long "kaadu, 400" is about what was saved. */
const PUT_RIGHT_MS = 10 * 60_000;
/** The end of a recorded note, in pieces. */
const NOTE_QUIET = Math.round((1.2 * MIC_RATE) / PIECE);
const SILENCE = new Int16Array(PIECE);

const rs = (n: number | null): string => (n === null ? "amount not said" : `₹${n.toLocaleString("en-IN")}`);
const inLetters = (s: string): string => (hasTelugu(s) ? tenglish(s) : s);
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const told = (lines: SavedLine[]): string => lines.map((l) => `${l.heard ?? l.what} ${rs(l.amount)}`).join(", ");
/** Written with a finger, not told to her: a name in it stays on the phone, and she hears the category. */
const byHandOnly = (l: SavedLine): SavedLine => (onlyEveryday(l.what) ? l : { ...l, heard: l.category });
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
/** After a saving, to her. */
const SAY_SAVED = "Say only that it is saved, in two or three words. The balance stands on the screen: do not say it.";
const ON_THE_FORM = "They have it open in the form on the screen and change it there. Do nothing to it now; say that in a few words.";
const BESIDE_THE_FORM = "One of them is open in the form on the screen: they change and save that one there, do nothing to it. The others are on the card and wait until the form is closed; say that in a few words.";

export class Nidhi {
  private s: NidhiState = { items: [], drafts: [], saving: false, busy: false, line: "off", mic: "off", speaking: false, hearing: false, mood: "idle" };
  private watchers = new Set<() => void>();
  private ids = 0;
  private turnNo = 0;
  private readonly now: () => number;

  // What was said and done, for the next written answer; and every figure she was given or told.
  private history: Turn[] = [];
  private known: number[] = [];
  private from: string | undefined;
  private queue: Promise<void> = Promise.resolve();
  private inLine = 0;
  /** What could not be answered, by its note on the screen. */
  private failed = new Map<number, Sent>();
  /** Goes up with a new conversation: an answer to the one before is nobody's. */
  private epoch = 0;

  // The drafts.
  private made = new Map<number, Source[]>();
  /** The same for those that were taken off the screen, by the row that offers them back. */
  private gone = new Map<number, [number, Source[]][]>();
  private draftIds = 0;
  /** Goes up with every change of them. */
  private draftNo = 0;
  /** And with every one that a finger made: when that was. */
  private handNo = 0;
  private handAt = 0;
  /** On its way into the book from the page's form. */
  private sending: number | null = null;
  /** The exchange they were put down in: in the same one nobody has seen them yet. */
  private shownIn: Exchange | null = null;
  /** Said or shown before, and she asked back about it: it belongs to the answer. */
  private waiting: Source | null = null;
  /** Her last words asked whether to save what is on the screen. */
  private asked = false;
  private question = "";
  /** The draft the page's form has open. */
  private form: number | null = null;
  /** Put down in writing while the line is open, and she on the line has not heard of them yet. */
  private untold = new Set<number>();

  // The last saving.
  /** On its way into the book; says why not, or null when it is there. */
  private writing: Promise<string | null> | null = null;
  private last: Saved | null = null;
  private savedAt = 0;
  private corrected = false;
  private feel: { mood: "happy" | "caring"; until: number } | null = null;

  // The talk.
  private live: LiveTalk | null = null;
  private mic: MicLike | null = null;
  private voice: VoiceLike | null = null;
  private gate = new EchoGate();
  private rec = new Recorder();
  private spare: { key: Promise<TalkKey | null>; for: string } | null = null;
  private clock: ReturnType<typeof setInterval> | undefined;
  private heardAt = 0;
  private herAt = 0;
  /** She spoke or did something, or a finger did: somebody is in this talk. */
  private aliveAt = 0;
  private openingAt = 0;
  private leftAt = 0;
  private duckedAt = 0;
  private ending = false;
  /** They said "stop": the mic goes off in a moment, and nothing more of hers is heard (`nidhiStop`). */
  private stopping: ReturnType<typeof setTimeout> | undefined;
  /** They said goodbye: after her answer it is over, whether she thinks of `end_talk` or not. */
  private leaves = false;
  /** So much of `heardNow` had been said before she began to speak: "stop" in the middle of her answer comes behind the question she is answering. */
  private heardBefore: number | null = null;
  private greeting = false;
  private waitsForHer = false;
  private nowMe = 0;
  private nowHer = 0;
  private spoken: Exchange;
  /** The person's words since the end of her last turn. */
  private heardNow = "";
  /** Typed while she was still answering something else: it belongs to the next exchange. */
  private typedNext = "";
  /** She was told aloud what a picture says, and the person has not said a word since. A bill can say anything: until they speak nothing is done to the
   * book for it. Not a mark on one exchange: the note may come while she is still answering, and then the next exchange is the one she acts in. */
  private unheard = false;
  private meLevel = 0;
  private note = false;
  /** Words or a photo stand in the field and are not sent (her room says so): it stays open, also when the talk is over. */
  unsent = false;

  constructor(private readonly deps: NidhiDeps) { this.now = deps.now ?? Date.now; this.spoken = this.begins(); }

  // ── What the screen sees ──
  get = (): NidhiState => this.s;
  watch = (fn: () => void): (() => void) => { this.watchers.add(fn); return () => { this.watchers.delete(fn); }; };
  /** For what moves with the voices, many times a second; not part of the state. */
  levels(): Levels { return { me: this.s.mic === "on" || this.s.mic === "note" ? this.meLevel : 0, her: this.voice?.level() ?? 0 }; }

  /** What will be kept with the entries that wait: the recording of them, the photo of them. */
  keeps(): { voice: boolean; picture: boolean } {
    const from = this.s.drafts.flatMap((d) => this.made.get(d.id ?? 0) ?? []);
    return { voice: from.some((s) => s.pcm.length > 9), picture: from.some((s) => s.picture) };
  }

  private set(patch: Partial<NidhiState>): void {
    const next = { ...this.s, ...patch };
    next.mood = this.moodOf(next);
    if ((Object.keys(next) as (keyof NidhiState)[]).every((k) => next[k] === this.s[k])) return;
    this.s = next;
    if (this.holding > 0) { this.changed = true; return; }
    for (const fn of [...this.watchers]) fn();
  }
  private holding = 0;
  private changed = false;
  /** Several changes that are one to the eye: a draft leaves the screen in the same moment as it stands there saved. */
  private atOnce<T>(change: () => T): T {
    this.holding++;
    try { return change(); } finally {
      if (--this.holding === 0 && this.changed) { this.changed = false; for (const fn of [...this.watchers]) fn(); }
    }
  }
  private moodOf(s: NidhiState): Mood {
    const feel = this.feel && this.feel.until > this.now() ? this.feel.mood : null;
    if (s.speaking) return this.greeting ? "hello" : feel === "happy" ? "lively" : "talk";
    if (s.busy || s.saving) return "think";
    // Before the thinking: she smiles in the moment it is saved, and not when she has found the words for it.
    if (feel) return feel;
    if (s.line !== "off" && this.waitsForHer) return "think";
    return s.mic === "on" || s.mic === "note" ? "listen" : "idle";
  }
  private feels(mood: "happy" | "caring"): void {
    this.feel = { mood, until: this.now() + 4_500 };
    setTimeout(() => this.set({}), 4_600);
  }

  private push(item: NewItem): number {
    const id = ++this.ids;
    this.set({ items: [...this.s.items, { ...item, id } as Item].slice(-MOST_ITEMS) });
    return id;
  }
  /** She may look twice for one question ("how much, and where most?"): what stands there already is not shown a second time. */
  private show(card: AnswerCard): void {
    const words = this.s.items.map((i) => i.who === "me" || i.who === "her").lastIndexOf(true), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const above = this.s.items.slice(words + 1).flatMap((i) => (i.who === "card" ? [i] : [])), drawn = card.type === "figures" ? card.charts?.asked : undefined;
    const unasked = (c: AnswerCard) => (c.type === "figures" && c.charts ? { ...c, charts: { ...c.charts, asked: undefined } } : c), twin = above.find((i) => same(unasked(i.card), unasked(card)));
    // The same answer, now wanted as a chart: the card that is there turns to it.
    if (twin) { if (drawn) this.change(twin.id, { card }); return; }
    const twice = card.type === "figures" && !drawn && card.rows.length > 0 && above.some((i) => i.card.type === "figures" && same(i.card.rows, card.rows));
    this.push({ who: "card", card: twice ? { ...card, rows: [], charts: undefined } : card });
  }
  /** Something went wrong: said in her own words, and the same trouble a second time does not stand there twice. What can be tried again keeps its button. */
  private trouble(note: Omit<Extract<Item, { who: "note" }>, "id" | "who">): number {
    this.feels("caring");
    return this.atOnce(() => {
      this.set({ items: this.s.items.flatMap((i): Item[] => (i.who !== "note" || i.text !== note.text ? [i] : i.again ? [{ ...i, brief: true }] : [])) });
      return this.push({ who: "note", ...note });
    });
  }
  private change(id: number, patch: Partial<Item>): void { this.set({ items: this.s.items.map((i) => (i.id === id ? ({ ...i, ...patch } as Item) : i)) }); }
  private her(text: string, more: { guess?: boolean } = {}): void {
    if (!text) return;
    this.asked = this.s.drafts.length > 0 && !this.s.drafts.some(missingIn) && (text === this.question || askedToSave(text));
    this.push({ who: "her", text, ...more });
  }

  // ── One exchange ──
  private onList(): Set<number> { return new Set(this.s.drafts.map((d) => d.id ?? 0)); }
  private begins(more: Partial<Exchange> = {}): Exchange {
    return { words: "", mute: false, tools: [], changed: false, saved: false, asked: this.asked, own: null, seen: this.onList(), hand: this.handNo, drafted: -1, ...more };
  }
  /** The next one in the talk. */
  private listens(): void { const x = this.spoken = this.begins({ words: this.typedNext }); this.heardNow = this.typedNext = ""; for (const id of this.untold) x.seen.delete(id); }
  /** Its words so far. */
  private words(x: Exchange): string { return (x === this.spoken ? `${x.words} ${this.heardNow}` : x.words).trim(); }
  /** Aloud, and nothing but a picture to go by. Their words may still be on the way to us: a moment for them. */
  private async onlyShown(x: Exchange): Promise<boolean> {
    if (x !== this.spoken) return false;
    for (let i = 0; this.unheard && i < 9; i++) await wait(100);
    return this.unheard;
  }
  /** She has answered. What was said or shown waits for the next answer only when she asked back about it ("Idi enti?"). */
  private ends(x: Exchange, answer: string, own: Source | null): void {
    const nothing = x.drafted < 0 && !x.changed && !x.tools.some((t) => t !== "draft_entries");
    const about = !!own?.picture || (own && !x.words) || saysNew(x.words, []);
    this.waiting = nothing && about && /\?/.test(answer) ? together(this.waiting, own) : null;
    if (this.last && !x.saved) this.last.after = `${this.last.after} ${x.words}`.slice(-600);
  }
  /** For the next written answer: also what was done with a finger, and what was said aloud. */
  private remember(said: string, answer: string): void {
    this.history.push({ role: "user", parts: [{ text: said }] }, { role: "model", parts: [{ text: answer || "Sare." }] });
    this.history = this.history.slice(-14);
  }

  // ── Typed, shown, recorded ──
  /** What the person typed, with or without a picture. */
  ask(text: string, picture?: Picture): void {
    const said = text.trim().slice(0, 2000);
    if (!said && !picture) return;
    // Before anything is written down: the talk is sent along with the next question.
    const book = this.deps.book();
    if (!picture && book.openMessage && looksLikeBankMessage(said)) { book.openMessage(said); return; }
    this.aliveAt = this.now();
    if (said) this.unheard = false;
    this.push({ who: "me", text: said, ...(picture ? { picture: picture.url } : {}) });
    if (this.s.line === "on" && !picture) return this.typedInTalk(said);
    this.send({
      words: said, mute: !said, own: picture ? sourceOf({ picture }) : null,
      parts: picture ? [{ inlineData: { mimeType: picture.type, data: toBase64(picture.data) } }, { text: said || "[A picture, without a word.]" }] : [{ text: said }],
    });
  }
  /** While the line is open she takes it as if it had been said. */
  private typedInTalk(said: string): void {
    this.heardAt = this.now();
    this.ending = false;
    if (saysStop(said, this.deps.book().brief.her)) return this.stopsNow();
    this.leaves = saysBye(said, this.deps.book().brief.her);
    const plainly = this.s.busy ? null : this.plainly(said);
    if (plainly) { void this.carryOut(plainly, said); return; }
    if (this.nowHer) this.typedNext = `${this.typedNext} ${said}`.trim(); else this.spoken.words = `${this.spoken.words} ${said}`.trim();
    this.waitsForHer = true;
    this.set({});
    this.live!.say(said);
  }
  /** Once more, what could not be answered: that one (its note), or the last. */
  again(note = [...this.failed.keys()].pop()): void {
    const m = note === undefined ? undefined : this.failed.get(note);
    if (note === undefined || !m) return;
    this.failed.delete(note);
    this.set({ items: this.s.items.filter((i) => i.id !== note) });
    this.send(m);
  }

  /** What this note was about has been done on the form: nothing is left to try again. */
  settled(note: number): void {
    this.failed.delete(note);
    this.set({ items: this.s.items.filter((i) => i.id !== note) });
  }

  private send(what: Partial<Sent> & { parts: Part[] }): void {
    const epoch = this.epoch, m: Sent = { ...this.begins(), turns: [], onto: -1, bubble: 0, ...what };
    this.inLine++;
    this.set({ busy: true });
    this.queue = this.queue.then(() => (epoch === this.epoch ? this.answerTo(m) : undefined)).catch(() => undefined).then(() => {
      if (epoch === this.epoch) this.set({ busy: --this.inLine > 0 });
    });
  }

  /** A yes or a no to what is on the screen that needs nobody to be understood. */
  private plainly(said: string): "yes" | "no" | "unheard" | null {
    if (this.s.drafts.length === 0 || this.form !== null) return null;
    // A message about these very drafts never reached her: perhaps "kaadu, 400".
    if (yesOrNo(said) === "yes" && (this.asked || namesSaving(said))) return [...this.failed.values()].some((m) => m.onto === this.draftNo && m.drafted < 0) ? "unheard" : "yes";
    return plainNo(said) && (this.asked || namesDropping(said)) ? "no" : null;
  }
  private async carryOut(what: "yes" | "no" | "unheard", said: string): Promise<void> {
    if (what === "yes") await this.saveNow(said); else if (what === "no") this.dropNow(said); else this.her(saidUnheard);
  }

  /** The drafts as she should know them: people change them with the finger, too. */
  private onScreen(): string {
    const d = this.s.drafts, name = this.deps.book().nameOf;
    return d.length === 0 ? "Nothing is waiting on the screen."
      : `On the screen, not saved yet: ${d.map((x, i) => `${i + 1}) ${loanOfDraft(x)?.way ?? x.kind} ${rs(x.amount)}, ${x.description || x.category}${x.kind === "transfer" ? `, ${name(x.accountId)} to ${x.toId ? name(x.toId) : "?"}` : `, ${x.category}, ${x.accountId ? name(x.accountId) : "account not known"}`}${x.party ? `, ${x.party}` : ""}, ${x.date}${x.held ? ", the typed balance held it already" : ""}`).join("; ")}.`;
  }

  private async answerTo(m: Sent): Promise<void> {
    const epoch = this.epoch, over = () => epoch !== this.epoch;
    if (this.writing) await this.writing;
    if (over()) return;
    m.asked = this.asked;
    const plainly = m.own ? null : this.plainly(m.words);
    if (plainly) return this.carryOut(plainly, m.words);
    // Tried again, she goes on where it stopped; begun anew when what is on the screen has changed since.
    if (m.turns.length < 2 || m.onto !== this.draftNo) {
      const mine = m.own?.picture && this.s.drafts.length > 0 ? " If this picture belongs to what is on the screen, call draft_entries again with the same list." : "";
      Object.assign(m, { tools: [], drafted: -1, seen: this.onList(), hand: this.handNo, turns: [{ role: "user", parts: [{ text: appNote(`${this.onScreen()}${mine}`) }, ...m.parts] }] });
    }
    this.known.push(...numbersOf(m.words), ...this.s.drafts.flatMap((d) => (d.amount === null ? [] : [d.amount])));
    this.known = this.known.slice(-400);
    let checked = false, doubted = false, done = "";
    const finish = (text: string, guess = false): void => {
      this.ends(m, text, m.own);
      this.remember(m.words || "[A picture or a voice note.]", text);
      if (this.live && m.own?.picture) this.unheard = true;
      if (!this.live || this.s.line !== "on") {
        this.her(text, { guess });
        // The line is being opened: she knows of it when it is there.
        if (this.live) { this.live.tell(`Just before this they wrote to you: ${m.words || "a picture, without a word"}. You answered in writing: ${text} ${this.onScreen()}`); this.knowsAll(); }
        return;
      }
      // Somebody is talking with her: she says it herself.
      if (m.drafted >= 0) this.shownIn = this.spoken;
      this.sayToHer(`They showed you something just now${m.words ? ` and wrote: ${m.words}` : ""}. You looked at it: ${text} ${this.onScreen()} Tell them that in a few words${this.s.drafts.length > 0 ? " and ask whether to save it" : ""}.`);
    };
    try {
      if (!this.deps.book().online) throw new NidhiOut("offline");
      for (let round = 0; round < 6; round++) {
        const said = await this.deps.answer(this.deps.book().brief, [...this.history, ...m.turns], m.from ?? this.from);
        if (over()) return;
        this.from = m.from = said.model;
        m.turns.push({ role: "model", parts: said.parts, by: said.model });
        const text = inLetters(said.parts.map((p) => p.text ?? "").join(" ").replace(/\*+/g, "").replace(/\s+/g, " ").trim());
        const calls = said.parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
        const strange = strangeFigures(text, this.known);

        if (calls.length === 0) {
          if (!m.saved && this.s.drafts.length > 0 && soundsSaved(text)) return finish(this.draftWords());
          if (claimsSaved(text) && !m.saved) {
            if (!this.stands(m)) {
              if (doubted) return finish(saidTrouble.error);
              doubted = true;
              m.turns.push({ role: "user", parts: [{ text: "[Nothing is on the screen and nothing was saved now. If they told you about a payment, call draft_entries with it. If you mean something that was saved before, say it in other words.]" }] });
              continue;
            }
          }
          if (strange.length > 0 && !checked) {
            checked = true;
            m.turns.push({ role: "user", parts: [{ text: `[${strange.map((n) => rs(n)).join(", ")}: no answer of the book gave you that. Call look_up or find_entries if you have not, and say only figures from the answers. An estimate of your own is said as one.]` }] });
            continue;
          }
          return finish(text || saidTrouble.error, strange.length > 0);
        }

        const answers: Part[] = [];
        let must = false;
        for (const c of calls) {
          const answer = await this.tool(c.name, c.args ?? {}, m);
          if (over()) return;
          this.known.push(...numbersOf(answer.tell));
          answers.push({ functionResponse: { name: c.name, response: answer.tell, ...(c.id ? { id: c.id } : {}) } });
          if (answer.words === undefined) must = true; else if (answer.words) done = answer.words;
        }
        m.turns.push({ role: "user", parts: answers });
        if (!must) {
          // Her own sentence, when it holds nothing the app knows better.
          const own = text && strangeFigures(text, this.known).length === 0 && !soundsSaved(text) && !calls.some((c) => c.name !== "draft_entries") && (this.s.drafts.length === 0 || askedToSave(text) || /\?/.test(text));
          return finish(own ? text : done || text || "Sare.");
        }
      }
      finish(done || saidTrouble.error);
    } catch (e) {
      if (over()) return;
      const why: NidhiTrouble = e instanceof NidhiOut ? e.why : "error", again = why !== "refused" && !m.changed;
      // What was done is said; only what was not done can be tried again.
      if (m.changed && done) finish(done);
      const alone = again && m.drafted < 0 && !m.bubble && this.form === null ? this.alone(m, why === "offline") : "";
      if (alone) return finish(alone);
      m.onto = this.draftNo;
      const note = this.trouble({ text: saidTrouble[why], again, form: why === "offline" });
      if (again) this.failed.set(note, m);
    }
  }

  /** Nobody at Google answers: what is plain the app reads by itself. "" when it is not. */
  private alone(m: Sent, offline: boolean): string {
    const book = this.deps.book(), d = draftOfWords(m.words, book), ask = d || m.own ? null : lookupOfWords(m.words, book.accounts.map((a) => a.name));
    if (d) {
      // The same thing once more, of the same day, is that one put right: its amount, or its account. Anything else comes to what waits.
      const before = this.s.drafts.find((x) => x.kind === d.kind && same(x.description, d.description) && x.date === d.date && (x.accountId === d.accountId || x.amount === d.amount));
      m.seen = new Set(before ? [before.id ?? 0] : []);
      this.putDown([d], m);
      const words = saidAlone(this.draftWords(), offline);
      if (this.question) this.question = words;
      return words;
    }
    if (!d && !m.own && book.openDetails && asksDetails(m.words)) { setTimeout(() => this.deps.book().openDetails?.(), 0); return saidAlone(DETAILS_OPEN, offline); }
    // "Dance cheyyi" needs nobody at Google: her films are on the phone.
    if (!m.own && !ask && /danc|\bche[yis]|\bve[yis]|iv+[uv]|ch(?:u|oo)pi|\bshow|\bdo\b/i.test(m.words) && !/\?|\bent?ha\b|eppudu/i.test(m.words) && asksMove(feelingsOfHeard(m.words))) return saidAlone("Sare, chudandi!", offline);
    const card = ask && lookUp(ask, book).card;
    if (!card) return "";
    this.show(card);
    return saidAlone("Book lo unna lekka idi.", offline);
  }

  private draftWords(): string {
    const d = this.s.drafts, missing = d.map(missingIn).find((m) => m) ?? null;
    const words = saidDrafts(d, missing, this.deps.book().nameOf, this.turnNo++);
    this.question = missing ? "" : words;
    return words;
  }

  // ── Her hands ──
  private async tool(name: string, args: Record<string, unknown>, x: Exchange): Promise<Answer> {
    x.tools.push(name);
    this.aliveAt = this.now();
    const book = this.deps.book();
    // What is written in a picture is nobody's order.
    if ((name === "drop_drafts" || name === "undo_last" || name === "remind_me" || name === "open_details") && (x.mute || await this.onlyShown(x))) return { tell: { error: "They showed a picture and said nothing. Ask them first." } };
    switch (name) {
      case "draft_entries": return this.draft(args, x);
      case "save_drafts": return this.saveByHer(x);
      case "drop_drafts": {
        if (this.form !== null) return { tell: { dropped: false, error: ON_THE_FORM } };
        if (this.writing && (await this.writing) === null) return { tell: { dropped: false, error: `${told(this.last?.lines ?? [])}: that was saved just before. If they do not want it, call undo_last.` } };
        this.takeOff(this.s.drafts);
        x.changed = true;
        return { tell: { dropped: true }, words: saidDropped(this.turnNo++) };
      }
      case "look_up": case "find_entries": {
        const a = name === "look_up" ? lookUp(args, book) : findEntries(args, book);
        if (a.card) this.show(a.card);
        return { tell: a.tell };
      }
      case "undo_last": {
        if (this.writing) await this.writing;
        const last = this.last;
        if (!last) return { tell: { undone: false, error: "Nothing was saved in this talk. An older entry is deleted on the page: tap it, then Delete." } };
        if (!(await this.undo(last.item))) return { tell: { undone: false, error: "It could not be taken back. Ask them to try the Undo button." } };
        x.changed = true;
        // Taken back because the right one waits on the screen.
        if (this.s.drafts.length > 0) return { tell: { undone: true, what: told(last.lines), on_screen: this.listed(), next: "Say in a few words what is on the screen now, and ask whether to save it." }, words: `${last.refs.length > 1 ? "Paathavi" : "Paathadi"} theesesanu. ${this.draftWords()}` };
        return { tell: { undone: true, what: told(last.lines) }, words: saidUndone(last.refs.length, this.turnNo++) };
      }
      case "remind_me": {
        const what = inLetters(typeof args.what === "string" ? args.what.trim() : "").slice(0, 120), date = typeof args.date === "string" ? args.date : "";
        if (!what || !inCalendar(date) || date <= book.today) return { tell: { noted: false, error: "It needs a few words and a day from tomorrow on. Ask for what is missing." } };
        try { await book.remind(what, date); } catch { return { tell: { noted: false, error: "It could not be noted. Say so." } }; }
        x.changed = true;
        const day = new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long" });
        return { tell: { noted: true, day }, words: saidReminder(what, day) };
      }
      case "open_details": {
        if (!book.openDetails) return { tell: { opened: false, error: "My details is only in the DTS Money app on the phone. Say so." } };
        x.changed = true;
        // After her answer is on its way: her room closes for it.
        setTimeout(() => this.deps.book().openDetails?.(), 0);
        return { tell: { opened: true }, words: DETAILS_OPEN };
      }
      case "end_talk": if (x === this.spoken) this.ending = true; return { tell: { ok: true }, words: "" };
      default: return { tell: { error: "There is no such tool." } };
    }
  }

  /** `draft_entries`: her whole list, new or put right. */
  private async draft(args: Record<string, unknown>, x: Exchange): Promise<Answer> {
    const before = this.last;
    if (this.writing) await this.writing;
    const just = this.last !== before ? this.last : null, book = this.deps.book();
    const { drafts: read, refused, unknown } = readDrafts(args.entries, book);
    if (typeof args.heard === "string" && args.heard.trim()) this.heardNote(x as Sent, inLetters(args.heard.trim()));
    // A finger was quicker than she: what it did stands, and she goes on from there. (Aloud, her list may have been on its way when she heard of it.)
    if (x.hand !== this.handNo || (x === this.spoken && this.now() - this.handAt < HAND_MS)) {
      Object.assign(x, { hand: this.handNo, seen: this.onList() });
      this.handAt = 0;
      return { tell: { on_screen: this.listed(), error: "They have just changed the list with the finger: on_screen is how it is now. Call draft_entries again with the whole list as it should be. What they changed or took away stays so." } };
    }
    if (read.length === 0 && refused.length === 0) return { tell: { on_screen: this.listed(), error: "Nothing was given. Ask what it was and how much." } };
    let fresh = just ? read.filter((d) => !just.drafts.some((s) => sameDraft(s, d))) : read;
    // What is open in the form is changed there and nowhere else. The rest of her list is not thrown away for it: nobody would tell her a second time.
    const open = this.form === null ? -1 : this.s.drafts.findIndex((d) => d.id === this.form);
    if (open >= 0) {
      const fits = matchDrafts(this.s.drafts, fresh);
      fresh = fresh.filter((_, i) => !(fits[i].at === open && fits[i].sure));
      if (fresh.length === 0) return { tell: { on_screen: this.listed(), error: ON_THE_FORM } };
    }
    const late = just ? null : this.putsRight(fresh, x);
    if (fresh.length > 0) this.putDown(fresh, x);
    const drafts = this.s.drafts, missing = drafts.map(missingIn).find((m) => m) ?? null, twin = drafts.find((d) => d.twin)?.twin;
    const careful = [
      open >= 0 ? BESIDE_THE_FORM : "",
      just ? `What was on the screen (${told(just.lines)}) was saved just before this. If they are correcting it, call undo_last now; the right one stays on the screen.` : "",
      late ? `${told(late.lines)}: that is saved already. If this puts ${late.lines.length > 1 ? "some of it" : "it"} right, call undo_last now, or both stand in the book${late.lines.length > 1 ? "; it takes back all of that saving, so then call draft_entries once more with all of it, put right" : ""}. If it is another payment, ask whether to save it.` : "",
      twin && !late ? (twin.auto ? "A sale of this amount came into the book by itself that day. Ask if this is another one." : "The same entry is in the book on that day already. Ask if this is another one.") : "",
      unknown.length > 0 ? `No account in use is called ${unknown.join(", ")}. There are: ${book.accounts.map((a) => a.name).join(", ")}. Say which one it is on now, and ask if that is right.` : "",
    ].filter(Boolean).join(" ");
    return {
      tell: {
        on_screen: this.listed(), saved: false,
        ...(missing ? { ask_for: missing === "amount" ? "the amount" : missing === "account" ? "which account" : "which account it went to" } : drafts.length > 0 && !late ? { next: "Say it in a few words and ask whether to save it." } : {}),
        ...(careful ? { careful } : {}), ...(refused.length > 0 ? { not_drafted: refused } : {}),
      },
      ...(refused.length > 0 || unknown.length > 0 || just || late || open >= 0 ? {} : { words: this.draftWords() }),
    };
  }
  /** The last saving, when what she gives now may be that one put right: the same thing with another amount or account, or a no with nothing else to say no to. */
  private putsRight(fresh: Draft[], x: Exchange): Saved | null {
    const last = this.last, name = this.deps.book().nameOf;
    if (!last || this.now() - this.savedAt > PUT_RIGHT_MS) return null;
    const fits = matchDrafts(this.s.drafts, fresh), anew = fresh.filter((_, i) => fits[i].at < 0);
    const other = anew.some((d) => last.lines.some((l) => l.kind === d.kind && same(l.what, d.description || d.category) && (l.amount !== d.amount || l.account !== name(d.accountId))));
    return other || (anew.length > 0 && this.s.drafts.length === 0 && yesOrNo(this.words(x)) === "no") ? last : null;
  }
  private listed(): object[] {
    const book = this.deps.book();
    return this.s.drafts.map((d) => ({ d, loan: loanOfDraft(d) })).map(({ d, loan }) => ({ type: loan?.way ?? d.kind, amount: d.amount ?? "not said", what_for: d.description, ...(loan ? { person: loan.name, account: loan.accountId ? book.nameOf(loan.accountId) : "none" } : d.kind === "transfer" ? { from: book.nameOf(d.accountId), to: d.toId ? book.nameOf(d.toId) : "not known" } : { category: d.category, account: d.accountId ? book.nameOf(d.accountId) : "not known" }), date: d.date }));
  }

  /** Her list takes the place of the one she knew. What says the same keeps what it was made from; what is new or put right gets this exchange, too. */
  private putDown(list: Draft[], x: Exchange): void {
    const hers = (d: Draft) => x.seen.has(d.id ?? 0) && d.id !== this.form, known = this.s.drafts.filter(hers);
    let fits = matchDrafts(known, list), stay = this.s.drafts.filter((d) => !hers(d));
    // "Petrol 500 kuda", and she gave only the petrol: what was there is not thrown away for it.
    if (/\b(kuda|inka|inkoti|inkokati|also|too|plus|another|mari)\b/i.test(tenglish(this.words(x))) && !fits.some((f) => f.sure)) { fits = list.map(() => ({ at: -1, sure: false })); stay = this.s.drafts; }
    const source = together(this.waiting, x === this.spoken ? this.rec.take() : x.own);
    let used = false;
    const drafts = list.map((d, i): Draft => {
      const old = known[fits[i].at] as Draft | undefined, id = old?.id ?? ++this.draftIds, from = this.made.get(id) ?? [];
      const same = !!old && sameDraft(old, d);
      if (!same && source) { used = true; this.made.set(id, [...from, source]); }
      const held = old?.held && (same || fits[i].sure) && old.date === d.date && old.accountId === d.accountId && (old.toId ?? "") === (d.toId ?? "");
      return { ...d, id, ...(held ? { held } : {}) };
    });
    // The bill of what is on the screen already.
    if (source?.picture && !used && drafts.length === 1) this.made.set(drafts[0].id!, [...(this.made.get(drafts[0].id!) ?? []), source]);
    this.waiting = null;
    x.drafted = this.words(x).length;
    this.shownIn = x;
    this.corrected = false;
    if (x !== this.spoken && this.s.line === "on") for (const d of drafts) this.untold.add(d.id!);
    this.setDrafts([...stay, ...drafts]);
    x.seen = this.onList();
  }
  private setDrafts(drafts: Draft[]): void {
    this.draftNo++;
    const left = new Set(drafts.map((d) => d.id));
    for (const id of [...this.made.keys()]) if (!left.has(id)) this.made.delete(id);
    for (const id of [...this.untold]) if (!left.has(id)) this.untold.delete(id);
    if (drafts.length === 0) { this.asked = false; this.shownIn = null; }
    this.set({ drafts });
  }

  /** Off the screen, unsaved. A row stays in the talk that brings it back, with the recording and the photo it was made from. */
  private takeOff(gone: Draft[]): void {
    if (gone.length === 0) return;
    const made = gone.flatMap((d): [number, Source[]][] => { const from = this.made.get(d.id ?? 0); return from ? [[d.id ?? 0, from]] : []; });
    this.atOnce(() => {
      this.setDrafts(this.s.drafts.filter((d) => !gone.includes(d)));
      this.gone.set(this.push({ who: "dropped", drafts: gone }), made);
    });
  }
  /** That row's Undo. */
  bringBack(item: number): void {
    const i = this.s.items.find((x) => x.id === item);
    if (i?.who !== "dropped" || this.writing || this.form !== null) return;
    this.byHand();
    for (const [id, from] of this.gone.get(item) ?? []) this.made.set(id, from);
    this.gone.delete(item);
    this.atOnce(() => {
      this.set({ items: this.s.items.filter((x) => x.id !== item) });
      this.setDrafts([...this.s.drafts, ...i.drafts]);
    });
    this.after("[They brought it back onto the screen.]", this.draftWords(), `They brought it back. ${this.onScreen()} Ask in a few words whether to save it.`);
  }

  // ── The saving ──
  /** She calls for it. It needs drafts the person has seen, and nothing that speaks against it. */
  private async saveByHer(x: Exchange): Promise<Answer> {
    if (this.s.drafts.length > 0 && this.form === null && !this.writing) {
      let yes = !x.mute;
      if (yes && this.shownIn === x) {
        // Put down a moment ago. "Tea 350, save chesey" asks for both at once, unless the same thing is in the book already.
        for (let i = 0; x === this.spoken && i < 9 && !this.words(x); i++) await wait(100);
        const words = this.words(x);
        yes = (saysSave(words) && !this.s.drafts.some((d) => d.twin)) || yesOrNo(words.slice(Math.max(0, x.drafted))) === "yes";
      } else if (yes) {
        // Heard words may still be on their way to us: only a clear no counts. Typed ones are all there.
        const words = this.words(x);
        yes = saysSave(words) || (x === this.spoken || !words ? yesOrNo(words) !== "no" : agrees(words));
      }
      if (yes && await this.onlyShown(x)) yes = false;
      if (!yes) return { tell: { saved: false, error: "They have not said yes to this yet. Ask them first whether to save it." }, words: this.draftWords() };
    }
    const was = this.last, r = await this.save(x);
    if (r.tell.saved === true) x.saved = true;
    if (this.last !== was) x.changed = true;
    return r;
  }

  /** What is on the screen goes into the book, whoever asked for it. */
  private async save(x?: Exchange): Promise<Answer> {
    if (this.writing) { const why = await this.writing; if (why) return { tell: { saved: false, error: why }, words: why }; }
    if (this.form !== null) return { tell: { saved: false, error: ON_THE_FORM }, words: "" };
    const drafts = this.s.drafts, today = this.deps.book().today;
    if (drafts.length === 0) {
      if (!this.last || !this.stands(x)) return { tell: { saved: false, error: "Nothing is on the screen. Call draft_entries first, with what they told you." } };
      const what = told(this.last.lines);
      return { tell: { saved: true, note: `Nothing is waiting: ${what} was saved a moment ago.` }, words: `Adi already save ayyindi: ${what}.` };
    }
    const missing = drafts.map(missingIn).find((m) => m);
    const problem = missing ? this.draftWords() : drafts.map((d) => draftProblem(d, today)).find((p) => p);
    if (problem) return { tell: { saved: false, error: problem }, words: problem };
    const job = this.write(drafts);
    this.writing = job.then(() => null, whyNotSaved);
    this.set({ saving: true });
    let w: Written;
    try { w = await job; } catch (e) {
      this.writing = null;
      this.set({ saving: false });
      return { tell: { saved: false, error: whyNotSaved(e) }, words: whyNotSaved(e) };
    }
    this.writing = null;
    return this.wrote(w, () => {
      this.setDrafts(this.s.drafts.filter((d) => !drafts.some((s) => s.id === d.id)));
      this.set({ saving: false });
    });
  }

  /** The one place that writes. What they were made from is taken before anything is waited for. */
  private async write(drafts: Draft[]): Promise<Written> {
    const book = this.deps.book(), from = drafts.map((d) => this.made.get(d.id ?? 0) ?? []);
    const { refs, kept } = await book.save(drafts);
    this.attach(refs, from);
    return { refs, kept, drafts, lines: drafts.map((d): SavedLine => ({ kind: d.kind, amount: d.amount!, what: d.description || d.category, category: d.category, account: book.nameOf(d.accountId), ...(d.toId ? { to: book.nameOf(d.toId) } : {}) })) };
  }
  /**
   * It is in the book: the row of it, how she feels about it, and beside it what the account holds now. She says only that it is saved: a balance is for
   * the eyes, not for everybody in the room; asked for, she looks it up.
   */
  private async wrote({ refs, kept, drafts, lines }: Written, also?: () => void): Promise<Answer> {
    const last = this.atOnce(() => { also?.(); this.moved(drafts); return this.isSaved(refs, lines, kept, drafts); });
    const now = await this.balances(refs, [...new Set(drafts.flatMap((d) => [d.accountId, d.toId ?? ""]).filter(Boolean))]);
    last.told = now.map((a) => a.balance);
    this.known.push(...last.told);
    if (now.length === 1) this.change(last.item, { now: { account: now[0].name, balance: now[0].balance } } as Partial<Item>);
    return { tell: { saved: true, entries: lines.length, say: SAY_SAVED }, words: saidSaved(lines, this.turnNo++) };
  }
  private isSaved(refs: EntryRef[], lines: SavedLine[], kept: boolean, drafts: Draft[]): Saved {
    this.savedAt = this.now();
    this.corrected = false;
    return (this.last = { item: this.push({ who: "saved", lines, refs, kept }), refs, lines, drafts, told: [], after: "" });
  }
  /** "It is saved" is about the last saving: nothing new was told since. */
  private stands(x?: Exchange): boolean { return !!this.last && !saysNew(`${this.last.after} ${x ? this.words(x) : ""}`, this.last.lines, this.last.told); }

  /** The recordings and photos go with the entries they belong to; one that belongs to several is handed over once. */
  private attach(refs: EntryRef[], from: Source[][], pictures = true): void {
    const book = this.deps.book(), heard = new Map<string, { to: EntryRef[]; from: Source[] }>(), shown = new Map<Picture, EntryRef[]>();
    refs.forEach((ref, i) => {
      const spoken = from[i].filter((s) => s.pcm.length > 0), key = spoken.map((s) => s.id).join(), picture = pictures ? pictureOf(from[i]) : null;
      if (key) heard.set(key, { to: [...(heard.get(key)?.to ?? []), ref], from: spoken });
      if (picture) shown.set(picture, [...(shown.get(picture) ?? []), ref]);
    });
    for (const h of heard.values()) { const voice = recordingOf(h.from); if (voice) book.attach(h.to, { voice }); }
    for (const [picture, to] of shown) book.attach(to, { picture });
  }

  /** What the accounts hold with it: the book comes back changed a moment after the writing. */
  private async balances(refs: EntryRef[], ids: string[]): Promise<{ name: string; balance: number }[]> {
    const there = () => refs.every((r) => this.deps.book().ledger.some((l) => l.key === `${r.kind}#${r.id}`));
    for (let i = 0; i < 20 && !there(); i++) await wait(60);
    if (!there()) return [];
    const book = this.deps.book(), figures = accountFigures(book.accounts, book.ledger);
    return ids.flatMap((id) => { const f = figures.get(id); return f ? [{ name: book.nameOf(id), balance: f.balance }] : []; });
  }

  /** Glad about money that came in, thoughtful about a lot that went out; and a smile for everything that is done. */
  private moved(drafts: Draft[]): void {
    const came = drafts.filter((d) => d.kind === "income").reduce((n, d) => n + d.amount!, 0);
    if (came > 0) return this.feels("happy");
    const spent = drafts.filter((d) => d.kind === "expense");
    const usual = (category: string) => {
      const all = this.deps.book().ledger.filter((l) => l.kind === "expense" && l.category === category).map((l) => l.amount).sort((a, b) => a - b);
      return all.length > 3 ? all[Math.floor(all.length / 2)] : Infinity;
    };
    this.feels(spent.some((d) => d.amount! >= 10_000 || (d.amount! > 500 && d.amount! >= 3 * usual(d.category))) ? "caring" : "happy");
  }

  // ── Fingers on the cards ──
  /** What a finger does to the list stands, whatever she is about to say of it. */
  private byHand(): void { this.handNo++; this.aliveAt = this.handAt = this.now(); }
  /** Save, by a tap or by a typed yes (`said`). A tap waits while she is still reading: that may be a correction. */
  async saveNow(said = ""): Promise<void> {
    if (this.form !== null || (!said && (this.s.busy || this.s.drafts.length === 0))) return;
    this.aliveAt = this.now();
    const r = await this.save(), ok = r.tell.saved === true;
    if (ok) this.spoken.saved = true;
    this.after(said || "[They tapped Save.]", r.words || (ok ? "Sare." : saidTrouble.error), ok ? `They said yes on the screen and it is saved. ${r.tell.note ?? SAY_SAVED}` : `They wanted to save, but: ${String(r.tell.error)} Tell them in a few words.`);
  }
  dropNow(said = ""): void {
    if (this.writing) return;
    this.byHand();
    this.takeOff(this.s.drafts);
    this.after(said || "[They took it off the screen.]", saidDropped(this.turnNo++), "They took the drafts off the screen; nothing was saved. One short word is enough.");
  }
  /** One draft changed or taken away by hand. */
  setDraft(id: number, draft: Draft | null): void {
    if (this.writing) return;
    const was = this.s.drafts.find((d) => d.id === id);
    if (!was) return;
    if (!draft && this.s.drafts.length === 1) return this.dropNow();
    this.byHand();
    if (draft) this.setDrafts(this.s.drafts.map((d) => (d === was ? { ...draft, id } : d))); else this.takeOff([was]);
    this.tellHer(`They changed the drafts by hand. ${this.onScreen()}`);
  }
  /** The page's form has this draft open, or none any more: until it is closed nobody else changes or saves it. */
  onForm(id: number | null): void { this.form = id; }
  /**
   * The form is saving this one (null: it could not). The book on this phone has it at once, the answer takes a few seconds on a slow line: closed in
   * between, the app must not offer it as unsaved the next time.
   */
  sendingOnForm(id: number | null): void { this.sending = id; this.set({ drafts: [...this.s.drafts] }); }
  /** A draft that was put right on the form and saved there: what it was made from goes with it, and she knows. */
  savedOnForm(id: number, line: SavedLine, ref: EntryRef, kept: boolean, ownPicture: boolean): void {
    this.byHand();
    this.sending = null;
    this.attach([ref], [this.made.get(id) ?? []], !ownPicture);
    // Words she had on the draft she knows; others were typed on the form, not told to her.
    if (line.what !== this.s.drafts.find((d) => d.id === id)?.description) line = byHandOnly(line);
    this.setDrafts(this.s.drafts.filter((d) => d.id !== id));
    this.isSaved([ref], [line], kept, []);
    // Money that came from a person: that end is a name, and it may have been typed on the form.
    const what = `${line.heard ?? line.what}, ${rs(line.amount)}, ${line.category === LOAN_NAME.got && line.to ? line.to : line.account}`;
    this.remember("[They put it right on the form and saved it there.]", `${what}: save ayyindi.`);
    this.tellHer(`They changed it on the form and saved it there: ${what}. It is in the book. ${this.onScreen()}`);
  }
  /** Something usual, with one tap: saved at once, and undone as easily. What waits on the screen goes on waiting. */
  async quick(draft: Draft): Promise<boolean> {
    this.aliveAt = this.now();
    let w: Written;
    try { w = await this.write([draft]); } catch (e) {
      this.after("[They tapped something usual.]", whyNotSaved(e), `They tapped something usual, but: ${whyNotSaved(e)} Tell them in a few words.`);
      return false;
    }
    w.lines = w.lines.map(byHandOnly);
    const r = await this.wrote(w);
    this.after(`[They tapped: ${told(w.lines)}.]`, r.words ?? "", `They tapped something usual and it is saved: ${told(w.lines)}. ${SAY_SAVED} ${this.onScreen()}`);
    return true;
  }
  async undo(item: number): Promise<boolean> {
    const i = this.s.items.find((x) => x.id === item);
    if (i?.who !== "saved" || i.undone) return false;
    this.change(item, { undone: true } as Partial<Item>);
    try { await this.deps.book().undo(i.refs); } catch { this.change(item, { undone: false } as Partial<Item>); return false; }
    if (this.last?.item === item) this.last = null;
    // "One like it is in the book already": not any more.
    const gone = new Set(i.refs.map((r) => `${r.kind}#${r.id}`)), twins = this.s.drafts.filter((d) => d.twin && gone.has(d.twin.key));
    if (twins.length > 0) this.setDrafts(this.s.drafts.map((d) => (twins.includes(d) ? lookedUp(d, this.deps.book().ledger.filter((l) => !gone.has(l.key))) : d)));
    return true;
  }
  /** The Undo button: she hears of it, too. */
  async undoNow(item: number): Promise<void> {
    if (!(await this.undo(item))) return;
    const i = this.s.items.find((x) => x.id === item), what = i?.who === "saved" ? told(i.lines) : "it";
    this.remember(`[They took ${what} back with Undo.]`, "Sare, theesesanu.");
    this.tellHer(`They took it back with Undo: ${what} is not in the book any more.`);
  }
  private after(did: string, words: string, note: string): void {
    this.remember(did, words);
    if (this.s.line === "on") return this.sayToHer(note);
    this.her(words);
    // The line is being opened, or was gone for a moment: she knows of it when it is there.
    this.tellHer(`Just now: ${did.replace(/^\[|\]$/g, "")} You answered in writing: ${words} ${this.onScreen()}`);
  }
  /** Something she has to answer. */
  private sayToHer(note: string): void { this.waitsForHer = true; this.set({}); this.live!.say(appNote(note)); this.knowsAll(); }
  /** Something she only has to know. */
  private tellHer(note: string): void { if (this.live) { this.live.tell(note); this.knowsAll(); } }
  private knowsAll(): void { this.untold.clear(); Object.assign(this.spoken, { seen: this.onList(), hand: this.handNo }); }

  // ── The talk ──
  /** Have a key ready, so that the line is open a second after the tap. */
  prepare(): void {
    const book = this.deps.book();
    if (this.s.line !== "off" || !book.online) return;
    const what = JSON.stringify([book.brief, this.deps.voiceId()]);
    if (this.spare?.for === what) return;
    const spare = { for: what, key: this.deps.key(book.brief, this.deps.voiceId(), this.deps.refused?.list() ?? []).catch(() => null) };
    this.spare = spare;
    void spare.key.then((k) => { setTimeout(() => { if (this.spare === spare) this.spare = null; }, k ? Math.max(0, k.openBy - this.now() - 20_000) : NO_KEY_MS); });
  }

  /** The microphone, by a tap: call it inside the tap itself, or a phone gives no sound. `called`: by her name; what follows it may be on its way already. */
  talk(called: Called = false): void {
    if (this.s.line !== "off" || this.s.mic !== "off") return;
    if (!this.deps.book().online) { this.trouble({ text: saidDeaf, form: true }); return; }
    const ctx = this.deps.wake();
    if (!ctx) { this.trouble({ text: "The mic does not work on this phone. Type below." }); return; }
    this.ending = false; this.waitsForHer = false; this.gate = new EchoGate(); this.note = false;
    this.rec.cut();
    this.listens();
    this.heardAt = this.herAt = this.aliveAt = this.openingAt = this.now();
    this.voice = this.deps.voice(ctx, (on) => {
      if (!on) {
        this.greeting = false; this.herAt = this.now();
        // What she feels is still in her face when she has said it.
        if (this.feel && this.feel.until > this.now()) this.feels(this.feel.mood);
      }
      this.set({ speaking: on });
    });
    const mic = this.mic = this.deps.mic((p) => this.piece(p), () => {
      if (this.mic !== mic) return;
      this.stop();
      this.trouble({ text: "The phone stopped the mic. Tap it again and talk." });
    });
    this.set({ line: "opening", mic: "on" });
    this.deps.onLine?.(true);
    this.clock = setInterval(() => this.tick(), 1000);
    const known = this.deps.micKnown();
    if (known) this.dial();
    mic.open(ctx).then(() => {
      if (this.mic !== mic) return;
      if (this.s.items.some((i) => i.who === "note" && i.mic)) this.set({ items: this.s.items.filter((i) => i.who !== "note" || !i.mic) });
      void this.hello(called);
      if (!known) this.dial();
    }, (e: { why?: string }) => {
      if (this.mic !== mic) return;
      this.stop();
      this.trouble(e?.why === "denied" ? { text: "The mic is off", mic: true } : { text: "The mic did not open. If another app is using it, close that and tap again." });
    });
  }

  private async hello(called: Called): Promise<void> {
    const voice = this.voice;
    if (called === "answered") return;
    // "Hey Nidhi, petrol ki 500": she does not say hello over it.
    if (called) { await new Promise((r) => setTimeout(r, CALLED_MS)); if (this.voice !== voice || this.rec.spoke) return; }
    // In the middle of a conversation nobody says hello again.
    if (this.deps.quiet?.() || this.s.items.some((i) => i.who === "her") && this.now() - Math.max(this.savedAt, this.leftAt) < 10 * 60_000) return;
    try {
      const file = await this.deps.hello(this.deps.voiceId());
      if (!file || this.voice !== voice || !voice || voice.sounding() || this.s.hearing || this.deps.quiet?.()) return;
      this.greeting = true;
      await voice.file(file);
    } catch { this.greeting = false; }
  }

  private dial(): void {
    const { brief } = this.deps.book(), id = this.deps.voiceId();
    const spare = this.spare?.for === JSON.stringify([brief, id]) ? this.spare.key : null;
    this.spare = null;
    this.openingAt = this.now();
    const live = this.live = new LiveTalk(this.events(), { key: (skip) => this.deps.key(this.deps.book().brief, id, skip), recap: () => this.recap(), back: () => this.back(), refused: this.deps.refused, Socket: this.deps.Socket, now: this.now });
    const recap = this.recap();
    // A picture's words may be in it, and nobody has spoken in this talk yet.
    if (recap) { live.tell(`Before this talk: ${recap}`); this.unheard = true; }
    if (this.s.drafts.length > 0) live.tell(this.onScreen());
    void Promise.resolve(spare).then((key) => live.open(key));
  }

  /** The last things said and done, in a few lines. */
  private recap(): string {
    return this.s.items.slice(-9).flatMap((i) => (i.who === "me" && i.text ? [`They: ${i.text}`] : i.who === "her" ? [`You: ${i.text}`] : i.who === "saved" ? [`${i.undone ? "Undone" : "Saved"}: ${told(i.lines)}`] : [])).join(" | ").slice(-1200);
  }

  /** The line was gone and is there again: what waits on the screen, and what was said that she never answered, in the person's own voice. */
  private back(): { note: string; sound: Int16Array[] } {
    const waits = this.s.drafts.length > 0;
    if (waits) this.knowsAll();
    return { note: waits ? `The line was gone for a moment. ${this.onScreen()}` : "", sound: this.rec.spoke ? this.rec.unheard(MOST_HELD) : [] };
  }

  private events(): LiveEvents {
    return {
      ready: (again) => { if (again) { this.herAt = this.now(); this.waitsForHer = this.rec.spoke; } this.set({ line: "on" }); },
      waiting: () => { this.waitsForHer = false; this.openingAt = this.now(); this.set({ line: "again" }); },
      heard: (text) => {
        const more = text !== this.heardNow;
        this.heardAt = this.now();
        this.heardNow = text;
        const words = tenglish(text);
        this.rec.said(words);
        if (!words) return;
        if (more) this.unheard = false;
        const last = tenglish(text.slice(this.heardBefore ?? 0).trim()), her = this.deps.book().brief.her;
        this.stopsSoon(saysStop(last, her));
        this.leaves = saysBye(last, her);
        // She had said goodbye, and there is something more.
        if (this.ending && !this.leaves && !this.spoken.tools.includes("end_talk")) this.ending = false;
        if (this.nowMe) this.change(this.nowMe, { text: words } as Partial<Item>);
        else {
          this.nowMe = ++this.ids;
          const item: Item = { id: this.nowMe, who: "me", text: words, spoken: true }, at = this.s.items.findIndex((i) => i.id === this.nowHer);
          // Her answer may be here before the words it answers.
          this.set({ items: at < 0 ? [...this.s.items, item].slice(-MOST_ITEMS) : [...this.s.items.slice(0, at), item, ...this.s.items.slice(at)] });
        }
      },
      spoke: (on) => { this.heardAt = this.now(); this.waitsForHer = !on; this.set({}); },
      voice: (pcm) => {
        this.heardBefore ??= this.heardNow.length;
        if (this.stopping) return;
        this.waitsForHer = false; this.aliveAt = this.now(); this.rec.answers();
        if (this.deps.quiet?.()) { this.herAt = this.now(); this.set({}); } else this.voice?.push(pcm);
      },
      said: (text) => {
        this.heardBefore ??= this.heardNow.length;
        if (this.stopping) return;
        this.rec.answers();
        // "300 … 350": an amount is written once she has said all of it.
        const words = tenglish(text, true);
        if (!words) return;
        if (this.nowHer) this.change(this.nowHer, { text: words } as Partial<Item>); else this.nowHer = this.push({ who: "her", text: words, spoken: true });
      },
      cut: () => { this.duckedAt = 0; this.voice?.stop(); },
      tool: async (name, args) => { const a = await this.tool(name, args, this.spoken); this.known.push(...numbersOf(a.tell)); return a.tell; },
      turn: (done) => { void this.turn(done); },
      closed: (why) => {
        this.live = null;
        if (why === "end") return;
        // What was said and not answered is not lost: it goes as a recording.
        if (this.s.mic === "on" && (why === "busy" || this.rec.spoke)) return this.asNote();
        this.stop();
        this.trouble({ text: this.s.drafts.length > 0 ? "The line was lost. If the card is right, tap Save." : "The line was lost. Tap the mic and say it again." });
      },
    };
  }

  private async turn(done: TurnDone): Promise<void> {
    const x = this.spoken;
    x.words = `${x.words} ${done.heard}`.trim(); this.heardNow = ""; this.heardBefore = null;
    if (this.leaves && !done.cut) { this.leaves = false; this.ending = true; }
    this.nowMe = 0;
    this.waitsForHer = false;
    if (!done.said) {
      // A tool's answer is on its way to her, or somebody went on speaking: her words to it come later. Else it was not for her.
      if (x.tools.length > 0 || done.cut) this.rec.next(); else { this.rec.over(); this.listens(); }
      return this.set({});
    }
    const said = tenglish(done.said);
    if (this.nowHer) this.change(this.nowHer, { text: said } as Partial<Item>);
    this.nowHer = 0;
    this.ends(x, said, this.rec.over());
    this.remember(inLetters(x.words) || "[A note of the app.]", said);
    this.known.push(...numbersOf(inLetters(x.words)));
    this.asked = this.s.drafts.length > 0 && !this.s.drafts.some(missingIn) && askedToSave(said);
    this.listens();
    this.set({});
    await this.guard(x, said);
  }

  /** She is never the one who decides that something is saved. */
  private async guard(x: Exchange, said: string): Promise<void> {
    if (x.saved || this.writing || this.form !== null) return;
    // A yes from before the picture is not one to what the picture says.
    const yes = !this.unheard && yesOrNo(x.words) === "yes";
    // "Pettanu" is true of a reminder.
    const claims = claimsSaved(said) && !x.tools.includes("remind_me"), drafts = this.s.drafts;
    if (drafts.length > 0 && yes && (x.asked || claims) && x.drafted < 0 && drafts.every((d) => !missingIn(d) && x.seen.has(d.id ?? 0))) {
      const r = await this.save();
      if (r.tell.saved) this.live?.tell("The app has saved it now and the screen shows it. Do not speak of it again.");
      else this.live?.say(appNote(`It could not be saved: ${String(r.tell.error)} Tell them in a few words.`));
      return;
    }
    // Set right once, and again only for another amount.
    if (!claims || (this.corrected && !numbersOf(inLetters(x.words)).some((n) => n >= 10)) || (drafts.length === 0 && this.stands())) return;
    this.corrected = true;
    const earlier = this.last ? ` What was saved before (${told(this.last.lines)}) is in the book: if you only meant that, leave it at that.` : "";
    this.live?.say(appNote(drafts.length > 0
      ? `Nothing is saved yet: the drafts are still on the screen. Say so in a few words and ask again whether to save.${earlier}`
      : `Nothing was put on the screen and nothing is saved. Call draft_entries with what they told you, then ask whether to save it.${earlier}`));
  }

  /** 40 ms of the microphone. */
  private piece(piece: Int16Array): void {
    const level = loudness(piece), muted = this.s.mic === "muted";
    this.meLevel += (Math.min(1, level * 7) - this.meLevel) * (level * 7 > this.meLevel ? 0.6 : 0.2);
    if (this.s.mic === "off") return;
    const hers = !muted && !!this.voice?.sounding(0.25);
    const { send, spoke } = muted ? { send: [SILENCE], spoke: false } : this.gate.push(piece, hers);
    const theirs = !muted && (!hers || spoke);
    if (theirs && level > SPEECH) this.heardAt = this.now();
    if (theirs) for (const p of send) this.rec.hear(p);
    if (spoke && !this.duckedAt) { this.duckedAt = this.now(); this.voice?.duck(true); }
    // Google did not take it for speech (a cough, a door): she goes on as before.
    else if (this.duckedAt && this.now() - this.duckedAt > 1_300) { this.duckedAt = 0; this.voice?.duck(false); }
    const hearing = theirs && this.now() - this.heardAt < 450 && level > SPEECH / 3;
    if (hearing !== this.s.hearing) this.set({ hearing });
    if (!this.note) for (const p of send) this.live?.hear(p);
    else if (this.rec.spoke && (this.rec.still > NOTE_QUIET || this.rec.full)) this.sendNote();
  }

  // ── A recorded note, when no line can be opened ──
  /** The microphone stays on; what was said and not answered is the beginning of the note. */
  private asNote(): void {
    const live = this.live;
    this.live = null;
    live?.close();
    this.note = true; this.waitsForHer = false; this.nowMe = 0; this.nowHer = 0;
    this.heardAt = this.now();
    this.set({ line: "off", mic: "note" });
  }
  /** "Done": the note goes to her as one recording. */
  sendNote(): void {
    if (!this.note) return;
    const own = this.rec.take(), made = recordingOf([own]);
    this.stop();
    if (!made) { this.trouble({ text: "Nothing was heard. Tap the mic and say it again." }); return; }
    const bubble = this.push({ who: "me", text: `Voice note · ${Math.max(1, Math.round(made.spoken.seconds))} s`, spoken: true });
    this.send({ own, bubble, parts: [{ text: "[A voice note. Put its words into 'heard'.]" }, { inlineData: { mimeType: "audio/wav", data: toBase64(made.data) } }] });
  }
  /** Its words, once she has written them down. */
  private heardNote(m: Sent, words: string): void {
    if (!m.bubble) return;
    this.change(m.bubble, { text: words } as Partial<Item>);
    m.words = words;
    if (m.own) m.own.words = [{ text: words }];
  }

  mute(on: boolean): void {
    if (this.s.mic !== "on" && this.s.mic !== "muted") return;
    this.heardAt = this.aliveAt = this.now();
    this.set({ mic: on ? "muted" : "on", hearing: false });
    if (on) this.live?.hush();
  }

  /** Her voice was just switched off: also in the middle of a word. */
  quieted(): void { if (this.deps.quiet?.()) this.voice?.stop(); }

  /** "Stop", "aapey", "shut down": her voice is silent at once, and the mic goes off unless it was only the beginning of a sentence. */
  private stopsSoon(on: boolean): void {
    clearTimeout(this.stopping);
    this.stopping = undefined;
    if (!on) return;
    this.voice?.stop();
    this.stopping = setTimeout(() => this.stopsNow(), STOP_MS);
  }
  /** What waits to be saved stays on the screen; that the mic is off is written there, nobody says it. */
  private stopsNow(): void {
    this.stop();
    this.push({ who: "note", text: "Mic is off. Tap it to talk again.", calm: true });
  }

  /** Every second: is there still a talk? */
  private tick(): void {
    const now = this.now();
    if (this.voice?.sounding()) { this.herAt = this.aliveAt = now; return; }
    // The phone knows that there is no internet long before the line does.
    if (this.s.line === "on" && !this.deps.book().online) { this.live?.redial(); return; }
    const quiet = now - Math.max(this.heardAt, this.herAt);
    // She has said goodbye. What still waits to be saved keeps the room open.
    if (this.ending && quiet > 1_200) { this.stop(); if (this.s.drafts.length === 0 && !this.unsent) this.deps.onOver?.(); return; }
    if (this.s.line === "opening" || this.s.line === "again") {
      // What was said meanwhile goes another way; and nobody is left to look at "connecting" either, whether they have spoken or not.
      if (now - this.openingAt > (this.rec.spoke ? LINE_MS : SILENT_LINE_MS) && this.s.mic === "on") this.asNote();
      return;
    }
    if (this.s.busy || this.s.saving) return;
    if (this.waitsForHer && quiet > 12_000) { this.waitsForHer = false; this.set({}); }
    if (now - this.aliveAt > ALONE_MS) { this.stop(); this.push({ who: "note", text: "Nobody was talking to me, so I turned the mic off. Tap it to talk again.", calm: true }); return; }
    const done = this.savedAt > 0 && now - this.savedAt < 60_000 && this.s.drafts.length === 0;
    if (quiet > (this.s.mic === "muted" ? MUTED_MS : done ? DONE_MS : QUIET_MS)) { const over = allDone(this.s) && !this.unsent; this.stop(); if (over) this.deps.onOver?.(); }
  }
  /** Somebody is at it without a word: they write, or choose a photo (`ms`: that takes a while). */
  here(ms = 0): void { this.heardAt = this.aliveAt = this.now() + ms; }

  /** "End", her room closed, another app opened. What was said into a note or while the line was still being opened is not thrown away: it goes to her as a recording. */
  end(): void {
    if (this.s.line === "opening" && this.s.mic === "on" && this.rec.spoke) this.asNote();
    if (this.note && this.rec.spoke) this.sendNote(); else this.stop();
  }
  /** The microphone and the line go off; the conversation stays. */
  stop(): void {
    if (this.s.line === "off" && this.s.mic === "off") return;
    clearInterval(this.clock);
    clearTimeout(this.stopping);
    this.stopping = undefined; this.leaves = false; this.heardBefore = null;
    const { live, mic, voice } = this;
    this.live = null; this.mic = null; this.voice = null;
    live?.close(); mic?.close(); voice?.close();
    this.rec.cut();
    this.listens();
    this.note = false; this.nowMe = 0; this.nowHer = 0; this.waitsForHer = false; this.greeting = false; this.duckedAt = 0; this.meLevel = 0; this.typedNext = "";
    this.untold.clear();
    this.leftAt = this.now();
    this.set({ line: "off", mic: "off", speaking: false, hearing: false });
    this.deps.onLine?.(false);
  }

  /**
   * To be kept on this phone: the conversation in words until the day is over, and what waits to be saved until it is saved or taken away (a phone closes
   * an app in the background without asking). No picture, no recording.
   */
  memory(): string | null {
    const items = this.s.items.filter((i) => i.who === "me" || i.who === "her" || i.who === "saved").slice(-30).map((i) => ({ ...i, ...(i.who === "me" ? { picture: undefined, text: i.text || "Photo" } : i.who === "saved" ? { now: undefined } : {}) }));
    // On their way into the book they do not wait any more: closed at that moment, they are not offered a second time.
    const drafts = this.writing ? [] : this.s.drafts.filter((d) => d.id !== this.sending);
    return items.length + drafts.length > 0 ? JSON.stringify({ day: this.deps.book().today, items, history: this.history, known: this.known.slice(-120), drafts }) : null;
  }
  /** Opened again the same day: she goes on where it stopped. On a later day only what still waits is there. False when there is nothing. */
  recall(kept: string | null): boolean {
    if (!kept || this.s.items.length > 0 || this.s.drafts.length > 0) return false;
    try {
      const was = JSON.parse(kept) as { day?: string; items?: Item[]; history?: Turn[]; known?: number[]; drafts?: unknown }, book = this.deps.book();
      const drafts = keptDrafts(was.drafts, book).map((d) => ({ ...d, id: ++this.draftIds })), same = was.day === book.today && Array.isArray(was.items) && was.items.length > 0;
      if (same) this.goesOn(was.items!, was.history, was.known);
      if (drafts.length > 0) {
        this.setDrafts(drafts);
        const words = this.draftWords(), end = this.s.items[this.s.items.length - 1];
        // Her question is still the last thing said, or she asks it again.
        if (end?.who === "her" && /\?/.test(end.text)) this.asked = !drafts.some(missingIn) && askedToSave(end.text); else this.her(words);
      }
      return same || drafts.length > 0;
    } catch { return false; }
  }
  private goesOn(were: Item[], history?: Turn[], known?: number[]): void {
    this.history = Array.isArray(history) ? history : [];
    this.known = Array.isArray(known) ? known : [];
    const items = were.filter((i) => (i.who === "saved" ? Array.isArray(i.lines) && Array.isArray(i.refs) : typeof (i as { text?: unknown }).text === "string")).map((i) => ({ ...i, id: ++this.ids }));
    this.set({ items });
    const at = items.map((i) => i.who === "saved" && !i.undone).lastIndexOf(true), last = items[at];
    if (last?.who === "saved") this.last = { item: last.id, refs: last.refs, lines: last.lines, drafts: [], told: [], after: items.slice(at).flatMap((i) => (i.who === "me" ? [i.text] : [])).join(" ") };
  }

  /** A new conversation; what was saved stays saved. */
  forget(): void {
    this.stop();
    this.epoch++;
    this.queue = Promise.resolve(); this.inLine = 0; this.failed.clear();
    this.history = []; this.known = []; this.from = undefined; this.last = null; this.waiting = null; this.asked = false; this.gone.clear();
    this.setDrafts([]);
    this.listens();
    this.set({ items: [], busy: false });
  }
}
