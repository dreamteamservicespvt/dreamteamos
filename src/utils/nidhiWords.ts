import { amountDigits, hasTelugu, tenglish } from "./tenglish";
import { loanOfDraft, type Draft, type DraftKind, type Missing } from "./nidhiDrafts";

/**
 * ── What the app says in Nidhi's name (2026-12-23) ──
 *
 * After a draft, a save or an undo the answer is always the same few words, so the app writes them itself: at once, for nothing, and never wrong about
 * whether something is saved. Several ways to say each, so that she does not repeat herself. Her answers are in Tenglish, as she speaks Telugu; what the app says about itself (no internet, no mic) is in English like every screen (owner, 2026-12-24).
 *
 * Also here: the check that a ₹ figure she writes is one she was given. Pure.
 */

const money = (n: number): string => `${n < 0 ? "\u2212" : ""}₹${amountDigits(Math.abs(n))}`;
/** One of several ways to say it, in turn. */
const pick = (ways: string[], turn: number): string => ways[Math.abs(Math.trunc(turn)) % ways.length];

export interface SavedLine {
  kind: DraftKind; amount: number; what: string; category: string; account: string; to?: string;
  /** What Google hears instead of `what`, when that may be somebody's name ("Auto Ramesh" → "Travel"). Absent: they said or wrote `what` to her themselves. */
  heard?: string;
}

/**
 * After drafting: what it is, and shall it be saved. `missing`: the first thing that has to be known before. Never "raasanu" or "pettanu": that is heard as
 * "it is saved", and the phone is put away.
 */
export function saidDrafts(drafts: Draft[], missing: Missing | null, nameOf: (accountId: string) => string, turn: number): string {
  if (drafts.length === 0) return "";
  const at = drafts.findIndex((d) => d.amount === null || !d.accountId || (d.kind === "transfer" && !d.toId)), d = drafts[at < 0 ? 0 : at];
  const loan = loanOfDraft(d);
  if (loan && missing) return missing === "amount" ? (loan.way === "gave" ? `${loan.name} ki entha ichharu?` : `${loan.name} nunchi entha vachindi?`) : loan.way === "gave" ? "Ye account nunchi?" : "Ye account lo vachayi?";
  if (missing === "amount") {
    return d.kind === "income" ? pick(["Entha vachayi?", "Entha amount vachindi?"], turn) : d.kind === "transfer" ? "Entha transfer chesaru?" : pick([`${d.description} ki entha ayyindi?`, `${d.description} ki entha ichharu?`], turn);
  }
  if (missing === "account") return d.kind === "income" ? "Ye account lo vachayi?" : "Ye account nunchi?";
  if (missing === "to") return "Ye account ki vellayi?";

  if (drafts.length > 1) {
    const total = (kind: DraftKind) => drafts.filter((x) => x.kind === kind).reduce((n, x) => n + Math.round((x.amount ?? 0) * 100), 0) / 100;
    const out = total("expense"), came = total("income");
    const sum = [out > 0 ? `kharchu ${money(out)}` : "", came > 0 ? `vachindi ${money(came)}` : ""].filter(Boolean).join(", ");
    return pick([`${drafts.length} entries${sum ? `: ${sum}` : ""}. Save cheyyana?`, `Motham ${drafts.length}${sum ? `: ${sum}` : ""}. Anni save cheyyana?`], turn);
  }
  const amount = money(d.amount!), account = nameOf(d.accountId);
  if (d.twin?.auto) return `Ee ${amount} oka sale nunchi already vachesindi anukunta. Idi veredi aithe save cheyyana?`;
  if (d.twin) return `Ilantide ${amount} aa roju already undi. Idi inkokati aithe save cheyyana?`;
  if (loan) {
    const through = loan.accountId ? nameOf(loan.accountId) : "";
    return loan.way === "gave" ? pick([`${loan.name} ki ${amount}${through && `, ${through} nunchi`}. Idi appu, kharchu kaadu. Save cheyyana?`, `${amount}, ${loan.name} ki${through && `, ${through} nunchi`}. Save cheyyana?`], turn)
      : pick([`${loan.name} nunchi ${amount} vachayi${through && `, ${through} lo`}. Save cheyyana?`, `${amount}, ${loan.name} nunchi${through && `, ${through} loki`}. Save cheyyana?`], turn);
  }
  if (d.kind === "transfer") return pick([`${account} nunchi ${nameOf(d.toId!)} ki ${amount}. Save cheyyana?`, `${amount}, ${account} nunchi ${nameOf(d.toId!)} loki. Save cheyyana?`], turn);
  if (d.kind === "income") {
    const from = d.party || d.description;
    return pick([`${from} nunchi ${amount} vachayi, ${account} lo. Save cheyyana?`, `Super! ${amount} ${account} loki. Save cheyyana?`, `${amount} vachayi, ${from}. ${account} lo save cheyyana?`], turn);
  }
  return pick([`${d.description} ki ${amount}, ${account} nunchi. Save cheyyana?`, `${amount}, ${d.description}, ${account} nunchi. Save cheyyana?`, `Sare, ${d.description} ${amount}, ${account} nunchi. Save cheyyana?`], turn);
}

const COUNT = ["", "", "Rendu", "Moodu", "Nalugu", "Aidu", "Aaru", "Edu", "Enimidi", "Tommidi", "Padi", "Padakondu", "Pannendu"];
/** After a save: that it is saved, and no more. What the account holds now stands on the screen; aloud it is nobody else's business. */
export function saidSaved(lines: SavedLine[], turn: number): string {
  if (lines.length > 1) return pick([`${COUNT[lines.length] ?? lines.length} save ayyayi.`, "Anni save chesanu."], turn);
  if (lines[0]?.kind === "income") return pick(["Save ayyindi!", "Super, save chesanu."], turn);
  return pick(["Save ayyindi.", "Sare, save chesanu.", "Ayipoyindi, save chesanu."], turn);
}
export const saidDropped = (turn: number): string => pick(["Sare, vadilesanu.", "Ok, theesesanu."], turn);
export const saidUndone = (count: number, turn: number): string => (count > 1 ? `Aa ${count} entries theesesanu.` : pick(["Theesesanu. Malli cheppandi.", "Sare, adi theesesanu."], turn));
export const saidReminder = (what: string, day: string): string => `Sare, ${day} podduna gurthu chestha: ${what}.`;

/** When she cannot answer, and what to do instead. */
export const saidTrouble = {
  offline: "No internet. Type it like \u201cpetrol 500 cash\u201d, or add it in the form: both are saved without internet.",
  busy: "The line is busy. Wait a minute and try again.",
  refused: "This does not open for your login. Sign out and sign in again.",
  error: "I did not get that. Please say it once more.",
} as const;
/** The microphone needs the internet; what is typed does not (`draftOfWords`). */
export const saidDeaf = "No internet, so I cannot hear you. Type it below like \u201cpetrol 500 cash\u201d: that is saved without internet.";
/** Read by the app itself, without her: no internet, or nobody at Google who answers. */
export const saidAlone = (words: string, offline: boolean): string => (offline ? `Internet ledu, ayina paravaledu. ${words}` : words);
/** "Save" was said, and the message before it, perhaps a correction, never reached her. */
export const saidUnheard = "Your last message did not reach me. Tap “Try again”. If the card is right, tap Save.";

// ── Did she ask, did she claim? (the talk's saving guard) ─────────────────────────────────────────────────────────

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Her words end in "shall I save it?": then a yes is a yes to that. "Is there anything else to add?" and "this or that?" are other questions. */
export function askedToSave(said: string): boolean {
  const t = plain(hasTelugu(said) ? tenglish(said) : said);
  if (/\b(inka|inkem\w*|inkoti|inkokati|vere|leda|leka|ledaa|lekapothe|kuda)\b/.test(t)) return false;
  return /\b(save|add|confirm|record|pettana|pettey+ana|raas?ey+ana)\b/.test(t) && /\b(\w*(ana|anaa|antara|amantara|antaara|ala|aala|dama|daama|dam|kada|kadha)|ok na|okay na|na)\b/.test(t)
    || /\b(correct|ok|okay|sare|sari|sarigga|karekt)\s*(ga)?\s*(ye|e|ayi)?\s*(na|naa|ah|aa|unda|undha|undaa|kada|kadha|kadaa)\b/.test(t);
}

/** Words that bring nothing new after a saving: yes, thanks, "save ayyinda?", "inka emi ledu". */
const SMALL = new Set(`avunu avnu avunandi haa haan sare saree sarey sari okay okey yes yeah yep save saved add added record confirm correct right done perfect super great good nice bagundi bavundi baagundi
  pettu pettey petteyi petteyandi pettandi chey cheyyi cheyyandi cheyandi chesey cheseyi cheseyandi cheppu cheppandi cheppava chudu chudandi choodu choodandi chupinchu chupinchandi vinu vinandi kanivvu
  andi garu please plz anni antha all adi idi avi ivi ippude ippudu now nidhi thanks thank you entry entries mari just the and
  vaddu kaadu kadu ledu ledhu leda nope not cancel wait
  entha enta enti emiti emi enduku ekkada eppudu ela evaru edi which what why how when who inka inkem inkemi inkemaina emaina emanna
  ayyinda ayyindha ayyindaa ayinda ayindha ayyaya ayyayaa ayyayi ayyindi ayindi aindi ayipoyinda ayipoyindi chesava chesaava chesara chesaara chesesava chesesara chesanu chesaru chesav chesinava kaleda kaaleda kaaledu avvaleda avvaledu
  nijamga nijanga nijame nijama pakka sure hello hey namaste namaskaram bye hmm hmmm acha accha ayyo abba wow chalu chaalu anthe ante kada kadaa kadha undi undhi unda undha unnayi unnaya
  malli okasari oka okati okkati ivala repu ninna tarvatha tarvata mundu account balance total motham book nundi nunchi naku naaku meeru nuvvu nenu mee naa nee ani anna annanu annaru cash bank`.split(/\s+/));

/**
 * Have they told something new since these lines were saved? Then "I have saved it" can only be about that, and is checked. A figure that is not in the lines,
 * or a word that is neither there nor small talk.
 */
export function saysNew(words: string, lines: SavedLine[], told: number[] = []): boolean {
  const said = hasTelugu(words) ? tenglish(words) : words;
  const amounts = [...lines.map((l) => l.amount), lines.reduce((n, l) => n + l.amount, 0), ...told];
  if (numbersOf(said).some((n) => n >= 10 && !amounts.some((a) => Math.abs(a - n) < 1))) return true;
  const theirs = lines.flatMap((l) => plain(`${l.what} ${l.category} ${l.account} ${l.to ?? ""}`).split(" ")).filter((w) => w.length > 2);
  return plain(said).split(" ").some((w) => w.length > 2 && !/\d/.test(w) && !SMALL.has(w) && !theirs.some((t) => t.slice(0, 4) === w.slice(0, 4)));
}

// ── Figures ───────────────────────────────────────────────────────────────────────────────────────────────────────

const SCALE: Record<string, number> = { hundred: 100, hundreds: 100, vanda: 100, vandalu: 100, vandala: 100, k: 1e3, velu: 1e3, vela: 1e3, veyyi: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, laksha: 1e5, lakshalu: 1e5, lakshala: 1e5, l: 1e5, crore: 1e7, crores: 1e7, cr: 1e7, kotlu: 1e7, koti: 1e7 };

/** The amounts of money in a text: "₹2,12,000", "Rs 350", "2.1 lakhs". Days, counts and percentages are none. */
export function figuresIn(text: string): number[] {
  const out: number[] = [];
  const re = /(₹|\brs\.?\s?)?\s?(\d[\d,]*(?:\.\d+)?)\s?(%|k\b|l\b|cr\b|hundreds?\b|vanda(?:lu|la)?\b|velu|vela|veyyi|thousand|lakshalu|lakshala|laksha|lakhs?|crores?|kotlu|koti|rupa\w*|rupees?|rs\b)?/gi;
  for (const m of text.matchAll(re)) {
    const n = Number(m[2].replace(/,/g, "")), unit = (m[3] ?? "").toLowerCase();
    if (!Number.isFinite(n) || unit === "%" || (!m[1] && !unit)) continue;
    out.push(n * (SCALE[unit] ?? 1));
  }
  return out;
}

/** Every number of a sentence, as somebody types it who means money: "petrol 500", "1,200/-", "2.5k", "2 lakhs". */
export function amountsSaid(text: string): number[] {
  return [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s?(k\b|l\b|cr\b|hundreds?\b|vanda(?:lu|la)?\b|velu|vela|veyyi|thousand|lakshalu|lakshala|laksha|lakhs?|crores?|kotlu|koti)?/gi)]
    .map((m) => Math.round(Number(m[1].replace(/,/g, "")) * (SCALE[(m[2] ?? "").toLowerCase()] ?? 1) * 100) / 100).filter((n) => Number.isFinite(n));
}

/** Every number somewhere in what the app answered her, or the person said. */
export function numbersOf(value: unknown): number[] {
  if (typeof value === "number") return [value];
  if (typeof value === "string") return [...value.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ""))).filter(Number.isFinite).concat(figuresIn(value));
  if (Array.isArray(value)) return value.flatMap(numbersOf);
  return value && typeof value === "object" ? Object.values(value).flatMap(numbersOf) : [];
}

/**
 * The amounts in her sentence that nobody gave her: added up, or made up. Said in round numbers ("dadapu 2.1 lakhs") is fine, and so is the
 * difference between two figures she was given.
 */
export function strangeFigures(said: string, known: number[]): number[] {
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.02);
  const given = [...new Set(known.map(Math.abs))].filter((n) => n > 0).slice(0, 60);
  return figuresIn(said).filter((n) => n > 0 && !given.some((g) => near(n, g)) && !given.some((a) => given.some((b) => a > b && near(n, a - b))));
}
