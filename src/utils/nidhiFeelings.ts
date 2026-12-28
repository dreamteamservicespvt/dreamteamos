/**
 * ── What Nidhi's face says (2026-12-25, owner: "her mouth moving looks bad; she need not speak. Expressions that go with what the person says") ──
 *
 * Her voice is heard, her lips rest, and her face answers: she listens, counts, doubts, is glad, is sorry. Each expression is a short silent film of her that
 * begins and ends in the same pose, so any one can follow any other. Here is which one, and nothing else: no React, no film, no sound.
 *
 *   `cuesOf`   what has just happened on the screen (words heard, a draft, a saving, trouble) → which feelings suit it, the best first;
 *   `Director` what is seen next: a cue while it is fresh, else what goes with what she is doing; never the same one twice in a short while.
 */

import { ASKED, BETWEEN, FACE_ONLY, MORE, MOVES, SOON, type Move } from "./nidhiMoves.js";

/** Every film there is: its name is its file. `hands`: made with the hands too, so it is not for the small round picture. */
export const FEELINGS = {
  listen: ["listen", "listen-nod", "listen-tilt", "listen-goon", "listen-lean", "listen-smile", "listen-serious"],
  think: ["think", "think-up", "think-side", "think-chin", "think-temple", "count-fingers", "count-air", "count-eyes", "read-down", "read-close", "write-down", "idea", "got-it"],
  doubt: ["doubt-brow", "doubt-lips", "confused", "suspicious", "ask-palm", "shrug", "cannot-hear", "which-one", "wait-palm"],
  tell: ["tell-soft", "tell-bright", "tell-calm", "tell-palm", "tell-below", "tell-point", "yes", "no"],
  done: ["thumbs-up", "ok-sign", "dust-hands", "heart-hand", "promise"],
  happy: ["happy", "smile-big", "laugh", "giggle", "clap", "fist-pump", "wow", "proud", "shy", "wink", "relief", "yummy", "tease"],
  wow: ["big-eyes", "shock", "whistle", "really"],
  caring: ["caring", "ayyo", "sad", "worried", "wince", "sorry", "comfort", "courage", "sigh"],
  idle: ["idle", "idle-breath", "idle-hair", "idle-bangles", "idle-window", "sleepy", "secret"],
  greet: ["hello", "wave", "welcome"],
  move: MOVES,
} as const;
export type Family = keyof typeof FEELINGS;
export type Feeling = (typeof FEELINGS)[Family][number];
export const EVERY_FEELING = Object.values(FEELINGS).flat() as Feeling[];
const FAMILY = new Map<Feeling, Family>((Object.keys(FEELINGS) as Family[]).flatMap((f) => FEELINGS[f].map((x): [Feeling, Family] => [x, f])));
export const familyOf = (f: Feeling): Family => FAMILY.get(f)!;

/** Below her chin: in the small round picture nothing of the gesture would be seen, only an arm. */
export const WITH_HANDS: ReadonlySet<Feeling> = new Set<Feeling>(["hello", "count-fingers", "ask-palm", "shrug", "wait-palm", "dust-hands", "heart-hand", "clap", "fist-pump", "relief", "shock", "sorry", "courage", "tell-palm", "tell-below", "idle-bangles", "wave", ...MOVES.filter((m) => !FACE_ONLY.includes(m))]);
/** Quiet ones: something that matters may come in over them. The others are seen to their end. */
const QUIET: ReadonlySet<Family> = new Set<Family>(["idle", "listen", "tell"]);
export const isQuietFilm = (f: Feeling): boolean => QUIET.has(familyOf(f)) && !WITH_HANDS.has(f);

// ── What was said ──

type Rule = [test: RegExp, suits: Feeling[]];
const w = (words: string): RegExp => new RegExp(`(?:^|[^a-z])(?:${words})`, "i");
/** Tenglish as `tenglish()` writes it and as people type it, and English. The first rule that fits is taken: feelings about people stand before money, money before small things. */
const HEARD: Rule[] = [
  [w("ha ?ha|he ?he|lol\\b|joke|jok\\b|navv|funny|comedy"), ["laugh", "giggle", "smile-big"]],
  [w("chanipo|died|death|accident|hospital|icu\\b"), ["sad", "worried", "comfort"]],
  [w("fever|jwaram|jvaram|doctor|medicine|mandulu|baledu|baaledu|baagaledu|bagaledu|sick\\b|ill\\b"), ["worried", "comfort", "caring"]],
  [w("tension|stress|alasi|tired|kashtam|kastam|kashta|badha|baadha|bayam|worr"), ["comfort", "courage", "caring"]],
  [w("loss\\b|nashtam|nastam|nashta|poyindi|poyayi|pogottu|lost\\b|stolen|dongat|cheat|mosam|fraud"), ["ayyo", "sad", "wince", "worried"]],
  [w("congrat|birthday|puttina ?roju|pelli|wedding|festival|panduga|pandaga|christmas|sankranti|ugadi|diwali|deepavali"), ["clap", "smile-big", "wow"]],
  [w("thank|thanks|dhanyavad"), ["heart-hand", "shy", "smile-big"]],
  [w("super|baagundi|bagundi|baavundi|bavundi|great\\b|nice\\b|good job|excellent|andam|beautiful|cute"), ["shy", "smile-big", "wink"]],
  [w("evariki cheppa|evvariki cheppa|secret|rahasy|don'?t tell"), ["secret", "wink", "promise"]],
  [w("tappu|thappu|wrong|kaadu\\b|kadu\\b|mistake|not that|adi kaad"), ["sorry", "got-it", "listen-serious"]],
  [w("gurthu|gurtu|remind|marchipo|forget|forgot"), ["think-temple", "write-down", "promise"]],
  [w("good night|nidra|sleep"), ["sleepy", "wave"]],
  [w("bye\\b|good ?bye|velthu|veltunn|vellosta|vellostha|see you"), ["wave", "smile-big"]],
  [w("hello|hai\\b|hey\\b|hi\\b|namast|good morning|good evening"), ["welcome", "smile-big"]],
  [w("order vach|sale ayy|deal|new client|kotha client|kottha client|profit|laabham|labham|target"), ["fist-pump", "clap", "proud"]],
];
/** So many of them, from the first on, go before what she is asked to do: a joke that was told, and everything sad. */
const SAD_ONES = 5;
/** What the money was for, when it is a small everyday thing. */
const FOR: Rule[] = [
  [w("tea\\b|chai\\b|chay\\b|coffee|kaafi|kapi|biryani|biriyani|lunch|dinner|tiffin|food|snack|sweet|juice|ice ?cream|bhojan|swiggy|zomato"), ["yummy", "listen-smile"]],
  [w("emi\\b|loan|appu|interest|vaddi|vaddee|tax\\b|gst\\b|fine\\b|penalty"), ["sigh", "listen-serious", "wince"]],
  [w("rent\\b|adde|current bill|electricity|power bill"), ["sigh", "listen-nod"]],
];
const CAME = w("vachi|vach?a|vacch?a|vochi|vocch?i|received|credit|income|aadayam|adayam|icharu|ichcharu|collected|paid me|paid us");
const QUESTION = /\?|(?:^|[^a-z])(entha|enta|enti|emiti|enduku|ekkada|eppudu|ela|evaru|evariki|enni|chupinchu|choopinchu|how|what|why|when|where|which|who|show)(?![a-z])/i;
const NOT_HEARD = w("vinapada|vinipincha|ardham kaale|artham kaale|ardham kale|malli chep|didn'?t (hear|catch)|say (it|that) again|could not hear");

/** The rupees in what was said: at least ten, never a year or a day. */
const amountsIn = (text: string): number[] =>
  [...text.matchAll(/(₹\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k\b|lakhs?|lakh|lakshal?u?|veyy?[ai]l?u?|crores?|kotl?[aiu]*)?/gi)].flatMap((m) => {
    const unit = (m[3] ?? "").toLowerCase(), times = !unit ? 1 : unit[0] === "k" && unit !== "k" ? 1e7 : unit[0] === "c" ? 1e7 : unit[0] === "l" ? 1e5 : 1e3;
    const n = Number(m[2].replace(/,/g, "")) * times;
    return Number.isFinite(n) && n >= 10 && (m[1] || unit || !(n >= 1990 && n <= 2100)) ? [n] : [];
  });

export const LARGE = 10_000, HUGE = 1_00_000;
/** How an amount looks in a face. */
export function overAmount(amount: number, came: boolean): Feeling[] {
  if (came) return amount >= HUGE ? ["wow", "clap", "fist-pump", "smile-big"] : amount >= LARGE ? ["fist-pump", "happy", "smile-big", "proud"] : ["smile-big", "happy", "listen-smile"];
  return amount >= HUGE ? ["shock", "big-eyes", "whistle"] : amount >= LARGE ? ["big-eyes", "whistle", "really", "wince"] : [];
}

/** What suits the words a person has just said. Empty: she goes on listening. */
export function feelingsOfHeard(text: string): Feeling[] {
  const amounts = amountsIn(text), heard = HEARD.findIndex(([test]) => test.test(text));
  // "Dance cheyyi" is for her body; "train ticket 500" is money. And whoever is ill or has lost something sees no dance.
  if (amounts.length === 0 && (heard < 0 || heard >= SAD_ONES)) {
    const asked = ASKED.find(([test]) => test.test(text));
    if (asked) return [...asked[1], ...(heard < 0 ? [] : HEARD[heard][1])];
  }
  if (heard >= 0) return HEARD[heard][1];
  const came = CAME.test(text), most = Math.max(0, ...amounts);
  if (amounts.length > 0) {
    const big = overAmount(most, came);
    if (big.length > 0) return big;
    if (amounts.length > 1) return ["count-fingers", "count-eyes", "count-air"];
  }
  for (const [test, suits] of FOR) if (test.test(text)) return suits;
  if (/(?:^|[^a-z])(malli|again|maro)(?![a-z])/i.test(text)) return ["tease", "listen-smile"];
  if (QUESTION.test(text)) return ["think-up", "think-chin", "think-side", "think-temple"];
  return amounts.length > 0 ? ["listen-nod", "yes", "got-it"] : [];
}

/** What suits what she says herself. */
const SAID: Rule[] = [
  [NOT_HEARD, ["cannot-hear", "confused"]],
  [w("ayyo|ayyayyo|paapam|papam"), ["ayyo", "wince", "caring"]],
  [w("sorry|kshamin"), ["sorry", "caring"]],
  [w("abba|super|congrat|vah\\b|wow|bhale"), ["smile-big", "clap", "happy", "fist-pump"]],
  [w("haha|navv"), ["laugh", "giggle"]],
  [w("parava ?ledu|paravaaledu|tension vaddu|kangaru|don'?t worry"), ["comfort", "promise", "courage"]],
  [w("okka nimisham|oka nimisham|one moment|aagandi"), ["wait-palm", "think-side"]],
  [w("e account|ye account|cash na|bank na|leda bank|which account|which one"), ["which-one", "ask-palm", "doubt-brow"]],
  [w("telusu kaadu|teleedu|theliyadu|teliyadu|naaku teliya|i do not know|i don'?t know"), ["shrug", "doubt-lips"]],
  [w("save (chesa|chesesa|ayy|ayi)|raasesa|rasesa|pettesa|saved"), ["ok-sign", "thumbs-up", "promise"]],
  [w("(malli|inko|maro) (tea|coffee|sari|saari)"), ["tease", "wink"]],
  [w("bye\\b|velli randi|see you|good night"), ["wave", "smile-big"]],
  [w("ledu\\b|kaadu\\b|no\\b"), ["no", "tell-calm"]],
  [w("avunu|correct\\b|yes\\b|sare\\b|ok\\b"), ["yes", "tell-bright"]],
];
export function feelingsOfSaid(text: string): Feeling[] {
  for (const [test, suits] of SAID) if (test.test(text)) return suits;
  if (/\?\s*$/.test(text)) return /save|cheyana|chesey|raayana|pettana/i.test(text) ? ["ask-palm", "listen-goon", "doubt-brow"] : ["listen-goon", "doubt-brow", "ask-palm"];
  return amountsIn(text).length > 0 ? ["tell-below", "tell-point", "tell-palm"] : [];
}

// ── What happened ──

/** What this reads of a talk; `services/nidhi/nidhi` has more in it. */
export interface Seen {
  items: readonly SeenItem[];
  drafts: readonly { id?: number; kind: string; amount?: number | null; twin?: unknown }[];
  busy: boolean;
}
export interface SeenItem { id: number; who: string; text?: string; calm?: boolean; picture?: string; undone?: boolean; card?: { type: string }; lines?: readonly { kind: string; amount: number }[] }
/** `weight`: 3 has happened (saved, trouble), 2 was said, 1 goes along with it. */
export interface Cue { suits: Feeling[]; weight: 1 | 2 | 3; /** Somebody asked her to do it: it may still have to be fetched, and is waited for. */ asked?: boolean; /** Nobody answers, a line is gone: it is written there, and takes away nothing she was asked for. */ trouble?: boolean }

/** The words that are new since the last look; one word further on is read again, because it was half of a word then. */
const fresh = (was: string, now: string): string => {
  if (!was || !now.startsWith(was.slice(0, 12))) return now;
  let i = 0;
  while (i < was.length && was[i] === now[i]) i++;
  return now.slice(Math.max(0, now.lastIndexOf(" ", Math.max(0, i - 1))));
};

/** "High" and then "five": what she is asked to do may come in two pieces, so all of it is read as well. */
export const asksMove = (of: Feeling[]): boolean => of.length > 0 && familyOf(of[0]) === "move";
function heardIn(was: string, now: string): Feeling[] {
  const whole = feelingsOfHeard(now);
  return asksMove(whole) && !asksMove(feelingsOfHeard(was)) ? whole : feelingsOfHeard(fresh(was, now));
}

export function cuesOf(was: Seen, now: Seen): Cue[] {
  const cues: Cue[] = [], before = new Map(was.items.map((i) => [i.id, i]));
  const add = (suits: Feeling[], weight: Cue["weight"]) => { if (suits.length > 0) cues.push({ suits, weight, ...(familyOf(suits[0]) === "move" && { asked: true }) }); };
  for (const i of now.items) {
    const old = before.get(i.id);
    if (old === i) continue;
    if (i.who === "me") {
      if (i.picture && !old) add(["read-close", "read-down"], 2);
      if (i.text && i.text !== old?.text) add(heardIn(old?.text ?? "", i.text), 2);
    } else if (i.who === "her") {
      if (i.text && i.text !== old?.text) add(feelingsOfSaid(fresh(old?.text ?? "", i.text)), 1);
    } else if (i.who === "saved") {
      if (old) { if (i.undone && !old.undone) add(["got-it", "promise"], 3); continue; }
      const lines = i.lines ?? [], came = Math.max(0, ...lines.filter((l) => l.kind === "income").map((l) => l.amount)), spent = Math.max(0, ...lines.filter((l) => l.kind === "expense").map((l) => l.amount));
      add(came > 0 ? overAmount(came, true) : spent >= LARGE ? ["sigh", "wince", "promise"] : ["thumbs-up", "ok-sign", "dust-hands", "wink", "proud"], 3);
    } else if (old) continue;
    else if (i.who === "note" && i.calm) add(["got-it", "promise", "smile-big"], 3);
    else if (i.who === "note") cues.push({ suits: ["worried", "sorry", "shrug", "caring"], weight: 3, trouble: true });
    else if (i.who === "dropped") add(["promise", "got-it"], 3);
    else if (i.who === "card") add(i.card?.type === "notes" ? ["idea", "write-down"] : ["tell-below", "tell-palm", "got-it"], 1);
  }
  const known = new Set(was.drafts.map((d) => d.id)), came = now.drafts.filter((d) => !known.has(d.id));
  if (came.length > 0) {
    add(came.some((d) => d.twin) ? ["suspicious", "doubt-brow", "really"] : came.some((d) => !d.amount) ? ["doubt-lips", "confused", "ask-palm"]
      : came.length > 1 ? ["count-fingers", "count-eyes", "write-down"] : ["write-down", "got-it", "tell-below"], 2);
  }
  return cues.sort((a, b) => b.weight - a.weight);
}

// ── What is seen next ──

/** What she is doing. */
export type Doing = "idle" | "listen" | "think" | "tell" | "hello" | "happy" | "caring";
const BASE: Record<Doing, { rest: Feeling; between: Feeling[]; /** So many films of rest before one of the others. */ rests: number }> = {
  idle: { rest: "idle", between: ["idle-breath", "idle-window", "idle-hair", "listen-smile", "idle-bangles"], rests: 2 },
  listen: { rest: "listen", between: ["listen-nod", "listen-tilt", "listen-goon", "listen-smile", "listen-lean"], rests: 0 },
  think: { rest: "think", between: ["think-side", "think-chin", "count-eyes", "think-up", "read-down", "think-temple", "count-air"], rests: 0 },
  tell: { rest: "tell-soft", between: ["tell-bright", "tell-calm", "tell-palm", "tell-soft", "tell-point", "listen-smile"], rests: 0 },
  hello: { rest: "welcome", between: ["smile-big", "tell-bright", "listen-smile", "tell-soft"], rests: 0 },
  happy: { rest: "happy", between: ["smile-big", "listen-smile", "wink", "proud"], rests: 0 },
  caring: { rest: "caring", between: ["comfort", "listen-serious", "worried", "sigh"], rests: 0 },
};
/** A cue is for the moment it belongs to: later her face would answer something long past. */
export const FRESH_MS = 3_000;
/** What she was asked to do is no reaction: it is still right after the words "yes, look". */
export const ASKED_MS = 12_000;
const lasts = (c: Cue): number => (c.asked ? ASKED_MS : FRESH_MS);
/** Each one, and behind it the moves that say the same. */
const widened = (suits: readonly Feeling[]): Feeling[] => [...new Set(suits.flatMap((f): Feeling[] => [f, ...(MORE[f] ?? [])]))];
/** So many films back nothing is shown again, if there is a choice. */
const BACK = 5;

export class Director {
  private cue: { cue: Cue; at: number } | null = null;
  private seen: Feeling[] = [];
  private rested = 0;
  private met = false;
  /** One dance is over in four seconds: she adds a second one. */
  private encore: Feeling[] = [];
  /** What is on now was asked for: she is to be seen whole (`Face`, `onWhole`). */
  asked = false;
  /** `has`: this film is on the phone. */
  constructor(private readonly has: (f: Feeling) => boolean, private readonly random: () => number = Math.random) {}

  /** Something happened. The weightier one stays; of two alike the later one. */
  tell(cues: Cue[], at: number): void {
    const best = cues[0];
    if (!best) return;
    const held = this.fresh(at);
    // She was asked to dance, and says "sare" meanwhile, or hears one more word, or nobody at Google answers: she dances all the same.
    if (held?.asked && !best.asked && (best.weight < 3 || best.trouble)) return;
    if (best.weight >= (held?.weight ?? 0)) this.cue = { cue: best, at };
  }
  /** It cannot wait for the end of what is on. */
  presses(on: Feeling | null, at: number): boolean {
    return this.waits(at) && (!on || isQuietFilm(on));
  }
  /** Something wants to be answered, and what is on goes on. */
  waits(at: number): boolean {
    const cue = this.fresh(at);
    return !!cue && cue.weight > 1 && (!cue.asked || cue.suits.some(this.has));
  }
  /** She was asked for something that is done with the whole body, and the film is here. */
  shows(at: number): boolean {
    const cue = this.fresh(at);
    return (!!cue?.asked && cue.suits.some(this.has)) || (!cue && this.encore.some(this.has));
  }
  private fresh(at: number): Cue | null { return this.cue && at - this.cue.at < lasts(this.cue.cue) ? this.cue.cue : null; }
  /** The next film; null as long as none that suits is here. `small`: she is the little round picture. */
  next(doing: Doing, at: number, small = false): Feeling | null {
    const may = (f: Feeling) => this.has(f) && !(small && WITH_HANDS.has(f));
    const cue = this.fresh(at);
    let pick = cue ? this.of((cue.asked ? cue.suits : widened(cue.suits)).filter(may)) : null;
    this.asked = !!pick && !!cue?.asked;
    if (this.asked) this.encore = pick!.startsWith("dance") ? cue!.suits.filter((f) => f.startsWith("dance") && f !== pick) : [];
    else if (!cue && !small && this.encore.length > 0) { pick = this.of(this.encore.filter(may)); this.asked = !!pick; this.encore = []; }
    else this.encore = [];
    if (pick || !cue?.asked || small) this.cue = null;
    if (doing !== "hello") this.met = false;
    else if (!this.met && may("hello") && (!cue || cue.weight < 2)) { this.met = true; pick = "hello"; }
    if (!pick) {
      const base = BASE[doing], between = [...base.between, ...(BETWEEN[doing] ?? [])].filter(may);
      if (between.length > 0 && (this.rested >= base.rests || !may(base.rest)) && !(base.rests === 0 && may(base.rest) && this.seen.at(-1) !== base.rest && this.random() < 0.25)) { pick = this.of(between, false); this.rested = 0; }
      else if (may(base.rest)) { pick = base.rest; this.rested++; }
      else pick = (["listen", "idle"] as Feeling[]).find(may) ?? null;
    }
    if (pick) this.seen = [...this.seen, pick].slice(-BACK);
    return pick;
  }
  /** Not one of the last few; among those the first ones suit best. */
  private of(from: Feeling[], ranked = true): Feeling | null {
    if (from.length === 0) return null;
    const free = from.filter((f) => !this.seen.includes(f)), of = free.length > 0 ? free : [...from].sort((a, b) => this.seen.lastIndexOf(a) - this.seen.lastIndexOf(b)).slice(0, 1);
    const r = this.random();
    return of[Math.min(of.length - 1, Math.floor((ranked ? r * r : r) * of.length))];
  }
}

/** Fetched in this order: with the first few she is a person already, the rest come while nothing else goes on. */
export const FETCH_ORDER: Feeling[] = [...new Set<Feeling>([
  "idle", "listen", "hello", "tell-soft", "think", "listen-nod", "smile-big", "thumbs-up", "count-fingers", "think-chin", "tell-bright", "doubt-brow", "big-eyes", "ayyo", "worried",
  "listen-goon", "tell-calm", "got-it", "write-down", "ask-palm", "tell-below", "count-eyes", "happy", "caring", "ok-sign", "laugh", "yes", "no", "comfort", "clap", ...SOON,
  ...EVERY_FEELING.filter((f) => familyOf(f) !== "move"), ...MOVES,
])];
/** The last part of it: so many that a visit fetches only some of them (`films.ts`), each time others. */
export const LATER: readonly Move[] = MOVES.filter((m) => !SOON.includes(m));
