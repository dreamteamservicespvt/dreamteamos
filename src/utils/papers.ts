import type { DetailDraft, DetailKind } from "@/utils/moneyDetails";

/**
 * Identity papers (owner, 2026-12-25: "it must see by itself what it is, and fill every field"): Aadhaar, PAN, passport, driving licence, voter ID and a
 * vehicle's RC, out of the lines of a photo or of a pasted text. Pure. A line has its place, since a passport writes "Surname" above the name and a
 * licence writes "Name :" beside it.
 *
 * Numbers prove themselves wherever they can: an Aadhaar and every number in a passport's last two lines carry a check digit, the fifth letter of a PAN
 * is the first of its owner's name. `proven` names what needs nobody's eye any more.
 */

export interface Cell { text: string; x0: number; x1: number; y: number; tall: number; /** 0–1: its least certain letter, and all of it. */ least: number; sure: number; /** For each letter of `text`. */ each?: number[] }
export interface Paper { kind: DetailKind; fields: Record<string, string>; proven: string[]; extras?: DetailDraft["extras"] }

/** A pasted text: line under line, nothing uncertain. */
export const cellsOfText = (raw: string): Cell[] => raw.split(/\r?\n/).flatMap((l, i) => (l.trim() ? [{ text: l.trim(), x0: 0, x1: l.trim().length * 9, y: i * 24, tall: 18, least: 1, sure: 1 }] : []));

// ── Check digits ─────────────────────────────────────────────────────────────────────────────────

const D = ["0123456789", "1234067895", "2340178956", "3401289567", "4012395678", "5987604321", "6598710432", "7659821043", "8765932104", "9876543210"];
const P = ["0123456789", "1576283094", "5803796142", "8916043527", "9453126870", "4286573901", "2793806415", "7046913258"];
/** The last digit of an Aadhaar number checks the other eleven (Verhoeff). */
export function isAadhaar(v: string): boolean {
  if (!/^[2-9]\d{11}$/.test(v)) return false;
  let c = 0;
  [...v].reverse().forEach((n, i) => { c = Number(D[c][Number(P[i % 8][Number(n)])]); });
  return c === 0;
}
/** What a passport's last lines carry behind each number. */
export function passportCheck(v: string): string {
  const w = [7, 3, 1];
  return String([...v].reduce((s, ch, i) => s + w[i % 3] * (ch === "<" ? 0 : /\d/.test(ch) ? Number(ch) : ch.charCodeAt(0) - 55), 0) % 10);
}

const AS_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", "|": "1", Z: "2", S: "5", G: "6", B: "8", T: "7" };
const AS_LETTER: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "8": "B" };
/** Where only a digit (9) or only a letter (A) can stand, its look-alike is put right; "?" stays as it is. */
export function byPlaces(v: string, places: string): string {
  return [...v].map((c, i) => (places[i] === "9" ? (/\d/.test(c) ? c : AS_DIGIT[c] ?? c) : places[i] === "A" ? (/[A-Z]/.test(c) ? c : AS_LETTER[c] ?? c) : c)).join("");
}

// ── Labels and their values ──────────────────────────────────────────────────────────────────────

const isName = (s: string): boolean => /^[A-Za-z][A-Za-z.' -]{1,59}$/.test(s) && s.replace(/[^A-Za-z]/g, "").length > 2;
/** Words that stand on the paper itself: a label, a heading, never somebody's name. */
const PRINTED = /\b(?:government|govt|india|indian|union|state|republic|authority|identification|identity|unique|income\s*tax|department|permanent|account|number|card|election|commission|elector|photo|licen[cs]e|driving|issued?|issue|valid|validity|date|birth|dob|sex|gender|male|female|nationality|country|code|type|surname|given|name|names|place|expiry|address|signature|blood|group|father|mother|husband|spouse|wife|regn?|registration|chassis|engine|owner|fuel|transport|vehicle|enrolment|aadhaar|passport|authority|holder|son|daughter)\b|\b(?:s\/o|d\/o|w\/o|c\/o)\b/i;
const clean = (s: string): string => s.replace(/\s+/g, " ").replace(/^[\s:;.,|*•~=/\\_-]+|[\s:;,|*•~=\\_-]+$/g, "").trim();
const date = (s: string): string => {
  const m = /(?:^|\D)([0-3]?\d)\s*[/\-. ]\s*([01]?\d)\s*[/\-. ]\s*((?:19|20)\d{2})(?!\d)/.exec(s), at = m && [m[1], m[2], m[3]].map(Number);
  return at && at[0] >= 1 && at[0] <= 31 && at[1] >= 1 && at[1] <= 12 ? `${String(at[0]).padStart(2, "0")}/${String(at[1]).padStart(2, "0")}/${at[2]}` : "";
};

/** What belongs to a label: behind it in its own line, else beside it, else under it. `fits` says whether a text can be it at all. */
function valueOf(cells: Cell[], label: RegExp, fits: (s: string) => string): { value: string; at: Cell } | null {
  for (const c of cells) {
    const m = label.exec(c.text);
    if (!m) continue;
    const own = fits(clean(c.text.slice(m.index + m[0].length)));
    if (own) return { value: own, at: c };
    const beside = cells.filter((o) => o !== c && Math.abs(o.y - c.y) < Math.max(o.tall, c.tall) * 0.6 && o.x0 >= c.x1 - c.tall).sort((a, b) => a.x0 - b.x0)[0];
    const under = cells.filter((o) => o.y > c.y + c.tall * 0.4 && o.y - c.y < Math.max(o.tall, c.tall) * 3.4 && o.x0 < c.x1 + c.tall && o.x1 > c.x0 - c.tall).sort((a, b) => a.y - b.y || Math.abs(a.x0 - c.x0) - Math.abs(b.x0 - c.x0)).slice(0, 2);
    for (const o of [beside, ...under]) { const v = o && fits(clean(o.text)); if (v) return { value: v, at: o }; }
  }
  return null;
}
const asName = (s: string): string => { const v = clean(s.replace(/\s*\b(?:s\/?o|d\/?o|w\/?o)\b.*$/i, "")); return isName(v) && !PRINTED.test(v) ? v : ""; };

type Put = (key: string, v: { value: string; at: Cell } | null | undefined, proven?: boolean) => void;
const mark = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/O/g, "0");
/** The least certain letter of the value alone: what stands beside it in the same line (often another alphabet) says nothing about it. */
function leastIn(c: Cell, value: string): number {
  if (!c.each) return c.least;
  const at = [...c.text].flatMap((ch, i) => (mark(ch) ? [i] : [])), from = mark(c.text).indexOf(mark(value));
  return from < 0 || !mark(value) ? c.least : Math.min(...at.slice(from, from + mark(value).length).map((i) => c.each![i] ?? 0));
}
/** Certain enough to need no second look: read well, and twice the same where there are digits. */
export const certain = (c: Cell, value: string): boolean => leastIn(c, value) >= (/\d/.test(value) ? 0.7 : 0.85);

function paper(kind: DetailKind, fill: (put: Put) => void): Paper {
  const p: Paper = { kind, fields: {}, proven: [] };
  fill((key, v, proven) => {
    if (!v?.value || p.fields[key]) return;
    p.fields[key] = v.value;
    if (proven || certain(v.at, v.value)) p.proven.push(key);
  });
  return p;
}

// ── The papers ───────────────────────────────────────────────────────────────────────────────────

const RELATION = /\b(?:father|husband|mother|son|daughter|wife|spouse|guardian|parent)\b/i;
const FATHER = /^(?:father(?:'?s)?(?:\s*\/\s*husband(?:'?s)?)?|husband(?:'?s)?|name\s*of\s*father|son\s*\/?\s*daughter\s*\/?\s*wife\s*of|s\s*\/\s*[dw]\s*\/?\s*[dw]?\s*\/?\s*(?:h\s*\/\s*)?o(?:f)?)\s*(?:name)?\b/i;
const NAME = /^(?:(?:full|elector(?:'?s)?|holder(?:'?s)?|owner(?:'?s)?)\s*name|name(?:\s*of\s*(?:the\s*)?(?:holder|owner|elector))?|owner)\b/i;
const BIRTH = /(?:date\s*of\s*bi\w{1,3}|\bd\s?\.?\s?o\s?\.?\s?b(?![a-z])\.?|birth\s*date)(?:\s*\/\s*age)?/i;
const SEX = (cells: Cell[]) => { for (const c of cells) { const m = /\b(female|male|transgender)\b/i.exec(c.text) ?? /\b(?:sex|gender)\s*[:/]?\s*([MF])\b/i.exec(c.text); if (m) return { value: /^f/i.test(m[1]) ? "Female" : /^m/i.test(m[1]) ? "Male" : "Transgender", at: c }; } return null; };

/** "Address:" and what stands under it in the same column, up to the PIN code. */
function addressAt(cells: Cell[]): { value: string; at: Cell } | null {
  const from = cells.find((c) => /^(?:permanent\s*|present\s*)?address\b/i.test(c.text));
  if (!from) return null;
  const own = clean(from.text.replace(/^(?:permanent\s*|present\s*)?address\b/i, "")), out: string[] = own ? [own] : [];
  let least = 1, last = from;
  const ends = () => /(?:^|\D)[1-8]\d{2}\s?\d{3}\D*$/.test(out[out.length - 1] ?? "");
  for (const c of cells.filter((o) => o.y > from.y + from.tall * 0.4 && o.x0 < from.x1 + from.tall * 6 && o.x0 > from.x0 - from.tall * 2.5).sort((a, b) => a.y - b.y)) {
    if (ends() || out.length > 7 || c.y - last.y > Math.max(c.tall, last.tall) * 3) break;
    if (c.sure < 0.9 || !/[A-Za-z0-9]{2}/.test(c.text)) continue; // the same in the state's own letters
    if (/^\d{4}\s?\d{4}\s?\d{4}$/.test(c.text) || /@|www\./.test(c.text)) break;
    out.push(clean(c.text)); least = Math.min(least, c.least); last = c;
  }
  const value = out.join(", ").replace(/\s*,\s*(?:,\s*)*/g, ", ").trim();
  return value.length > 5 ? { value, at: { ...from, each: undefined, least: Math.max(least, 0.7) } } : null;
}

function aadhaar(cells: Cell[], all: string): Paper | null {
  if ((/\bifsc\b/i.test(all) && !/aa?dhaa?r/i.test(all)) || !/aa?dhaa?r|unique\s*identification|uidai|enrol|\bvid\b|government\s*of\s*india|\b(?:fe)?male\b|\bdob\b|year\s*of\s*birth|\buid\b/i.test(all)) return null;
  let number: { value: string; at: Cell } | null = null;
  for (const c of cells) {
    const m = /(?:^ ?|[^\d ]|\D )([2-9]\d{3}) ?(\d{4}) ?(\d{4})(?! ?\d)/.exec(c.text);
    if (m && isAadhaar(m[1] + m[2] + m[3])) { number = { value: m[1] + m[2] + m[3], at: c }; break; }
  }
  if (!number) return null;
  return paper("aadhaar", (put) => {
    put("number", number, true);
    const born = valueOf(cells, BIRTH, date), year = born ? null : valueOf(cells, /year\s*of\s*birth|\byob\b/i, (s) => /\b(?:19|20)\d{2}\b/.exec(s)?.[0] ?? "");
    const mark = (born ?? year)?.at ?? SEX(cells)?.at;
    // It has no label: the last line in our letters above the birthday.
    const over = mark ? cells.filter((c) => c.y < mark.y - mark.tall * 0.4 && c.sure > 0.8 && asName(c.text)).sort((a, b) => b.y - a.y)[0] : undefined;
    put("name", over ? { value: asName(over.text), at: over } : valueOf(cells, NAME, asName));
    put("dob", born ?? year); put("gender", SEX(cells));
    put("address", addressAt(cells));
  });
}

function pan(cells: Cell[], all: string): Paper | null {
  const here = /income\s*tax|permanent\s*account|\bpan\b/i.test(all);
  let hit: { value: string; at: Cell } | null = null;
  for (const c of cells) for (const m of c.text.toUpperCase().matchAll(/(?:^|[^A-Z0-9])([A-Z0-9]{5} ?[A-Z0-9]{4} ?[A-Z0-9])(?![A-Z0-9])/g)) {
    const raw = m[1].replace(/ /g, ""), v = here ? byPlaces(raw, "AAAAA9999A") : raw;
    if (!hit && /^[A-Z]{3}[ABCFGHJLPTK][A-Z]\d{4}[A-Z]$/.test(v) && (raw === v || /\d{3}/.test(raw))) hit = { value: v, at: v === raw ? c : { ...c, each: undefined, least: 0.5 } };
  }
  if (!hit) return null;
  return paper("pan", (put) => {
    const father = valueOf(cells, FATHER, asName);
    let name = valueOf(cells.filter((c) => !RELATION.test(c.text)), NAME, asName);
    let dad = father;
    if (!name && here) { // the older card has no labels: name, father, birthday, one under the other
      const plain = cells.filter((c) => c.sure > 0.85 && c.text === c.text.toUpperCase() && asName(c.text)).sort((a, b) => a.y - b.y);
      if (plain[0]) name = { value: asName(plain[0].text), at: plain[0] };
      if (plain[1] && !dad) dad = { value: asName(plain[1].text), at: plain[1] };
    }
    // The fifth letter is the first of the surname (of a firm: of its name): what fits was read right.
    put("pan", hit, !!name && hit!.at.each !== undefined && leastIn(hit!.at, hit!.value) >= 0.6 && name.value.toUpperCase().split(/[\s.]+/).some((w) => w[0] === hit!.value[4]));
    put("name", name); put("father", dad); put("dob", valueOf(cells, BIRTH, date) ?? (here ? cells.map((c) => ({ value: date(c.text), at: c })).find((x) => x.value) : null));
  });
}

function passport(cells: Cell[], all: string): Paper | null {
  const tight = cells.map((c) => ({ c, t: c.text.toUpperCase().replace(/[\s.]/g, "").replace(/[«‹(]/g, "<") }));
  const near = (yy: string, past: boolean) => { const y = Number(yy), now = new Date().getFullYear() % 100; return past ? (y > now ? 1900 + y : 2000 + y) : 2000 + y; };
  const day = (v: string, past: boolean) => `${v.slice(4, 6)}/${v.slice(2, 4)}/${near(v.slice(0, 2), past)}`;
  for (const { c, t } of tight) {
    const m = /([A-Z0-9]{0,8}?)<{0,2}([0-9A-Z])IND([0-9A-Z]{6})([0-9A-Z])([MFX<])([0-9A-Z]{6})([0-9A-Z])/.exec(t);
    if (!m) continue;
    // Its beginning is cut off or unclear: the number printed above, if the check digit here is its own.
    const coded1 = byPlaces(m[1], "A9999999"), above = tight.map((x) => /^[A-Z]\d{7}$/.exec(x.t)?.[0]).find((v) => v && passportCheck(`${v}<`) === byPlaces(m[2], "9"));
    const number = /^[A-Z]\d{7}$/.test(coded1) && passportCheck(`${coded1}<`) === byPlaces(m[2], "9") ? coded1 : above ?? coded1, born = byPlaces(m[3], "999999"), ends = byPlaces(m[6], "999999");
    const right = (v: string, check: string) => passportCheck(v) === byPlaces(check, "9");
    if (!/^[A-Z]\d{7}$/.test(number) || !/^\d{6}$/.test(born) || !/^\d{6}$/.test(ends)) continue;
    return paper("passport", (put) => {
      const no = right(`${number}<`, m[2]);
      put("number", { value: number, at: { ...c, each: undefined, least: 0 } }, no);
      const first = tight.map((x) => /P[<A-Z]IND([A-Z<]{5,})/.exec(x.t)?.[1]).find(Boolean) ?? "", [sur = "", given = ""] = first.split("<<");
      const spell = (s: string) => s.replace(/</g, " ").replace(/\s+/g, " ").trim();
      const seen = [valueOf(cells, /^given/i, asName), valueOf(cells, /^surname/i, asName)];
      const parts = [spell(given), spell(sur)].filter(Boolean), coded = parts.join(" "), printed = seen.every(Boolean) ? seen.map((x) => x!.value.toUpperCase()).join(" ") : "";
      // Written twice on the page, in two kinds of letters: the same both times is right.
      const twice = parts.length > 0 && parts.every((p) => cells.some((x) => clean(x.text).toUpperCase() === p));
      const name = twice ? coded : printed || coded;
      if (name) put("name", { value: name, at: { ...c, each: undefined, least: 0 } }, twice || (!!printed && seen.every((x) => certain(x!.at, x!.value))));
      put("dob", { value: day(born, true), at: c }, right(born, m[4])); put("expiry", { value: day(ends, false), at: c }, right(ends, m[7]));
      put("issued", valueOf(cells, /^date\s*of\s*issue/i, date));
      put("place", valueOf(cells, /^place\s*of\s*issue/i, (s) => (/^[A-Za-z][A-Za-z ,.]{2,40}$/.test(s) && !PRINTED.test(s) ? s : "")));
      put("born", valueOf(cells, /^place\s*of\s*birth/i, (s) => (/^[A-Za-z][A-Za-z ,.]{2,50}$/.test(s) && !PRINTED.test(s) ? s : "")));
    });
  }
  // Its last two lines are not in the photo, or it was typed by somebody.
  if (!/passport/i.test(all)) return null;
  const no = valueOf(cells, /passport\s*(?:no|number|num)?\.?/i, (s) => /(?:^|[^A-Z0-9])([A-Z]\d{7})(?![A-Z0-9])/i.exec(s)?.[1].toUpperCase() ?? "");
  return no && paper("passport", (put) => { put("number", no); put("name", valueOf(cells, NAME, asName)); put("dob", valueOf(cells, BIRTH, date)); put("expiry", valueOf(cells, /^(?:date\s*of\s*)?expiry|^valid\s*(?:till|up\s*to)/i, date)); });
}

function licence(cells: Cell[], all: string): Paper | null {
  if (!/driving|licen[cs]e|\bdl\b/i.test(all)) return null;
  let no: { value: string; at: Cell } | null = null;
  for (const c of cells) {
    const m = /(?:^|[^A-Z0-9])([A-Z]{2})[- ]?([0-9OISB]{2})[-/ ]?((?:19|20|2O)[0-9OISB]{2})[-/ ]?([0-9OISB]{7})(?![A-Z0-9])/.exec(c.text.toUpperCase());
    if (m) { no = { value: m[1] + byPlaces(m[2] + m[3] + m[4], "9".repeat(13)), at: c }; break; }
  }
  return no && paper("licence", (put) => {
    put("number", no); put("name", valueOf(cells.filter((c) => !RELATION.test(c.text)), NAME, asName)); put("dob", valueOf(cells, BIRTH, date));
    put("expiry", valueOf(cells, /valid(?:ity)?\s*(?:\(?\s*n\s?t\s*\)?|till|upto|up\s*to)?/i, date));
    put("father", valueOf(cells, FATHER, asName)); put("blood", valueOf(cells, /blood\s*(?:group)?/i, (s) => /^(?:A|B|AB|O|0)\s?(?:\+|-|\+ve|-ve)/i.exec(s)?.[0].toUpperCase().replace(/^0/, "O") ?? ""));
    put("address", addressAt(cells));
  });
}

function voter(cells: Cell[], all: string): Paper | null {
  if (!/elect(?:ion|or|oral)|\bvoter|\bepic\b/i.test(all)) return null;
  let no: { value: string; at: Cell } | null = null;
  for (const c of cells) { const m = /(?:^|[^A-Z0-9])([A-Z0-9]{3}) ?([0-9OISB]{7})(?![A-Z0-9])/.exec(c.text.toUpperCase()), v = m && byPlaces(m[1] + m[2], "AAA9999999"); if (v && /^[A-Z]{3}\d{7}$/.test(v) && /[A-Z]{2}/.test(m[1])) { no = { value: v, at: c }; break; } }
  return no && paper("voter", (put) => {
    put("number", no); put("name", valueOf(cells.filter((c) => !RELATION.test(c.text)), NAME, asName)); put("father", valueOf(cells, FATHER, asName));
    put("dob", valueOf(cells, BIRTH, date)); put("gender", SEX(cells)); put("address", addressAt(cells));
  });
}

const STATES = "AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|TN|TR|TS|TG|UA|UK|UP|WB";
function vehicle(cells: Cell[], all: string): Paper | null {
  if (!/chassis|\bregn|registration\s*(?:certificate|number|no|mark)|\bvehicle\b|\brc\s*(?:no|number|book)/i.test(all)) return null;
  let no: { value: string; at: Cell } | null = null;
  for (const c of cells) { const m = new RegExp(`(?:^|[^A-Z0-9])(${STATES})[- ]?(\\d{1,2})[- ]?([A-Z]{1,3})[- ]?(\\d{4})(?![A-Z0-9])`).exec(c.text.toUpperCase()); if (m) { no = { value: m.slice(1).join(""), at: c }; break; } }
  const long = (s: string) => /^[A-Z0-9*]{6,20}/.exec(s.toUpperCase().replace(/\s/g, ""))?.[0] ?? "";
  return no && paper("vehicle", (put) => {
    put("number", no); put("name", valueOf(cells.filter((c) => !RELATION.test(c.text)), NAME, asName));
    put("chassis", valueOf(cells, /^chassis\s*(?:no|number)?\.?/i, long)); put("engine", valueOf(cells, /^(?:engine|motor)(?:\s*\/\s*motor)?\s*(?:no|number)?\.?/i, long));
    put("expiry", valueOf(cells, /(?:regn?\.?|registration)?\s*valid(?:ity)?\s*(?:upto|up\s*to|till)?/i, date));
  });
}

/** Every identity paper in it. Mostly one. */
export function papersIn(cells: Cell[]): Paper[] {
  const all = cells.map((c) => c.text).join("\n");
  const found = [passport, aadhaar, licence, voter, vehicle, pan].map((f) => f(cells, all)).filter((p): p is Paper => !!p);
  // A PAN written on another paper has its own place; the rest of that paper is not the PAN card's.
  return found;
}

/** A paper nobody here knows (a certificate, a policy): its own "name : value" rows, as they stand. */
export function rowsWithNames(cells: Cell[]): DetailDraft["extras"] {
  const out: DetailDraft["extras"] = [];
  for (const c of cells) {
    const m = c.sure >= 0.9 ? /^([A-Za-z][A-Za-z0-9 .()/&'-]{1,38}?)\s*[:=]\s*(\S.*)$/.exec(c.text) : null;
    if (m && !/^https?$/i.test(m[1]) && out.length < 12 && !out.some((x) => x.label === clean(m[1]))) out.push({ label: clean(m[1]), value: m[2].trim() });
  }
  return out;
}
