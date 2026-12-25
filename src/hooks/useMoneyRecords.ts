import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import { fetchAutoRecords, listenAutoRecords, type AutoRecords } from "@/services/moneyAuto";
import { listenMoneyAccounts, listenTransfers } from "@/services/moneyAccounts";
import { listenMoneyBook } from "@/services/moneyBook";
import { whenTroubled } from "@/services/moneyListen";
import type { MoneyEntry } from "@/utils/moneyBook";
import { billsFrom } from "@/utils/moneyRepeat";
import { booksStart, type MoneyAccount, type MoneyRecords, type Transfer } from "@/utils/moneyAccounts";

/** From which day each kind is listened to. "" = from the very beginning. */
export interface Reach { auto: string; entries: string }

/**
 * What the books need (2026-12-22). They are shown from the earliest day a live account's book began, so nothing older is read: that keeps a
 * page opened many times a day cheap (`services/moneyAuto`). Entries go back three months at least, for the usual categories and the
 * monthly bills. Before the first account every entry shows, and today's sales are needed for the balance about to be typed.
 */
export function reachOf(accounts: MoneyAccount[], today: string): Reach {
  const from = booksStart(accounts);
  if (!from) return { auto: today, entries: "" };
  const habits = billsFrom(today);
  return { auto: from, entries: from < habits ? from : habits };
}

const earlier = (a: string, b: string) => (a < b ? a : b);

const PARTS = { accounts: false, transfers: false, entries: false, leads: false, payroll: false, settlements: false };
/** The listeners behind them (`OnWord`). */
const AUTO = ["leads", "payroll", "settlements"], KINDS = ["expense", "income"], WORDS = ["accounts", "transfers", ...KINDS, ...AUTO];
/** The server is there but slow: that long somebody who has just typed a balance waits for it. */
const WORD_PATIENCE = 8000;

/** The money book, live: accounts, entries, transfers, and the records its automatic lines come from. */
export function useMoneyRecords(uid: string, today: string, onTrouble: () => void) {
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [entries, setEntries] = useState<MoneyEntry[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [auto, setAuto] = useState<AutoRecords>({ leads: [], payroll: [], settlements: [] });
  const [here, setHere] = useState(PARTS);
  /** The list of accounts may not be read, or could not be: there is no book to show, and nothing may be added to it. */
  const [refused, setRefused] = useState(false);
  const arrived = useCallback((...parts: (keyof typeof PARTS)[]) => setHere((h) => (parts.every((p) => h[p]) ? h : { ...h, ...Object.fromEntries(parts.map((p) => [p, true])) })), []);
  const wait = useCallback((...parts: (keyof typeof PARTS)[]) => setHere((h) => (parts.every((p) => !h[p]) ? h : { ...h, ...Object.fromEntries(parts.map((p) => [p, false])) })), []);

  /** Which of them is the server's word by now, and not only what this device had kept. */
  const words = useRef(new Map<string, boolean>());
  /** All of them are: what is seen now is how it stands, not how it stood when the phone was last open. */
  const [sure, setSure] = useState(false);
  const weigh = useCallback(() => setSure(WORDS.every((p) => !!words.current.get(p))), []);
  const heard = useCallback((part: string, sure: boolean) => { words.current.set(part === "every lead" ? "leads" : part, sure); weigh(); }, [weigh]);
  const unheard = (parts: string[]) => { parts.forEach((p) => words.current.set(p, false)); weigh(); };

  useEffect(() => whenTroubled(onTrouble), [onTrouble]);
  useEffect(() => {
    if (!uid) return;
    unheard(["accounts", "transfers"]);
    const stops = [
      listenMoneyAccounts((all) => { setAccounts(all); arrived("accounts"); }, () => setRefused(true), heard),
      listenTransfers((all, done) => { setTransfers(all); if (done) arrived("transfers"); }, onTrouble, heard),
    ];
    return () => stops.forEach((stop) => stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  // Only ever wider: a balance typed again today needs less than what is here already, and listening anew would read it all again.
  const need = here.accounts ? reachOf(accounts, today) : null;
  const [reach, setReach] = useState<Reach | null>(null);
  const needAuto = need?.auto, needEntries = need?.entries;
  useEffect(() => {
    if (needAuto === undefined || needEntries === undefined) return;
    const auto = earlier(needAuto, reach?.auto ?? needAuto), entries = earlier(needEntries, reach?.entries ?? needEntries);
    if (auto === reach?.auto && entries === reach.entries) return;
    // Together with the new reach, so that no frame shows a balance made of too little.
    if (auto !== reach?.auto) wait("leads", "payroll", "settlements");
    if (entries !== reach?.entries) wait("entries");
    setReach({ auto, entries });
  }, [needAuto, needEntries, reach, wait]);

  const autoFrom = reach?.auto, entriesFrom = reach?.entries;
  useEffect(() => {
    if (!uid || autoFrom === undefined) return;
    unheard(AUTO);
    // The balance waits for all three: without the salaries it would show too much for a moment, and then fall.
    return listenAutoRecords(autoFrom, (part) => { setAuto((a) => ({ ...a, ...part })); arrived(...(Object.keys(part) as (keyof AutoRecords)[])); }, onTrouble, heard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, autoFrom]);
  useEffect(() => {
    if (!uid || entriesFrom === undefined) return;
    unheard(KINDS);
    return listenMoneyBook((all, done) => { setEntries(all); if (done) arrived("entries"); }, onTrouble, entriesFrom, heard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, entriesFrom]);

  // A wider reach is listened to only after the render that found it: until then, what is here is not enough.
  const loading = Object.values(here).includes(false) || !reach || (!!need && (need.auto < reach.auto || need.entries < reach.entries));
  const records = useMemo<MoneyRecords>(() => ({ entries, transfers, ...auto }), [entries, transfers, auto]);
  const latest = useRef({ accounts, records });
  latest.current = { accounts, records };

  /**
   * The accounts, and everything that moved since `day`: what is here already, or read once when an account is typed for an earlier day.
   * `sure`: as the server has it at this moment. On a phone opened from its own memory a sale of this morning may still be on its way, and a
   * balance typed without it would grow by that sale when it comes (2026-12-23).
   */
  const bookSince = useCallback(async (day: string, sure = false): Promise<{ accounts: MoneyAccount[]; records: MoneyRecords }> => {
    if (loading) throw new Error("The book is still loading. Try again in a moment.");
    const until = Date.now() + (navigator.onLine === false ? 0 : WORD_PATIENCE);
    while (sure && !WORDS.every((p) => words.current.get(p))) {
      if (Date.now() >= until) throw new Error("A balance needs the internet: the newest entries have to be here first. Connect and try again.");
      await new Promise((r) => setTimeout(r, 100));
    }
    const { accounts, records } = latest.current;
    return { accounts, records: !day || day >= autoFrom! ? records : { ...records, ...(await fetchAutoRecords(day)) } };
  }, [loading, autoFrom]);

  return { accounts, records, loading, refused, sure: sure && !loading, bookSince };
}

/**
 * The names of these people, each read once while the page is open: listening to all of `users` for a handful of names was 150 reads at
 * every opening. A name that has not come yet is empty, not "Team member", which would turn into a name under the reader's eyes.
 */
export function usePeopleNames(uids: (string | undefined)[]): (uid: string | undefined) => string {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const asked = useRef(new Set<string>());
  const wanted = [...new Set(uids.filter((u): u is string => !!u))].sort().join(" ");
  useEffect(() => {
    const keep = (uid: string, name: unknown) => setNames((had) => new Map(had).set(uid, String(name ?? "").trim() || "Team member"));
    for (const uid of wanted.split(" ")) {
      if (!uid || asked.current.has(uid)) continue;
      asked.current.add(uid);
      getDoc(doc(db, "users", uid)).then((snap) => keep(uid, snap.data()?.name), () => { asked.current.delete(uid); keep(uid, ""); });
    }
  }, [wanted]);
  return useCallback((uid) => (uid ? names.get(uid) ?? "" : ""), [names]);
}
