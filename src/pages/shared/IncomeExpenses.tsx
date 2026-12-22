import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { addDays, format } from "date-fns";
import { AnimatePresence } from "framer-motion";
import { ArrowLeftRight, BadgeCheck, CircleAlert, CloudOff, Plus, Wallet, X } from "lucide-react";
import "@/components/money/money.css";
import AccountsSheet from "@/components/money/AccountsSheet";
import AccountWallet, { type AccountFilter } from "@/components/money/AccountWallet";
import ActivityList, { ActivityTools, DownloadButton, SearchButton, type KindFilter } from "@/components/money/ActivityList";
import AddMoneySheet, { type SheetMode, type SheetSave, type SheetStart } from "@/components/money/AddMoneySheet";
import BalanceHero from "@/components/money/BalanceHero";
import CheckSheet, { type CheckDraft } from "@/components/money/CheckSheet";
import EntrySheet from "@/components/money/EntrySheet";
import { GetAppButton, GetAppLink, GetAppSheet } from "@/components/money/GetApp";
import MoneyAlert from "@/components/money/MoneyAlert";
import MoneyInsights, { InsightsWait } from "@/components/money/MoneyInsights";
import PeriodControl from "@/components/money/PeriodControl";
import StartSheet from "@/components/money/StartSheet";
import ThemeSwitch from "@/components/money/ThemeSwitch";
import UsualBills, { useUsualBills } from "@/components/money/UsualBills";
import { accountSkins } from "@/components/money/accountStyle";
import { shortCategory } from "@/components/money/categoryStyle";
import { lineTitle } from "@/components/money/lineWords";
import { CategoryTile, Trouble } from "@/components/money/parts";
import { buzz, inWords, periodTitle, shortDay, useOnline, useQuestion, useWide } from "@/components/money/screen";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useMoneyRecords, usePeopleNames } from "@/hooks/useMoneyRecords";
import { useToday } from "@/hooks/useToday";
import { addMoneyEntry, deleteMoneyEntry, newMoneyId, sendOrKeep, updateMoneyEntry } from "@/services/moneyBook";
import {
  addTransfer, deleteTransfer, moveAutoLine, newAccountId, newTransferId, saveAccounts, saveCheck, setAccountArchived, updateTransfer,
} from "@/services/moneyAccounts";
import { forgetMoneyNews, startMoneyNews, tellMoney } from "@/services/moneyNews";
import { formatMoney } from "@/utils/formatters";
import { isMoneyRole } from "@/utils/moneyApp";
import { currentCycleMonth, currentMonth, defaultPeriodFilter, periodBounds, periodLabel, withinPeriod, type PeriodFilter } from "@/utils/periodFilter";
import { categoriesByUse, categoryOfParty, type MoneyEntry, type MoneyKind } from "@/utils/moneyBook";
import type { MoneyEvent } from "@/utils/moneyNews";
import {
  accountFigures, balanceSeries, buildLedger, isCounted, ledgerCsv, ledgerTotals, saleLines, salesAccountOf, sortAccounts, totalBalance, touchesAccount,
  type AccountEdit, type LedgerLine, type MoneyAccount, type Transfer,
} from "@/utils/moneyAccounts";
import { checksDue, checkState } from "@/utils/moneyCheck";
import type { Bill } from "@/utils/moneyRepeat";
import { pendingSales } from "@/utils/salePayments";
import { isAwaitingApproval } from "@/utils/salesRevenue";

/**
 * Income & Expenses: the company's money, account by account (accounts 2026-12-21; this design 2026-12-22).
 *
 * The balance and how it moved, the accounts as cards in a wallet, then the day-by-day activity — hand-made entries,
 * transfers, and the sales, salaries and incentives that come in and go out by themselves — and the insights. Choosing an account or a
 * period narrows all of it at once. Wide enough, the accounts and the insights stand beside the activity; on a phone they
 * are above it and behind a tab. Everything is added through ONE sheet. The four admins write; anyone else would only read.
 *
 * It is drawn in two places: inside DTS-OS, and alone in the DTS Money app (`src/money/`), which gives it a `shell`: its own title, and
 * the bell and the settings beside it.
 *
 * A notification, a shortcut of the phone or a shared screenshot leads here by a link: `?entry=<line>` opens that line, `?add=expense`
 * the form (with `&shared=1` the picture another app sent goes into it), `?do=check` the monthly check, `?do=bills` the usual bills.
 */
export interface MoneyShell {
  title: string;
  tools: React.ReactNode;
  /** The app is locked: what a link asks for waits until it is open. */
  locked?: boolean;
  /** The payment screenshot another app sent here. */
  takePicture?: () => Promise<File | null>;
}

const LAST_KEY = "dts.money.lastAccount.";
const lastAccount = (mode: string): string => { try { return localStorage.getItem(LAST_KEY + mode) ?? ""; } catch { return ""; } };
const rememberAccount = (mode: string, id: string) => { try { if (id) localStorage.setItem(LAST_KEY + mode, id); } catch { /* private mode */ } };

/** "Not now" on the monthly check: until this day, on this device. */
const LATER_KEY = "dts.money.checkLater";
const laterThan = (): string => { try { return localStorage.getItem(LATER_KEY) ?? ""; } catch { return ""; } };

/** `id`: every opening is a new sheet. Opened again while the last one is still leaving, it must not come back with its amount. */
type Sheet = { id: number; mode: SheetMode; entry?: MoneyEntry; transfer?: Transfer; start?: SheetStart };

/** "Not now" on the monthly check is this many days of quiet. */
const LATER_DAYS = 3;

/** Nothing is lost without internet: the phone keeps it and sends it up itself. */
const KEPT = "Saved on this phone. It goes up by itself when the internet is back.";

/** A link to an entry that is not here yet: somebody has added it this moment, and it is still on its way to this screen. */
const ON_ITS_WAY_MS = 8000;

/** The page needs this much for two columns: less, and the rows of the activity would wrap. */
const TWO_COLUMNS = 980;

export default function IncomeExpenses({ shell }: { shell?: MoneyShell }) {
  const uid = useAuthStore((s) => s.user?.uid ?? "");
  const myName = useAuthStore((s) => s.user?.name ?? "");
  // The four admins read and write the book (2026-12-21); the Firestore rules say the same, so a hidden button is never
  // the only guard. Anyone else would be view only.
  const isAdmin = useAuthStore((s) => isMoneyRole(s.user?.role));
  const { toast } = useToast();
  /** The word after something was done, or was not: the app's own message, dressed for this screen. */
  const say = useCallback((title: string, description?: string, bad = false, undo?: () => void) => {
    toast({
      title, description, className: "mn mn-toast", variant: bad ? "destructive" : "default",
      action: undo && <ToastAction altText="Undo" className="mn-undo" onClick={undo}>Undo</ToastAction>,
    });
  }, [toast]);
  const { ask, question } = useQuestion();
  const today = useToday();

  const trouble = useCallback(() => say("Could not load part of the book", "Check the connection and open the page again.", true), [say]);
  const { accounts, records, loading, refused, recordsSince } = useMoneyRecords(uid, today, trouble);
  const canEdit = isAdmin && !refused;
  const { entries, leads } = records;
  useEffect(startMoneyNews, []);

  const [period, setPeriod] = useState<PeriodFilter>(() => defaultPeriodFilter("cycle"));
  const [tab, setTab] = useState<"activity" | "insights">("activity");
  const [selected, setSelected] = useState<AccountFilter>("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [managing, setManaging] = useState<{ id: number; editId?: string } | null>(null);
  /** The sheet that takes every balance at once; 0 = shut. */
  const [typing, setTyping] = useState(0);
  const [check, setCheck] = useState<CheckDraft | null>(null);
  const [hiddenUntil, setHiddenUntil] = useState(laterThan);
  const [getApp, setGetApp] = useState(0);
  const openings = useRef(0);
  const [fresh, setFresh] = useState<string | null>(null);

  const live = useMemo(() => sortAccounts(accounts.filter((a) => !a.archived)), [accounts]);
  const skins = useMemo(() => accountSkins(accounts), [accounts]);
  const accountName = useCallback((id: string | null | undefined) => (id ? accounts.find((a) => a.id === id)?.name ?? "Old account" : "No account"), [accounts]);

  // Only what is on or after each account's opening date: the owner starts the books from the balance he types (isCounted).
  const ledger = useMemo(() => buildLedger({ ...records, accounts }).filter((l) => isCounted(l, live)), [records, accounts, live]);
  const line = detail ? ledger.find((l) => l.key === detail) : undefined;
  const authors = useMemo(() => [...new Set(ledger.map((l) => l.addedBy))], [ledger]);
  const userName = usePeopleNames([...authors, line?.byUid]);
  const bounds = useMemo(() => periodBounds(period), [period]);
  const figures = useMemo(() => accountFigures(live, ledger, { window: bounds }), [live, ledger, bounds]);
  const total = useMemo(() => totalBalance(live, figures), [live, figures]);

  const account = live.find((a) => a.id === selected);
  const scope = useMemo(() => (account ? [account] : live), [account, live]);
  const scopedAll = useMemo(() => (account ? ledger.filter((l) => touchesAccount(l, account.id)) : ledger), [ledger, account]);
  const scopedPeriod = useMemo(() => scopedAll.filter((l) => withinPeriod(l.date, period)), [scopedAll, period]);
  const totals = useMemo(() => ledgerTotals(scopedPeriod), [scopedPeriod]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    // An amount typed as the screen writes it finds it too: "₹25,000", "616.50".
    const typed = /^₹?\s*\d[\d,]*(\.\d*)?$/.test(q) ? q.replace(/[₹,\s]/g, "") : "";
    const hasAmount = (n: number) => !!typed && (typed.includes(".") ? n.toFixed(2) : String(n)).includes(typed);
    return scopedPeriod.filter((l) => {
      if (kind !== "all" && l.kind !== kind) return false;
      if (category && l.category !== category) return false;
      if (!q || hasAmount(l.amount)) return true;
      return `${l.description} ${l.category} ${l.party ?? ""} ${l.amount} ${accountName(l.accountId)} ${l.toAccountId ? accountName(l.toAccountId) : ""}`.toLowerCase().includes(q);
    });
  }, [scopedPeriod, kind, category, search, accountName]);

  const points = useMemo(() => balanceSeries(scope, ledger, bounds, today), [scope, ledger, bounds, today]);
  // Before the first account there is no balance to know: what came in less what went out stands in for it.
  const noAccounts = live.length === 0;
  /** The very first visit: one card that says what to do. No figures, filters or charts about nothing. */
  const blank = !loading && noAccounts && ledger.length === 0;
  const change = noAccounts ? null : Math.round(scope.reduce((sum, a) => { const f = figures.get(a.id); return sum + (f ? f.inflow - f.outflow : 0); }, 0) * 100) / 100;
  const heroValue = noAccounts ? totals.net : account ? figures.get(account.id)?.balance ?? 0 : total;
  const chartNote = useMemo(() => {
    if (points.length > 0 || !bounds || scope.length === 0) return null;
    const days = scope.map((a) => a.openingDate).sort();
    if (!days[0]) return null;
    return bounds.to < days[0]
      ? `The books start on ${shortDay(days[0])}. There is nothing before that day.`
      : `The balance line starts on ${shortDay(days[days.length - 1])}, when every account was open.`;
  }, [points, bounds, scope]);
  // Accounts exist but none holds a balance yet: ask for the starting amounts (cash, bank …) — the count begins from that day.
  const needsBalances = !loading && !noAccounts && canEdit && live.every((a) => a.openingBalance === 0);
  const basis = period.monthBasis ?? "calendar";
  const chartEnd = period.mode === "month" ? period.month : basis === "cycle" ? currentCycleMonth() : currentMonth();
  const span = period.mode === "career" ? "since the books opened" : period.mode === "day" ? (period.day === today ? "today" : "that day") : "in this period";

  const sales = salesAccountOf(accounts);
  const defaultAccountId = useCallback((mode: SheetMode): string => {
    const last = lastAccount(mode);
    const ok = (id: string) => live.some((a) => a.id === id);
    if (mode === "income") return sales?.id ?? (ok(last) ? last : live[0]?.id ?? "");
    if (account && mode !== "transfer") return account.id;
    return ok(last) ? last : sales?.id ?? live[0]?.id ?? "";
  }, [live, sales, account]);
  const categories = useCallback((k: MoneyKind) => categoriesByUse(entries, k), [entries]);
  const categoryOf = useCallback((k: MoneyKind, party: string | null | undefined) => categoryOfParty(entries, k, party), [entries]);
  const balances = useMemo(() => new Map([...accountFigures(accounts, ledger)].map(([id, f]) => [id, f.balance])), [accounts, ledger]);

  const exportCsv = () => {
    const blob = new Blob([`\uFEFF${ledgerCsv(shown, accountName)}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dts-money-${periodLabel(period).replace(/[^\w]+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const add = (mode: SheetMode, start?: SheetStart) => setSheet({ id: ++openings.current, mode, start });
  const typeAll = () => { setManaging(null); setTyping(++openings.current); };
  const manage = (editId?: string) => (accounts.length === 0 ? typeAll() : setManaging({ id: ++openings.current, editId }));
  const open = useCallback((l: LedgerLine) => setDetail(l.key), []);
  const edit = useCallback((l: LedgerLine) => {
    setDetail(null);
    if (l.transfer) setSheet({ id: ++openings.current, mode: "transfer", transfer: l.transfer });
    else if (l.entry) setSheet({ id: ++openings.current, mode: l.entry.kind, entry: l.entry });
  }, []);

  const startCheck = (accountId = "") => setCheck({ id: ++openings.current, step: accountId ? "ask" : "pick", accountId, day: today, typed: "" });
  /** From the check to an entry: the check waits, and comes back with the difference worked out again. */
  const leaveCheck = () => setCheck((c) => c && { ...c, id: ++openings.current });
  // What only the check asks for.
  const checking = !!check;
  // The sales no balance counts: those that wait for approval, and those the typed balance held already.
  const awaiting = useMemo(() => {
    if (!checking) return [];
    const inside = new Set(accounts.flatMap((a) => a.inside ?? []));
    return [...saleLines(leads, accounts, isAwaitingApproval), ...saleLines(leads, accounts).filter((l) => inside.has(l.key))];
  }, [checking, leads, accounts]);
  const owed = useMemo(() => (checking ? pendingSales(leads).map((s) => ({ client: (s.lead.realName || s.lead.displayName || "").trim() || "A client", amount: s.pending })) : []), [checking, leads]);
  const checkable = useMemo(() => live.filter((a) => a.openingDate), [live]);
  const due = useMemo(() => checksDue(checkable, today), [checkable, today]);
  const canCheck = canEdit && !loading && checkable.length > 0;

  // The usual bills nobody has added yet. Before the count begins there is no balance they would be missing from.
  const { bills, put: putBill } = useUsualBills(entries, today, checkable.map((a) => a.openingDate).sort()[0] ?? "", canCheck && !needsBalances);
  const billsRef = useRef<HTMLElement>(null);
  const addBill = (b: Bill) => add("expense", {
    amount: b.last.amount, guess: true, category: b.last.category, description: b.title === b.last.category ? "" : b.title, party: b.last.party,
    accountId: live.some((a) => a.id === b.last.accountId) ? b.last.accountId : undefined,
    note: `Filled in from ${shortDay(b.last.date)}. Change what is different this time.`,
  });
  const skipBill = (b: Bill) => {
    putBill(b, true);
    say(`${b.title}: not this month`, "It is asked again next month.", false, () => putBill(b, false));
  };

  /**
   * Save it, and tell the others (`event`; null = nothing worth telling). The write is in the book on this device at once; without internet
   * it is kept and goes up later, and so does the news of it. Refused later on, it is said here and nobody else hears of it. True = kept.
   */
  const write = useCallback(async (job: Promise<unknown>, event: Omit<MoneyEvent, "id" | "at"> | null): Promise<boolean> => {
    let told = "";
    const how = await sendOrKeep(job, () => {
      if (told) forgetMoneyNews(told);
      say("It was not saved after all", `${event ? `${formatMoney(event.amount)}${event.category ? ` · ${shortCategory(event.category)}` : ""}. ` : ""}The server refused it. Do it once more.`, true);
    });
    if (event) told = tellMoney(event);
    return how === "kept";
  }, [say]);

  /** Accounts, new or changed, all at once. A balance typed for now is told to the others. */
  const saveAll = async (edits: AccountEdit[]): Promise<boolean> => {
    // What moved since the day it is counted from has to be known first: it is taken off a balance typed for now, and none of it may
    // change its place with the accounts.
    const days = edits.flatMap((e) => [e.input.openingDate, e.existing?.openingDate]).filter((d): d is string => !!d).sort();
    const known = await recordsSince(days[0] ?? today);
    const typed = edits.filter((e) => e.input.asOfNow).map((e) => ({ name: e.input.name.trim(), amount: e.input.openingBalance }));
    return write(saveAccounts(edits, uid, today, accounts, known),
      typed.length > 0 ? { act: "balance", amount: Math.round(typed.reduce((sum, a) => sum + a.amount, 0) * 100) / 100, accounts: typed } : null);
  };
  const startFrom = async (a: MoneyAccount, opening: number) => {
    try { await saveAll([{ id: a.id, existing: a, input: { name: a.name, kind: a.kind, openingBalance: opening, openingDate: a.openingDate, salesLand: a.salesLand, inside: [] } }]); }
    catch { say("Could not change the starting balance", "Check the connection and try again.", true); }
  };

  /** The account that was compared on the sheet now open. The others hear how it ended, once, when the sheet closes. */
  const compared = useRef("");
  const closeCheck = () => {
    setCheck(null);
    const a = accounts.find((x) => x.id === compared.current);
    const state = a && checkState(a, ledger);
    compared.current = "";
    if (state) tellMoney({ act: "checked", account: a.name, amount: state.check.balance, before: Math.round((state.check.balance - state.off) * 100) / 100, day: state.check.date === today ? undefined : state.check.date });
  };
  const eventOf = useCallback((l: LedgerLine): Pick<MoneyEvent, "what" | "key" | "amount" | "category" | "description" | "party" | "account" | "to" | "day"> => ({
    what: l.kind, key: l.key, amount: l.amount, description: l.description || undefined, party: l.party || undefined, day: l.date === today ? undefined : l.date,
    ...(l.kind === "transfer" ? { to: accountName(l.toAccountId) } : { category: l.category }), account: l.accountId ? accountName(l.accountId) : undefined,
  }), [today, accountName]);

  const remove = useCallback(async (l: LedgerLine) => {
    const yes = await ask({
      title: `Delete this ${l.kind}?`,
      text: `“${lineTitle(l, accountName)}”, ${formatMoney(l.amount)} on ${shortDay(l.date)}. The balances change with it, and it cannot be undone.`,
      action: "Delete",
    });
    if (!yes) return;
    try {
      const kept = await write(l.transfer ? deleteTransfer(l.transfer) : deleteMoneyEntry(l.entry!), { act: "deleted", ...eventOf(l) });
      setDetail(null);
      if (!checking) say("Deleted", kept ? KEPT : undefined); // the check that comes back says what is different now
    } catch {
      say("Could not delete", "Check the connection and try again.", true);
    }
  }, [ask, accountName, say, checking, write, eventOf]);

  /** An automatic line, into the account its money really went through. */
  const move = async (l: LedgerLine, to: MoneyAccount): Promise<boolean> => {
    if (l.date < to.openingDate) {
      const yes = await ask({
        title: `Put it in ${to.name}?`,
        text: `${to.name} is counted from ${shortDay(to.openingDate)}, so the balance typed for it already holds this money. The line leaves the list.`,
        action: "Put it there", calm: true,
      });
      if (!yes) return false;
    }
    try { await moveAutoLine(l, to.id, accounts, uid); }
    catch { say("Could not change the account", "Check the connection and try again.", true); return false; }
    const back = l.accountId!;
    say(`Now in ${to.name}`, `${formatMoney(l.amount)} · ${lineTitle(l, accountName)}`, false, () => {
      moveAutoLine({ ...l, accountId: to.id, homeAccountId: l.homeAccountId ?? back }, back, accounts, uid)
        .then(() => say(`Back in ${accountName(back)}`), () => say("Could not undo it", "Check the connection and try again.", true));
    });
    return true;
  };

  const save = async (payload: SheetSave) => {
    let key: string;
    /** The word after saving; none over a check, which comes back and says it better. */
    const done = (title: string, description: string, kept: boolean) => { if (!checking) say(title, kept ? `${description}\n${KEPT}` : description); };
    /** What the news says about either kind. */
    const news = (amount: number, was: { amount: number } | undefined, date: string) => ({
      act: was ? "changed" as const : "added" as const, key, amount, before: was && was.amount !== amount ? was.amount : undefined, day: date === today ? undefined : date,
    });
    if (payload.type === "transfer") {
      const { input } = payload, was = sheet?.transfer;
      const id = was?.id ?? newTransferId();
      key = `transfer#${id}`;
      const kept = await write(was ? updateTransfer(was, input, uid, today) : addTransfer(input, uid, today, id),
        { ...news(input.amount, was, input.date), what: "transfer", description: input.note?.trim() || undefined, account: accountName(input.fromId), to: accountName(input.toId) });
      rememberAccount("transfer", input.fromId);
      done(was ? "Saved" : "Transferred", `${formatMoney(input.amount)} · ${accountName(input.fromId)} → ${accountName(input.toId)}`, kept);
    } else {
      const { input } = payload, was = sheet?.entry;
      const id = was?.id ?? newMoneyId(input.kind);
      key = `${input.kind}#${id}`;
      const account = input.accountId ? accountName(input.accountId) : undefined;
      const kept = await write(was ? updateMoneyEntry(was, input, uid, today) : addMoneyEntry(input, uid, today, id),
        { ...news(input.amount, was, input.date), what: input.kind, category: input.category.trim(), description: input.description.trim(), party: input.party?.trim() || undefined, account });
      rememberAccount(input.kind, input.accountId ?? "");
      done(was ? "Saved" : input.kind === "income" ? "Income added" : "Expense added", `${formatMoney(input.amount)} · ${shortCategory(input.category)}${account ? ` · ${account}` : ""}`, kept);
    }
    buzz();
    setSheet(null);
    setFresh(key);
  };
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 2600);
    return () => clearTimeout(t);
  }, [fresh]);

  // ── Links ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const [params, setParams] = useSearchParams();
  const link = { entry: params.get("entry"), add: params.get("add"), run: params.get("do") };
  const isHere = !!link.entry && ledger.some((l) => l.key === link.entry);
  /** A form that is open is never pushed aside: the link waits until it is closed. */
  const free = !shell?.locked && !sheet && !managing && !typing;
  useEffect(() => {
    if (!free || !(link.entry || link.add || link.run)) return;
    // Followed once: afterwards the address is the page's own again, and the same link can be used a second time.
    const followed = () => {
      const rest = new URLSearchParams(params);
      ["entry", "add", "shared", "do"].forEach((k) => rest.delete(k));
      setParams(rest, { replace: true });
      setDetail(null);
      leaveCheck();
    };
    if (link.entry) {
      if (isHere) { followed(); setDetail(link.entry); return; }
      if (loading) return;
      const late = setTimeout(() => { followed(); say("That entry is not in the list", "It was deleted, or it is from before the count began."); }, ON_ITS_WAY_MS);
      return () => clearTimeout(late);
    }
    if (link.add) {
      const mode = (["expense", "income", "transfer"] as const).find((m) => m === link.add);
      const shared = params.get("shared") ? shell?.takePicture?.() : undefined;
      followed();
      if (mode && canEdit) void Promise.resolve(shared).then((picture) => add(mode, picture ? { picture } : undefined));
      return;
    }
    if (loading) return;
    followed();
    if (link.run === "check" && canCheck) startCheck(due.accounts.length === 1 ? due.accounts[0].id : "");
    if (link.run === "bills" && canCheck) {
      if (bills.length === 1) addBill(bills[0]);
      else if (bills.length === 0) say("Every usual bill is added");
      else {
        const list = billsRef.current;
        scrollTo(list);
        list?.setAttribute("data-look", "");
        setTimeout(() => list?.removeAttribute("data-look"), 2200);
      }
    }
  });

  // ── Layout ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const page = useRef<HTMLDivElement>(null);
  const totalRef = useRef<HTMLParagraphElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const activity = useRef<HTMLElement>(null);
  const wide = useWide(page, TWO_COLUMNS);
  const { scrolled, past } = useScrolled(page, totalRef);
  useStayInView(rail, wide);

  // A frame later than the render: Safari puts the cursor in a new field just after it, which would stop a scroll already on its way.
  const showActivity = () => requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(activity.current)));
  /** From the insights: this category's entries, and nothing else. */
  const pick = (k: MoneyKind, c: string) => {
    setKind(k); setCategory(c); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  /** On a phone the field and what it finds go to the top, above the keyboard. */
  const startSearch = () => { setSearching(true); showActivity(); };

  const label = account ? account.name : noAccounts && !loading ? "Money left" : "Total money";
  const online = useOnline();
  const filtered = !!search.trim() || kind !== "all" || !!category;
  const checked = account && canCheck ? checkState(account, ledger) : null;

  const hero = (
    <BalanceHero label={label} skin={account && skins.get(account.id)} value={heroValue} now={!noAccounts && !!bounds && bounds.to < today} points={points} change={change} totals={totals}
      moved={change === null ? 0 : Math.round((change - totals.net) * 100) / 100} span={span} today={today} loading={loading} chartNote={chartNote} viewOnly={!canEdit} totalRef={totalRef}
      period={<PeriodControl value={period} onChange={setPeriod} today={today} />}
      foot={account && canCheck && (
        <div className="mn-checked" data-test="account-checked">
          {!checked ? <span>Not checked against {account.kind === "cash" ? "the cash" : "the bank"} yet</span>
            : checked.off === 0 ? <span data-good><BadgeCheck size={17} strokeWidth={2.2} aria-hidden="true" />Matched on {shortDay(checked.check.date)}</span>
              : <span data-warn><CircleAlert size={17} strokeWidth={2.2} aria-hidden="true" />{formatMoney(Math.abs(checked.off))} different on {shortDay(checked.check.date)}</span>}
          <button type="button" className="mn-link" onClick={() => startCheck(account.id)} data-test="check-account">{account.kind === "cash" ? "Count it" : "Check"}</button>
        </div>
      )} />
  );
  const setup = !loading && noAccounts && (
    <section className="mn-panel mn-setup">
      <span className="mn-setup-cards" aria-hidden="true"><i style={{ "--c1": "#1C763B", "--c2": "#125027" } as React.CSSProperties} /><i style={{ "--c1": "#BA440A", "--c2": "#8A2F06" } as React.CSSProperties} /></span>
      <h2 className="mn-h2">{canEdit ? "Start with what you have" : "No accounts yet"}</h2>
      <p>{canEdit ? "Type what the bank, the cash box and your own account hold right now. From then on every sale, salary and entry moves them by itself." : "The balances show here once an admin adds the accounts."}</p>
      {canEdit && <button type="button" className="mn-btn is-solid" onClick={typeAll} data-test="start-count">Type the balances</button>}
    </section>
  );
  const hint = needsBalances ? (
    <div className="mn-panel mn-hint" data-test="set-balances-hint" role="status">
      <Wallet size={26} strokeWidth={1.9} aria-hidden="true" />
      <div><b>What does each account hold today?</b><p>Type it once. New sales and entries move the balance from then on; old history is left out.</p></div>
      <button type="button" className="mn-btn is-solid" onClick={typeAll} data-test="set-balances">Set</button>
    </div>
  ) : canCheck && due.accounts.length > 0 && hiddenUntil <= today && (
    <div className="mn-panel mn-hint" data-test="check-due" role="status">
      <BadgeCheck size={27} strokeWidth={1.9} aria-hidden="true" />
      <div><b>{format(new Date(`${due.day}T00:00:00`), "MMMM")} is over</b><p>Does {inWords(due.accounts.map((a) => a.name))} still hold what the app says? Check it once a month, and no entry stays missing.</p></div>
      <button type="button" className="mn-btn is-solid" onClick={() => startCheck(due.accounts.length === 1 ? due.accounts[0].id : "")} data-test="check-due-start">Check</button>
      <button type="button" className="mn-round is-small" aria-label="Not now" title="Not now" data-test="check-due-later" onClick={() => {
        const until = format(addDays(new Date(`${today}T00:00:00`), LATER_DAYS), "yyyy-MM-dd");
        try { localStorage.setItem(LATER_KEY, until); } catch { /* private mode: until the page is opened again */ }
        setHiddenUntil(until);
      }}><X size={15} strokeWidth={2.6} aria-hidden="true" /></button>
    </div>
  );
  const wallet = (loading || !noAccounts) && (
    <AccountWallet accounts={live} skins={skins} figures={figures} total={total} selected={account ? account.id : "all"} onSelect={setSelected} stacked={wide} loading={loading} onEdit={canEdit && !loading ? () => manage() : undefined} onCheck={canCheck ? () => startCheck(account?.id) : undefined} />
  );
  const insights = loading ? <InsightsWait /> : (
    <MoneyInsights accounts={live} skins={skins} figures={figures} periodLines={scopedPeriod} allLines={scopedAll} basis={basis} chartEnd={chartEnd} today={today} nameOfUser={userName} onPick={pick} showAccounts={!account && live.length > 1} />
  );
  const list = (
    <>
      <ActivityTools kind={kind} onKind={(k) => { setKind(k); setCategory(null); }} search={search} onSearch={setSearch} searching={searching || !!search} onSearching={setSearching} wide={wide} />
      {category && (
        <p className="mn-only">Only
          <button type="button" className="mn-chip" onClick={() => { setCategory(null); setKind("all"); }} aria-label={`Only ${category}. Show everything again.`}><CategoryTile category={category} size="tiny" />{shortCategory(category)}<X size={14} strokeWidth={2.8} aria-hidden="true" /></button>
        </p>
      )}
      <ActivityList lines={shown} loading={loading} today={today} accountId={account?.id} freshKey={fresh} nameOfAccount={accountName} nameOfUser={userName} canEdit={canEdit} onOpen={open} onEdit={edit} onDelete={remove}
        empty={filtered && scopedPeriod.length > 0
          ? { title: "Nothing found", text: search.trim() ? `No entry matches “${search.trim()}” in ${periodTitle(period, today)}.` : `There is none of this in ${periodTitle(period, today)}.` }
          : ledger.length === 0
            ? { title: "Nothing here yet", text: canEdit ? "Add the first income or expense. Approved sales and paid salaries come by themselves." : "Entries show here once they are added." }
            : { title: "No activity", text: `Nothing moved ${account ? `in ${account.name} ` : ""}in ${periodTitle(period, today)}.` }} />
    </>
  );
  const usual = <UsualBills bills={bills} onAdd={addBill} onSkip={skipBill} innerRef={billsRef} />;
  const download = <DownloadButton onClick={exportCsv} disabled={loading || shown.length === 0} />;

  return (
    <div className="mn mn-page" ref={page} data-app={shell ? "" : undefined}>
      <header className="mn-head" data-stuck={scrolled || undefined} data-past={past || undefined}>
        <div className="mn-head-titles">
          <h1 className="mn-h1">{shell?.title ?? "Income & Expenses"}</h1>
          <p className="mn-head-mini mn-num" aria-hidden="true"><b>{loading ? "" : formatMoney(heroValue)}</b>{label}</p>
        </div>
        <div className="mn-head-tools">
          {shell ? shell.tools : <><GetAppButton onClick={() => setGetApp(++openings.current)} /><ThemeSwitch /></>}
          {canEdit && <div className="mn-actions">
            <button type="button" className="mn-btn" onClick={() => add("transfer")} data-test="add-transfer" aria-label="Transfer" title="Transfer"><ArrowLeftRight size={16} strokeWidth={2.3} aria-hidden="true" /><span>Transfer</span></button>
            <button type="button" className="mn-btn" onClick={() => add("income")} data-test="add-income" aria-label="Add income"><Plus size={17} strokeWidth={2.6} aria-hidden="true" /> Income</button>
            <button type="button" className="mn-btn is-solid" onClick={() => add("expense")} data-test="add-expense" aria-label="Add expense"><Plus size={17} strokeWidth={2.6} aria-hidden="true" /> Expense</button>
          </div>}
        </div>
      </header>
      {!shell && <div className="mn-top"><div><GetAppLink /><ThemeSwitch /></div></div>}
      {!online && <p className="mn-offline" role="status" data-test="offline"><CloudOff size={17} strokeWidth={2.2} aria-hidden="true" /><span><b>No internet.</b> {loading ? "The book opens when it is back." : "This is what the app last had. You can add; it goes up by itself."}</span></p>}

      {refused ? (
        <div className="mn-stack mn-first">
          <Trouble title="The book could not be opened" text="The list of accounts did not come. Check the internet and try again." onRetry={() => window.location.reload()} test="book-trouble" />
        </div>
      ) : blank ? <div className="mn-stack mn-first">{setup}</div> : wide ? (
        <div className="mn-cols">
          <div className="mn-stack">
            {setup}{hint}{hero}{usual}
            <section className="mn-activity" ref={activity} aria-label="Activity">
              <div className="mn-bar-row"><h2 className="mn-h2">Activity{account && <small>{account.name}</small>}</h2>{download}</div>
              {list}
            </section>
          </div>
          <div className="mn-stack mn-rail" ref={rail}>{wallet}{insights}</div>
        </div>
      ) : (
        <div className="mn-stack">
          {setup}{hero}{hint}{wallet}{usual}
          <section className="mn-activity" ref={activity} aria-label={tab === "activity" ? "Activity" : "Insights"} data-searching={(tab === "activity" && searching) || undefined}>
            <div className="mn-bar-row">
              <div className="mn-tabs" role="tablist" aria-label="View">
                {([["activity", "Activity"], ["insights", "Insights"]] as const).map(([k, label]) => <button type="button" key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}
              </div>
              {tab === "activity" && <div className="mn-rounds">{!searching && !search && <SearchButton onClick={startSearch} />}{download}</div>}
            </div>
            {tab === "activity" ? list : <div className="mn-stack mn-rail" style={{ marginTop: 14 }}>{insights}</div>}
          </section>
        </div>
      )}

      {canEdit && (
        <div className="mn-dock" data-test="add-bar">
          <div>
            <button type="button" className="mn-btn" onClick={() => add("income")} data-test="add-income-bar"><Plus size={18} strokeWidth={2.6} aria-hidden="true" /> Income</button>
            <button type="button" className="mn-btn is-solid" onClick={() => add("expense")} data-test="add-expense-bar"><Plus size={18} strokeWidth={2.6} aria-hidden="true" /> Expense</button>
            <button type="button" className="mn-btn" onClick={() => add("transfer")} data-test="add-transfer-bar"><ArrowLeftRight size={17} strokeWidth={2.3} aria-hidden="true" /> Transfer</button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {line && (
          <EntrySheet key="detail" line={line} accountId={account?.id} accounts={live} skins={skins} nameOfAccount={accountName} nameOfUser={userName} canEdit={canEdit} onEdit={() => edit(line)} onDelete={() => remove(line)} onMove={(to) => move(line, to)} onClose={() => setDetail(null)} />
        )}
        {canEdit && sheet && (
          <AddMoneySheet key={`add-${sheet.id}`} mode={sheet.mode} entry={sheet.entry} transfer={sheet.transfer} start={sheet.start} accounts={live} skins={skins} balances={balances} loading={loading} today={today} categories={categories} categoryOf={categoryOf} defaultAccountId={defaultAccountId}
            onManageAccounts={() => { setSheet(null); manage(); }} onClose={() => setSheet(null)} onSave={save} />
        )}
        {canCheck && check && !sheet && !line && !managing && (
          <CheckSheet key={`check-${check.id}`} draft={check} onChange={(part) => setCheck((c) => (c?.id === check.id ? { ...c, ...part } : c))} accounts={checkable} skins={skins} ledger={ledger} awaiting={awaiting} owed={owed} today={today} nameOfAccount={accountName}
            onSave={(a, c) => { compared.current = a.id; return saveCheck(a, { ...c, at: Date.now(), byUid: uid, ...(myName ? { byName: myName } : {}) }); }}
            onAdd={(mode, start) => { leaveCheck(); add(mode, start); }} onOpen={(l) => { leaveCheck(); open(l); }} onStartFrom={startFrom} onClose={closeCheck} />
        )}
        {canEdit && managing && (
          <AccountsSheet key={`accounts-${managing.id}`} accounts={sortAccounts(accounts)} balances={balances} startEditId={managing.editId} today={today} onClose={() => setManaging(null)}
            onTypeAll={typeAll}
            onSave={async (input, existing) => {
              const id = existing?.id ?? newAccountId();
              await saveAll([{ id, existing, input }]);
              return id;
            }}
            onArchive={async (a, archived) => {
              try { await setAccountArchived(a, archived, accounts, await recordsSince(a.openingDate)); }
              catch { say("Could not change the account", "Check the connection and try again.", true); }
            }} />
        )}
        {canEdit && typing > 0 && (
          <StartSheet key={`start-${typing}`} accounts={sortAccounts(accounts)} balances={balances} today={today} newId={newAccountId} onClose={() => setTyping(0)}
            onSave={async (edits) => {
              const kept = await saveAll(edits);
              setTyping(0);
              const sum = Math.round(edits.reduce((n, e) => n + e.input.openingBalance, 0) * 100) / 100;
              say("Counting from now", `${formatMoney(sum)} in ${edits.length === 1 ? edits[0].input.name.trim() : `${edits.length} accounts`}${kept ? `\n${KEPT}` : ""}`);
            }} />
        )}
        {getApp > 0 && <GetAppSheet key={`app-${getApp}`} onClose={() => setGetApp(0)} />}
      </AnimatePresence>
      <MoneyAlert question={question} />
    </div>
  );
}

const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

/** Has the page moved at all (the bar turns to glass), and has the big balance gone under the bar (the bar then says it)? */
function useScrolled(page: React.RefObject<HTMLElement>, total: React.RefObject<HTMLElement>) {
  const [state, setState] = useState({ scrolled: false, past: false });
  useEffect(() => {
    const pane = page.current?.closest("main");
    if (!pane) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const box = total.current?.getBoundingClientRect();
      const scrolled = pane.scrollTop > 4, past = scrolled && !!box && box.bottom < pane.getBoundingClientRect().top + 64;
      setState((s) => (s.scrolled === scrolled && s.past === past ? s : { scrolled, past }));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(check); };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => { pane.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [page, total]);
  return state;
}

/** A side column taller than the window scrolls until its end shows, then stays: a long activity never leaves an empty space beside it. */
function useStayInView(column: React.RefObject<HTMLElement>, on: boolean) {
  useLayoutEffect(() => {
    const el = column.current, pane = el?.closest("main");
    if (!on || !el || !pane || typeof ResizeObserver === "undefined") return;
    // Both numbers are from main's padding (24px), where a sticky box is measured from.
    const place = () => { el.style.top = `${Math.min(60, pane.clientHeight - el.offsetHeight - 48)}px`; };
    const watch = new ResizeObserver(place);
    watch.observe(el);
    watch.observe(pane);
    return () => watch.disconnect();
  }, [column, on]);
}
