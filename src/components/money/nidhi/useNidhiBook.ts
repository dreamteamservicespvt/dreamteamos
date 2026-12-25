import { useCallback, useEffect, useMemo, useRef } from "react";
import { doc, setDoc } from "firebase/firestore";
import { useHerName } from "@/components/money/nidhi/herName";
import { buzz } from "@/components/money/screen";
import { db } from "@/services/firebase";
import { newTransferId, setInside } from "@/services/moneyAccounts";
import { addTogether, deleteTogether, keyOf, newMoneyId, refOf, sendOrKeep, type EntryRef, type NewLine } from "@/services/moneyBook";
import { forgetMoneyNews, holdMoneyNews, sendMoneyNews, tellMoney } from "@/services/moneyNews";
import { keepFor, letGo } from "@/services/nidhi/kept";
import type { NidhiBook } from "@/services/nidhi/nidhi";
import type { LedgerLine, MoneyAccount } from "@/utils/moneyAccounts";
import type { MoneyEntry, MoneyKind } from "@/utils/moneyBook";
import type { KeptReminder } from "@/utils/moneyReminders";
import { habitsOf, type Habit } from "@/utils/moneyHabits";
import { BELL, type MoneyEvent } from "@/utils/moneyNews";
import { HER_NAME } from "@/utils/nidhi";
import { briefOf, newsOfDrafts } from "@/utils/nidhiAtHand";
import { endName, type Standing } from "@/utils/moneyLent";
import { loanOfDraft, saveOf, type Draft, type DraftKind } from "@/utils/nidhiDrafts";

/**
 * The money book in Nidhi's hands: what she may read and the one way she writes (`services/nidhi/nidhi.NidhiBook`). She writes exactly as the form
 * does: the same rules, the same news to the others, the same keeping without internet. The usual things ("Add again") are saved here too.
 */

/** Taken back within these seconds, nobody else ever heard of it. */
const SILENT_MS = 10_000;
const untold = new Map<string, { news: string[]; timer: ReturnType<typeof setTimeout> }>();
const idOf = (refs: EntryRef[]): string => refs.map(keyOf).join("|");
const tellThem = (id: string) => {
  const w = untold.get(id);
  if (!w) return;
  untold.delete(id);
  clearTimeout(w.timer);
  w.news.forEach(sendMoneyNews);
};
/** Nobody is going to press Undo any more. */
const tellAll = () => { for (const id of [...untold.keys()]) tellThem(id); };

/**
 * The usual things in the order they were first seen today: one that was just added must not slide away and let another one under the finger. (The rules
 * put what is in the book today at the end.)
 */
function useSteady(habits: Habit[], today: string): Habit[] {
  const seen = useRef({ day: "", keys: [] as string[] });
  return useMemo(() => {
    if (seen.current.day !== today) seen.current = { day: today, keys: [] };
    const { keys } = seen.current;
    for (const h of habits) if (!keys.includes(h.key)) keys.push(h.key);
    return [...habits].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
  }, [habits, today]);
}

export interface BookParts {
  /** "My details", where the page has it. */
  openDetails?: () => void;
  /** A bank's message was typed or pasted to her: the page reads it itself. */
  openMessage?: (text: string) => void;
  uid: string;
  name: string;
  today: string;
  online: boolean;
  /** Accounts in use, in display order. */
  accounts: MoneyAccount[];
  ledger: LedgerLine[];
  entries: MoneyEntry[];
  categories: (kind: MoneyKind) => string[];
  categoryOf: (kind: MoneyKind, party: string | null | undefined) => string | undefined;
  usualAccount: (mode: DraftKind) => string;
  rememberAccount: (mode: DraftKind, id: string) => void;
  nameOf: (id: string | null | undefined) => string;
  reminders: KeptReminder[];
  standings: Standing[];
  /** What the news of a line says. */
  eventOf: (l: LedgerLine) => Omit<MoneyEvent, "id" | "at" | "act">;
  /** Saved: this line lights up in the list. */
  onSaved: (key: string) => void;
  /** Kept on the phone and refused by the server later on. */
  onRefused: () => void;
}

export function useNidhiBook(p: BookParts): { book: NidhiBook; habits: Habit[] } {
  const { uid, name, today, online, accounts, ledger, entries, categories, categoryOf, usualAccount, rememberAccount, nameOf, reminders, standings, eventOf, onSaved, onRefused } = p;
  const steady = useSteady(useMemo(() => habitsOf(entries, today, (id) => accounts.some((a) => a.id === id)), [entries, today, accounts]), today);
  const habits = useMemo(() => steady.slice(0, 8), [steady]);
  const her = useHerName();
  const brief = useMemo(() => ({ ...briefOf({ today, name, accounts, usualAccount, categories, habits }), ...(her === HER_NAME ? {} : { her }) }), [today, name, accounts, usualAccount, categories, habits, her]);

  useEffect(() => {
    const go = () => { if (document.visibilityState === "hidden") tellAll(); };
    document.addEventListener("visibilitychange", go);
    window.addEventListener("pagehide", tellAll);
    return () => { document.removeEventListener("visibilitychange", go); window.removeEventListener("pagehide", tellAll); tellAll(); };
  }, []);

  const save = useCallback(async (drafts: Draft[]) => {
    // Put away while the draft was waiting: what goes into it would be in no total any more.
    if (drafts.some((d) => [d.accountId, d.toId].some((id) => id && !endName(id) && !accounts.some((a) => a.id === id)))) throw new Error("That account is not in use any more. Choose another one.");
    const lines = drafts.map((d): NewLine => { const s = saveOf(d); return s.type === "transfer" ? { ...s, id: newTransferId() } : { ...s, id: newMoneyId(s.input.kind) }; });
    const refs = lines.map(refOf), keys = refs.map(keyOf);
    // First, so that no balance jumps there and back.
    drafts.forEach((d, i) => {
      const typed = d.held ? accounts.filter((a) => a.openingDate === d.date && (a.id === d.accountId || a.id === d.toId)) : [];
      if (typed.length > 0) setInside(keys[i], true, typed, uid).catch(onRefused);
    });
    const news = newsOfDrafts(drafts, keys, nameOf, today).map(holdMoneyNews), forget = () => news.forEach(forgetMoneyNews);
    let how: "sent" | "kept";
    try { how = await sendOrKeep(addTogether(lines, uid, today), () => { forget(); onRefused(); }); } catch (e) { forget(); throw e; }
    const id = idOf(refs);
    untold.set(id, { news, timer: setTimeout(() => tellThem(id), SILENT_MS) });
    for (const d of drafts) if (!loanOfDraft(d)) rememberAccount(d.kind, d.accountId);
    buzz();
    onSaved(keys[0]);
    return { refs, kept: how === "kept" };
  }, [accounts, uid, today, nameOf, rememberAccount, onSaved, onRefused]);

  // The Undo in a message was made before the entry was in the book: what the book holds now says what is taken out of it.
  const now = useRef(ledger);
  now.current = ledger;
  const undo = useCallback(async (refs: EntryRef[]) => {
    const id = idOf(refs), keys = new Set(refs.map(keyOf)), were = now.current.filter((l) => keys.has(l.key));
    // The ten seconds must not run out while a slow line answers: nobody is told of what is being taken back.
    const w = untold.get(id);
    if (w) { untold.delete(id); clearTimeout(w.timer); }
    try { await sendOrKeep(deleteTogether(refs), onRefused); } catch (e) { w?.news.forEach(sendMoneyNews); throw e; }
    void letGo(refs);
    if (w) w.news.forEach(forgetMoneyNews);
    else for (const l of were) tellMoney({ act: "deleted", ...eventOf(l) });
  }, [eventOf, onRefused]);

  const attach = useCallback<NidhiBook["attach"]>((refs, { voice, picture }) => {
    if (voice) void keepFor(refs, { what: "voice", data: voice.data, type: "audio/wav", spoken: voice.spoken });
    if (picture) void keepFor(refs, { what: "picture", data: picture.data, type: picture.type });
  }, []);

  const remind = useCallback(async (what: string, date: string) => {
    const job = setDoc(doc(db, BELL, uid), { moneyReminders: { [`r${Date.now().toString(36)}`]: { what, date, at: Date.now() } } }, { merge: true });
    // Without an answer the phone keeps it and sends it later.
    await Promise.race([job, new Promise((late) => setTimeout(late, 4_000))]);
  }, [uid]);

  const toDetails = useRef(p.openDetails), has = !!p.openDetails;
  toDetails.current = p.openDetails;
  const toMessage = useRef(p.openMessage), reads = !!p.openMessage;
  toMessage.current = p.openMessage;
  const book = useMemo<NidhiBook>(() => ({ ...(reads ? { openMessage: (text: string) => toMessage.current?.(text) } : {}), ...(has ? { openDetails: () => toDetails.current?.() } : {}), today, online, accounts, ledger, categories, categoryOf, usualAccount, nameOf, reminders, standings, brief, save, undo, attach, remind }),
    [today, online, accounts, ledger, categories, categoryOf, usualAccount, nameOf, reminders, standings, brief, save, undo, attach, remind, has, reads]);
  return { book, habits };
}
