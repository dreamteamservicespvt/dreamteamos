import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { addDays, format } from "date-fns";
import { AnimatePresence } from "framer-motion";
import { ArrowLeftRight, BadgeCheck, CalendarClock, CalendarDays, ChevronRight, CircleAlert, CloudOff, Gauge, HandCoins, Handshake, Plus, Sparkles, User, Wallet, WalletCards, X } from "lucide-react";
import "@/components/money/money.css";
import AccountsSheet from "@/components/money/AccountsSheet";
import AccountTiles, { type AccountFilter } from "@/components/money/AccountTiles";
import AddAgain from "@/components/money/AddAgain";
import ActivityList, { ActivityTools, DownloadButton, ReportButton, SearchButton, type KindFilter } from "@/components/money/ActivityList";
import AddMoneySheet, { type SheetMode, type SheetSave, type SheetStart } from "@/components/money/AddMoneySheet";
import BalanceHero from "@/components/money/BalanceHero";
import CheckSheet, { type CheckDraft } from "@/components/money/CheckSheet";
import EntrySheet from "@/components/money/EntrySheet";
import { GetAppButton, GetAppLink, GetAppSheet } from "@/components/money/GetApp";
import MessageSheet from "@/components/money/MessageSheet";
import MoneyAlert from "@/components/money/MoneyAlert";
import NameSheet from "@/components/money/NameSheet";
import MoneyInsights, { InsightsWait } from "@/components/money/MoneyInsights";
import PeriodControl from "@/components/money/PeriodControl";
import Reminders, { useReminders } from "@/components/money/Reminders";
import StartSheet, { type StartFrame } from "@/components/money/StartSheet";
import ThemeSwitch from "@/components/money/ThemeSwitch";
import { Cover, coverText, useCover, useCovered } from "@/components/money/cover";
import TodayCard from "@/components/money/TodayCard";
import CalendarSheet, { type CalendarAt } from "@/components/money/CalendarSheet";
import { useNewFromOthers } from "@/components/money/useNewFromOthers";
import UsualBills, { useUsualBills } from "@/components/money/UsualBills";
import { accountSkins } from "@/components/money/accountStyle";
import { shortCategory } from "@/components/money/categoryStyle";
import { lineTitle } from "@/components/money/lineWords";
import NidhiBar from "@/components/money/nidhi/NidhiBar";
import Noticed, { useNoticed } from "@/components/money/nidhi/Noticed";
import { isCall } from "@/money/device";
import { canListen, soundAllowed } from "@/services/nidhi/sound";
import { heyOffered, heyShown, taughtBefore, useHerName, useHey, useHeyOffer } from "@/components/money/nidhi/herName";
import { FACE } from "@/components/money/nidhi/clips";
import { outsideAway, outsideWorks, useOutside } from "@/components/money/nidhi/outside";
import { LINES } from "@/components/money/nidhi/lines";
import { useAfterRoom } from "@/components/money/nidhi/useAfterRoom";
import { useNidhi } from "@/components/money/nidhi/useNidhi";
import { useNidhiBook } from "@/components/money/nidhi/useNidhiBook";
import { CategoryTile, Trouble } from "@/components/money/parts";
import BudgetSheet from "@/components/money/tools/BudgetSheet";
import CollectSheet from "@/components/money/tools/CollectSheet";
import ComingSheet from "@/components/money/tools/ComingSheet";
import LentSheet, { type LentView } from "@/components/money/tools/LentSheet";
import MoneyTools, { type MoneyTool } from "@/components/money/tools/MoneyTools";
import ReportSheet from "@/components/money/tools/ReportSheet";
import { keepsTheRow } from "@/utils/moneyStreak";
import { feel, readyFeel, type Feel } from "@/components/money/feel";
import { periodTitle, shortDay, TWO_COLUMNS, useBackCloses, useMedia, useOnline, useQuestion, useScrolled, useStayInView, useWide } from "@/components/money/screen";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useMoneyRecords, usePeopleNames } from "@/hooks/useMoneyRecords";
import { useMoneySettings } from "@/hooks/useMoneySettings";
import { useToday } from "@/hooks/useToday";
import { addMoneyEntry, deleteMoneyEntry, keyOf, newMoneyId, sendOrKeep, updateMoneyEntry } from "@/services/moneyBook";
import {
  addTransfer, deleteTransfer, moveAutoLine, newAccountId, newTransferId, saveAccounts, saveCheck, setAccountArchived, setInside, updateTransfer,
} from "@/services/moneyAccounts";
import { forgetMoneyNews, holdMoneyNews, sendMoneyNews, startMoneyNews, tellMoney } from "@/services/moneyNews";
import { saveBudget } from "@/services/moneySettings";
import { formatMoney } from "@/utils/formatters";
import { isMoneyRole } from "@/utils/moneyApp";
import { nameBook, namesLike, namesOf, type NameBook } from "@/utils/moneyNames";
import { currentCycleMonth, currentMonth, defaultPeriodFilter, periodBounds, periodLabel, shiftMonth, withinPeriod, type PeriodFilter } from "@/utils/periodFilter";
import { categoriesByUse, categoryOfParty, whyNotSaved, type MoneyEntry, type MoneyKind } from "@/utils/moneyBook";
import type { Habit } from "@/utils/moneyHabits";
import type { MoneyEvent } from "@/utils/moneyNews";
import { isDue, type KeptReminder } from "@/utils/moneyReminders";
import { looksLikeBankMessage, readBankMessage } from "@/utils/bankMessage";
import { draftOfHabit, draftOfWords } from "@/utils/nidhiAtHand";
import { loanOfDraft, saveOf, type Draft } from "@/utils/nidhiDrafts";
import type { LinesCard } from "@/utils/nidhiLookup";
import type { SavedLine } from "@/utils/nidhiWords";
import type { Feeling } from "@/utils/nidhiFeelings";
import { endName, LOAN_NAME, lentTotals, loanOf, loanTransfer, OUTSIDE, standingsOf, type LoanInput } from "@/utils/moneyLent";
import { noticesOf, type Notice } from "@/utils/moneyNotice";
import {
  accountFigures, balanceSeries, booksStart, bookStart, buildLedger, effectOn, isCounted, knownBalances, ledgerCsv, ledgerTotals, partOf, saleLines, salesAccountOf, sortAccounts,
  totalBalance, touchesAccount, transferLine,
  type AccountEdit, type LedgerLine, type MoneyAccount, type Transfer,
} from "@/utils/moneyAccounts";
import { checksDue, checkState } from "@/utils/moneyCheck";
import { budgetRows, budgetWords, crossed, levelEvent, levelsOf, type Level } from "@/utils/moneyLimits";
import { billsAhead, billsDue, billsSum, everAside, type Bill } from "@/utils/moneyRepeat";
import { reportOf } from "@/utils/moneyReport";
import { downloadText } from "@/utils/salaryPayout";
import { pendingSales } from "@/utils/salePayments";
import { isAwaitingApproval } from "@/utils/salesRevenue";

/**
 * Income & Expenses: the company's money, account by account (accounts 2026-12-21; this design 2026-12-22).
 *
 * The balance and how it moved, the accounts as tiles, then the day-by-day activity — hand-made entries,
 * transfers, and the sales, salaries and incentives that come in and go out by themselves — and the insights. Choosing an account or a
 * period narrows all of it at once. Wide enough, the accounts and the insights stand beside the activity; on a phone they
 * are above it and behind a tab. Everything is added through ONE sheet. The four admins write; anyone else would only read.
 *
 * Nidhi (2026-12-23, `components/money/nidhi`) is the other way to add and to ask: say it, show it or type it to her. She writes the same entries
 * by the same rules; what she understood is corrected in the same sheet.
 *
 * It is drawn in two places: inside DTS-OS, and alone in the DTS Money app (`src/money/`), which gives it a `shell`: its own title, and
 * the bell and the settings beside it.
 *
 * A notification, a shortcut of the phone or a shared screenshot leads here by a link: `?entry=<line>` opens that line, `?add=expense`
 * the form, `?add=message` a bank's message sent from another app (`MessageSheet`), (with `&shared=1` the picture another app sent goes to Nidhi, or into the form when she is not there), `?ask=talk|picture` Nidhi's room,
 * `?do=check` the monthly check, `?do=bills` the usual bills, `?do=paid` adds the usual bill whose "Paid, add it" was tapped on a notice, `?do=budget` the budgets, `?do=details` "My details" (only in the app).
 */
export interface MoneyShell {
  title: string;
  tools: React.ReactNode;
  /** The app is locked: what a link asks for waits until it is open. */
  locked?: boolean;
  /** The payment screenshot another app sent here. */
  takePicture?: () => Promise<File | null>;
  /** The bank's message another app sent here. */
  takeText?: () => Promise<string>;
  /** The first time on this phone (`src/money/tour.ts`): Nidhi says what comes next, the balances or the first entry, and shows where she waits. */
  coach?: { say: (line: "start" | "done") => void; end: () => void; /** Her own screen for the balances the count begins with. */ ask?: StartFrame };
  /** She had shown this person around before the app was opened today: only then is there room for something new. */
  met?: boolean;
  /** The usual bill somebody has just said is paid, on the notice itself (`Bill.key`). */
  takeBills?: () => Promise<string[]>;
  /** "My details" (`src/money/details`): opens it, whether it lies over the page now, and whether it is still being fetched. */
  onDetails?: () => void;
  busy?: boolean;
  detailsComing?: boolean;
}

const LAST_KEY = "dts.money.lastAccount.";
const lastAccount = (mode: string): string => { try { return localStorage.getItem(LAST_KEY + mode) ?? ""; } catch { return ""; } };
const rememberAccount = (mode: string, id: string) => { try { if (id) localStorage.setItem(LAST_KEY + mode, id); } catch { /* private mode */ } };

/** "Not now" on the monthly check: until this day, on this device. */
const LATER_KEY = "dts.money.checkLater";
const laterThan = (): string => { try { return localStorage.getItem(LATER_KEY) ?? ""; } catch { return ""; } };

/** `id`: every opening is a new sheet. Opened again while the last one is still leaving, it must not come back with its amount. */
type Sheet = {
  id: number; mode: SheetMode; entry?: MoneyEntry; transfer?: Transfer; start?: SheetStart;
  /** One of Nidhi's drafts, by its own number (`Draft.id`). */
  draft?: number;
  /** Opened from a trouble she told of (its number in the talk), which is over once this is saved. */
  note?: number;
};

/** What she says from her place at the bottom to somebody who has kept the book for a while. */
const SHOWN = "When you spend something, just tap this mic and say it.";

/** How far "Coming up" looks. */
const AHEAD_DAYS = 30;

/** How long ago a cash sale may have been entered and still wait for its approval when a balance is typed. */
const WAITS_DAYS = 60;

/** "Not now" on the monthly check is this many days of quiet. */
const LATER_DAYS = 3;

/** Nothing is lost without internet: the phone keeps it and sends it up itself. */
const KEPT = "Saved on this phone. It goes up by itself when the internet is back.";
const NOT_WAITING = "This one is not waiting any more: it is saved already, or taken away. Close the form and look at the list.";

/** A link to an entry that is not here yet: somebody has added it this moment, and it is still on its way to this screen. */
const ON_ITS_WAY_MS = 8000;

/** What each kind of entry sounds like. */
const FEELS: Record<SheetMode, Feel> = { expense: "paid", income: "came", transfer: "moved" };
/** Her small face after a saving, by turns. Only those the face alone tells: her hands are not in that circle. */
const ANSWERS: Record<SheetMode, Feeling[]> = { expense: ["yes", "tell-soft"], income: ["smile-big", "wow", "giggle"], transfer: ["yes"] };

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
  const online = useOnline();

  const trouble = useCallback(() => say("Could not load part of the book", "It is tried again by itself. Look at the internet meanwhile.", true), [say]);
  const { accounts, records, loading, refused, sure, bookSince } = useMoneyRecords(uid, today, trouble);
  const canEdit = isAdmin && !refused;
  const { entries, leads } = records;
  useEffect(startMoneyNews, []);

  const [period, setPeriod] = useState<PeriodFilter>(() => defaultPeriodFilter("cycle"));
  /** The app stays open for days: "today" and "this month" go on with the day, or a new entry would be saved into a list that ended yesterday. */
  const running = useRef({ today, cycle: currentCycleMonth(), month: currentMonth() });
  useEffect(() => {
    const was = running.current, now = { today, cycle: currentCycleMonth(), month: currentMonth() };
    running.current = now;
    if (was.today === today) return;
    setPeriod((p) => (p.mode === "day" && p.day === was.today ? { ...p, day: today }
      : p.mode === "month" && p.month === (p.monthBasis === "cycle" ? was.cycle : was.month) ? { ...p, month: p.monthBasis === "cycle" ? now.cycle : now.month } : p));
  }, [today]);
  const [tab, setTab] = useState<"activity" | "insights">("activity");
  const [selected, setSelected] = useState<AccountFilter>("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  /** What Nidhi found, or everything with one name, on the list: exactly these, of whatever time, until any other filter is touched. */
  const [only, setOnly] = useState<{ title: string; keys: Set<string>; name?: boolean; day?: boolean } | null>(null);
  /** Everything with one name lies open (`NameSheet`); `from` = the entry it was opened from. An entry tapped in it lies over it. */
  const [person, setPerson] = useState<{ key: string; from?: string } | null>(null);
  /** The calendar lies open. What is opened from it (an entry, the form) lies over it, and it is the same day again afterwards. */
  const [calendar, setCalendar] = useState<CalendarAt | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  /** A bank's message that is being read (`MessageSheet`); "" = it has to be pasted yet. */
  const [message, setMessage] = useState<{ id: number; text: string } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [managing, setManaging] = useState<{ id: number; editId?: string } | null>(null);
  /** The sheet that takes every balance at once; 0 = shut. */
  const [typing, setTyping] = useState(0);
  const [check, setCheck] = useState<CheckDraft | null>(null);
  const [hiddenUntil, setHiddenUntil] = useState(laterThan);
  const [getApp, setGetApp] = useState(0);
  /** One of the tools under the accounts, or the report, lies open. */
  const [tool, setTool] = useState<{ id: number; name: "coming" | "budget" | "collect" | "report" | "lent"; lent?: LentView } | null>(null);
  const openings = useRef(0);
  /** The eye by the total: every amount of the page (not of a sheet) is dots. */
  const covered = useCovered(), cover = (text: string) => (covered ? coverText(text) : text);
  const [fresh, setFresh] = useState<string | null>(null);
  /** Her small face in the bar answers what was just saved. */
  const [answer, setAnswer] = useState<{ id: number; feels: Feeling[] } | null>(null);
  /** What was just saved lights up in the list; behind Nidhi's room that waits until the list can be seen. */
  const behind = useRef(false), unseen = useRef<string | null>(null);
  const lightUp = useCallback((key: string) => { if (behind.current) unseen.current = key; else setFresh(key); }, []);

  const live = useMemo(() => sortAccounts(accounts.filter((a) => !a.archived)), [accounts]);
  const skins = useMemo(() => accountSkins(accounts), [accounts]);
  const accountName = useCallback((id: string | null | undefined) => (id ? accounts.find((a) => a.id === id)?.name ?? (endName(id) || "Old account") : "No account"), [accounts]);

  // Only what each account's book holds: the owner starts the books from the balance he types first (isCounted).
  const everyLine = useMemo(() => buildLedger({ ...records, accounts }), [records, accounts]);
  const ledger = useMemo(() => everyLine.filter((l) => isCounted(l, accounts)), [everyLine, accounts]);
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
  // The letter is in the field at once; the list follows when the finger rests.
  const sought = useDeferredValue(search);
  const shown = useMemo(() => {
    if (only) return ledger.filter((l) => only.keys.has(l.key));
    const q = sought.trim().toLowerCase();
    // An amount typed as the screen writes it finds it too: "₹25,000", "616.50".
    const typed = /^₹?\s*\d[\d,]*(\.\d*)?$/.test(q) ? q.replace(/[₹,\s]/g, "") : "";
    const hasAmount = (n: number) => !!typed && (typed.includes(".") ? n.toFixed(2) : String(n)).includes(typed);
    // Somebody who looks for a name does not know the month: the whole book is searched.
    return (q ? scopedAll : scopedPeriod).filter((l) => {
      if (kind !== "all" && l.kind !== kind) return false;
      if (category && l.category !== category) return false;
      if (!q || hasAmount(l.amount)) return true;
      return `${l.description} ${l.category} ${l.party ?? ""} ${l.amount} ${accountName(l.accountId)} ${l.toAccountId ? accountName(l.toAccountId) : ""}`.toLowerCase().includes(q);
    });
  }, [scopedAll, scopedPeriod, kind, category, sought, accountName, only, ledger]);

  const points = useMemo(() => balanceSeries(scope, ledger, bounds, today), [scope, ledger, bounds, today]);
  // Before the first account there is no balance to know: what came in less what went out stands in for it.
  const noAccounts = live.length === 0;
  /** The very first visit: one card that says what to do. No figures, filters or charts about nothing. */
  const blank = !loading && noAccounts && ledger.length === 0;
  const change = noAccounts ? null : Math.round(scope.reduce((sum, a) => { const f = figures.get(a.id); return sum + (f ? f.inflow - f.outflow : 0); }, 0) * 100) / 100;
  const heroValue = noAccounts ? totals.net : account ? figures.get(account.id)?.balance ?? 0 : total;
  const chartNote = useMemo(() => {
    if (points.length > 0 || !bounds || scope.length === 0) return null;
    const days = scope.map(bookStart).sort();
    if (!days[0]) return null;
    return bounds.to < days[0]
      ? `The books start on ${shortDay(days[0])}. There is nothing before that day.`
      : `The balance line starts on ${shortDay(days[days.length - 1])}, when every account was open.`;
  }, [points, bounds, scope]);
  // Accounts exist but none holds a balance yet: ask for the starting amounts (cash, bank …) — the count begins from that day.
  const needsBalances = !loading && !noAccounts && canEdit && live.every((a) => a.openingBalance === 0 && !a.typed);
  const basis = period.monthBasis ?? "calendar";
  const chartEnd = period.mode === "month" ? period.month : basis === "cycle" ? currentCycleMonth() : currentMonth();
  const span = period.mode === "career" ? "since the books opened" : period.mode === "day" ? (period.day === today ? "today" : "that day")
    : period.mode === "month" ? (withinPeriod(today, period) ? "this month" : "that month") : "in this period";

  const sales = salesAccountOf(accounts);
  const defaultAccountId = useCallback((mode: SheetMode): string => {
    // The card that is open says which account somebody is busy with.
    if (account && mode !== "transfer") return account.id;
    const last = lastAccount(mode);
    const used = live.some((a) => a.id === last) ? last : undefined;
    return (mode === "income" ? sales?.id ?? used : used ?? sales?.id) ?? live[0]?.id ?? "";
  }, [live, sales, account]);
  const categories = useCallback((k: MoneyKind) => categoriesByUse(entries, k), [entries]);
  const categoryOf = useCallback((k: MoneyKind, party: string | null | undefined) => categoryOfParty(entries, k, party), [entries]);
  // An archived account may be older than the books in use, which the list is cut to: what it holds is counted from all of its lines.
  const balances = useMemo(() => knownBalances(accounts, everyLine, today), [accounts, everyLine, today]);

  const exportCsv = () => downloadText(`dts-money-${(only ? only.title : search.trim() ? `search ${search}` : periodLabel(period)).replace(/[^\w]+/g, "-").toLowerCase()}.csv`, ledgerCsv(shown, accountName));

  const add = (mode: SheetMode, start?: SheetStart) => setSheet({ id: ++openings.current, mode, start });
  const openTool = (name: NonNullable<typeof tool>["name"]) => setTool({ id: ++openings.current, name });
  const openLent = useCallback((lent: LentView) => { setDetail(null); setPerson(null); setCalendar(null); setTool({ id: ++openings.current, name: "lent", lent }); }, []);
  const typeAll = () => { setManaging(null); setTyping(++openings.current); };
  const manage = (editId?: string) => (accounts.length === 0 ? typeAll() : setManaging({ id: ++openings.current, editId }));
  const open = useCallback((l: LedgerLine) => setDetail(l.key), []);
  const edit = useCallback((l: LedgerLine) => {
    setDetail(null);
    const loan = l.transfer && loanOf(l);
    if (loan) openLent({ at: "form", way: loan.way, was: l.transfer });
    else if (l.transfer) setSheet({ id: ++openings.current, mode: "transfer", transfer: l.transfer });
    else if (l.entry) setSheet({ id: ++openings.current, mode: l.entry.kind, entry: l.entry });
  }, [openLent]);

  /** The same once more, for today: looked at before it is saved. */
  const repeat = (l: LedgerLine) => {
    setDetail(null);
    /** An account that was put away is not offered again: nobody would see what goes into it. */
    const alive = (id?: string | null) => (live.some((a) => a.id === id) ? id ?? undefined : undefined);
    const loan = l.transfer && loanOf(l);
    if (loan) openLent({ at: "form", way: loan.way, name: loan.name, amount: l.amount, accountId: alive(loan.accountId), note: l.transfer!.note });
    else if (l.transfer) add("transfer", { amount: l.amount, accountId: alive(l.transfer.fromId), toId: alive(l.transfer.toId), description: l.transfer.note });
    else if (l.entry) add(l.entry.kind, { amount: l.amount, accountId: alive(l.accountId), category: l.entry.category, description: l.entry.description, party: l.entry.party });
  };

  const startCheck = (accountId = "") => setCheck({ id: ++openings.current, step: accountId ? "ask" : "pick", accountId, day: today, typed: "" });
  /** From the check to an entry: the check waits, and comes back with the difference worked out again. */
  const leaveCheck = () => setCheck((c) => c && { ...c, id: ++openings.current });
  // What only the check asks for.
  const checking = !!check;
  const awaiting = useMemo(() => (checking ? saleLines(leads, accounts, isAwaitingApproval) : []), [checking, leads, accounts]);
  const owed = useMemo(() => (checking ? pendingSales(leads).map((s) => ({ client: (s.lead.realName || s.lead.displayName || "").trim() || "A client", amount: s.pending })) : []), [checking, leads]);
  const checkable = useMemo(() => live.filter((a) => a.openingDate), [live]);
  const due = useMemo(() => checksDue(checkable, today), [checkable, today]);
  const canCheck = canEdit && !loading && checkable.length > 0;

  // The usual bills nobody has added yet. Before the count begins there is no balance they would be missing from.
  const { bills, hidden: billsHidden, put: putBill } = useUsualBills(entries, accounts, today, booksStart(accounts), canCheck && !needsBalances);
  const billsRef = useRef<HTMLElement>(null);
  const addBill = (b: Bill) => add("expense", {
    amount: b.last.amount, guess: true, category: b.last.category, description: b.title === b.last.category ? "" : b.title, party: b.last.party,
    accountId: live.some((a) => a.id === b.last.accountId) ? b.last.accountId : undefined,
    note: `Filled in from ${shortDay(b.last.date)}. Change what is different this time.`,
  });
  /** To the bills that wait on the page. */
  const showBills = () => {
    if (bills.length === 1) return addBill(bills[0]);
    if (bills.length === 0) return say("No usual bill is waiting", "Each one is added, or put aside for this month.");
    const list = billsRef.current;
    scrollTo(list);
    list?.setAttribute("data-look", "");
    setTimeout(() => list?.removeAttribute("data-look"), 2200);
  };
  const skipBill = (b: Bill) => {
    putBill(b, true);
    say(`${b.title}: not this month`, "It is asked again next month.", false, () => putBill(b, false));
  };

  const { reminders, drop: dropReminder, put: putReminder } = useReminders(uid, canEdit);
  const dueReminders = useMemo(() => reminders.filter((r) => isDue(r, today)), [reminders, today]);

  // ── The tools ── what is coming, and the limits all four share
  const until = format(addDays(new Date(`${today}T00:00:00`), AHEAD_DAYS), "yyyy-MM-dd");
  const comingBills = useMemo(() => billsAhead(entries, today, until, booksStart(accounts), billsHidden, everAside(accounts)), [entries, today, until, accounts, billsHidden]);
  const comingReminders = useMemo(() => reminders.filter((r) => r.date <= until), [reminders, until]);
  const settings = useMoneySettings(isAdmin);
  /** A budget is for one pay month: the one that runs now, whatever the page shows. */
  const cycle = useMemo(() => ({ ...defaultPeriodFilter("cycle"), month: today && currentCycleMonth() }), [today]);
  const budgets = useMemo(() => budgetRows(ledger, settings?.budgets ?? {}, periodBounds(cycle)!), [ledger, settings, cycle]);
  const spentBefore = (c: string): number => {
    const days = shiftMonth(cycle, -1);
    return ledger.reduce((sum, l) => sum + (l.kind === "expense" && l.category === c && withinPeriod(l.date, days) ? Math.round(l.amount * 100) : 0), 0) / 100;
  };
  // An account ran low, a budget is nearly gone: seen here, by whichever phone hears of it first, and told once (the news has the same id on
  // all of them). Only from one state the server has confirmed to the next: a book that is still coming in crosses everything.
  const levels = useRef<Level[] | null>(null);
  useEffect(() => {
    if (!sure || !canEdit || !settings) return;
    const now = levelsOf(live, figures, budgets, periodBounds(cycle)!.from);
    if (levels.current) crossed(levels.current, now).forEach((l) => tellMoney(levelEvent(l, today, periodLabel(cycle))));
    levels.current = now;
  }, [sure, canEdit, settings, live, figures, budgets, cycle, today]);
  const cannot = () => say("Could not change it", "Check the connection and try again.", true);
  const reminderDone = (r: KeptReminder) => {
    dropReminder(r).catch(cannot);
    say("Done", r.what, false, () => { putReminder(r, r.date).catch(cannot); });
  };
  const reminderTomorrow = (r: KeptReminder) => {
    putReminder(r, format(addDays(new Date(`${today}T00:00:00`), 1), "yyyy-MM-dd")).catch(cannot);
    say("Tomorrow, then", r.what, false, () => { putReminder(r, r.date).catch(cannot); });
  };

  /**
   * Save it, and tell the others (`event`; null = nothing worth telling). The write is in the book on this device at once; without internet
   * it is kept and goes up later, and so does the news of it. Refused later on, it is said here and nobody else hears of it. True = kept.
   */
  const write = useCallback(async (job: Promise<unknown>, event: Omit<MoneyEvent, "id" | "at"> | null): Promise<boolean> => {
    const news = event ? holdMoneyNews(event) : "";
    try {
      const how = await sendOrKeep(job, () => {
        forgetMoneyNews(news);
        feel("wrong");
        say("It was not saved after all", `${event ? `${formatMoney(event.amount)}${event.category ? ` · ${shortCategory(event.category)}` : ""}. ` : ""}The server refused it. Do it once more.`, true);
      });
      sendMoneyNews(news);
      return how === "kept";
    } catch (e) {
      forgetMoneyNews(news);
      throw e;
    }
  }, [say]);

  /** Accounts, new or changed, all at once. A balance typed for now is told to the others. */
  const saveAll = async (edits: AccountEdit[]): Promise<boolean> => {
    // What moved since the day it is counted from has to be known first: a balance typed for now held it already, and none of it may
    // change its place with the accounts.
    const typed = edits.filter((e) => e.input.asOfNow).map((e) => ({ name: e.input.name.trim(), amount: e.input.openingBalance }));
    const days = edits.flatMap((e) => [e.input.openingDate, e.existing && bookStart(e.existing)]).filter((d): d is string => !!d).sort();
    // Cash that waits for approval is not in the box that was counted, however long ago it was entered: it has to be known, or it is lost.
    if (typed.length > 0) days.unshift(format(addDays(new Date(`${today}T00:00:00`), -WAITS_DAYS), "yyyy-MM-dd"));
    const book = await bookSince(days.sort()[0] ?? today, typed.length > 0);
    if (accounts.length === 0 && book.accounts.length > 0) throw new Error("Somebody else has added the accounts just now. Look at what they hold first.");
    return write(saveAccounts(edits, uid, today, book.accounts, book.records),
      typed.length > 0 ? { act: "balance", amount: Math.round(typed.reduce((sum, a) => sum + a.amount, 0) * 100) / 100, accounts: typed } : null);
  };
  const startFrom = async (a: MoneyAccount, opening: number) => {
    try { await saveAll([{ id: a.id, existing: a, input: { name: a.name, kind: a.kind, openingBalance: opening, openingDate: a.openingDate, salesLand: a.salesLand, inside: a.inside?.filter((k) => a.outside?.includes(k)) ?? [] } }]); }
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

  /** False when it was not deleted after all. */
  const remove = useCallback(async (l: LedgerLine): Promise<boolean> => {
    const moves = accounts.some((a) => !a.archived && effectOn(l, a) !== 0), loan = loanOf(l);
    const yes = await ask({
      title: loan ? "Delete this entry?" : `Delete this ${l.kind}?`,
      text: `“${lineTitle(l, accountName)}”, ${formatMoney(l.amount)} on ${shortDay(l.date)}. ${moves ? "The balances change with it, and it" : loan ? `What stands open with ${loan.name} changes with it. It` : "No balance changes: the typed one held it already. It"} cannot be undone.`,
      action: "Delete",
    });
    if (!yes) return false;
    readyFeel("undone", "wrong");
    try {
      const kept = await write(l.transfer ? deleteTransfer(l.transfer) : deleteMoneyEntry(l.entry!), { act: "deleted", ...eventOf(l) });
      setDetail(null);
      feel("undone");
      if (!checking) say("Deleted", kept ? KEPT : undefined); // the check that comes back says what is different now
      return true;
    } catch {
      feel("wrong");
      say("Could not delete", "Check the connection and try again.", true);
      return false;
    }
  }, [ask, accounts, accountName, say, checking, write, eventOf]);

  /** An automatic line, into the account its money really went through. */
  const move = async (l: LedgerLine, to: MoneyAccount): Promise<boolean> => {
    const there = { ...l, accountId: to.id };
    if (effectOn(there, to) === 0) {
      const yes = await ask({
        title: `Put it in ${to.name}?`,
        text: `The balance of ${to.name} was typed on ${shortDay(to.openingDate)} and held this money already, so it stays as it is.${partOf(there, to) === 0 ? " The line leaves the list." : ""}`,
        action: "Put it there", calm: true,
      });
      if (!yes) return false;
    }
    try { await write(moveAutoLine(l, to.id, accounts, uid), null); }
    catch { say("Could not change the account", "Check the connection and try again.", true); return false; }
    const back = l.accountId!;
    say(`Now in ${to.name}`, `${formatMoney(l.amount)} · ${lineTitle(l, accountName)}`, false, () => {
      write(moveAutoLine({ ...l, accountId: to.id, homeAccountId: l.homeAccountId ?? back }, back, accounts, uid), null)
        .then(() => say(`Back in ${accountName(back)}`), () => say("Could not undo it", "Check the connection and try again.", true));
    });
    return true;
  };

  /** Whether the balance typed that day held a line already (`MoneyAccount.inside`). */
  const holdInside = (key: string, inside: boolean, typed: MoneyAccount[]) => {
    write(setInside(key, inside, typed, uid), null).catch(() => say("Could not change it", "Check the connection and try again.", true));
  };

  // ── Nidhi ──
  const onRefused = useCallback(() => say("It was not saved after all", "The server refused it. Do it once more.", true), [say]);
  const closeRoom = useRef(() => {});
  const standings = useMemo(() => standingsOf(records.transfers), [records.transfers]);
  const { book, habits } = useNidhiBook({
    uid, name: myName, today, online, accounts: live, ledger, entries, categories, categoryOf, usualAccount: defaultAccountId, rememberAccount, nameOf: accountName, reminders, standings, eventOf,
    onSaved: lightUp, onRefused, openDetails: shell?.onDetails && (() => { closeRoom.current(); shell.onDetails?.(); }),
    openMessage: (text) => { closeRoom.current(); openMessage(text); },
  });
  /** Before the first account there is nothing she could write into. */
  const hers = canEdit && !noAccounts;
  const her = useHerName();
  const nidhi = useNidhi({
    on: hers && !loading, uid, book, locked: !!shell?.locked, over: !!sheet || !!message || !!line || !!person || !!calendar || !!tool || !!question, remember: !!shell,
    onTrouble: () => say(`${her} could not come`, "Check the internet and tap again.", true),
  });
  behind.current = !!nidhi.room;
  closeRoom.current = nidhi.close;
  const cardBook = useMemo(() => ({ today, nameOf: accountName, skins, typedOn: (id: string) => accounts.find((a) => a.id === id)?.openingDate, accounts: live, categories, ledger, online }),
    [today, accountName, skins, accounts, live, categories, ledger, online]);
  /** One of her drafts, in the form: what was said stays with it. */
  const editDraft = (id: number) => {
    const d = nidhi.state.drafts.find((x) => x.id === id);
    const loan = d && loanOfDraft(d);
    if (d && loan && !nidhi.state.saving) {
      return openLent({ at: "form", draft: id, way: loan.way, name: loan.name, amount: d.amount ?? undefined, date: d.date, accountId: (loan.way === "gave" ? d.accountId : d.toId) === OUTSIDE ? null : loan.accountId ?? undefined, note: d.description });
    }
    if (d && !nidhi.state.saving) setSheet({ id: ++openings.current, mode: d.kind, draft: id, start: { amount: d.amount ?? undefined, date: d.date, accountId: d.accountId || undefined, toId: d.toId, category: d.kind === "transfer" ? undefined : d.category, description: d.description, party: d.party, paymentMode: d.paymentMode, inside: d.held } });
  };
  // What lies open in the form is nobody else's to save, to change or to drop.
  const onForm = sheet?.draft ?? (tool?.lent?.at === "form" ? tool.lent.draft : undefined) ?? null, herself = nidhi.parts?.nidhi;
  useEffect(() => { herself?.onForm(onForm); }, [herself, onForm]);
  // Back on the page: what was saved in her room is said here too, with its Undo.
  useAfterRoom(!!nidhi.room, herself, (saved) => {
    if (unseen.current) setFresh(unseen.current);
    unseen.current = null;
    const lines = saved.flatMap((i) => i.lines), [one] = lines;
    if (!one) return;
    const sumOf = (k: SheetMode) => lines.reduce((sum, l) => sum + (l.kind === k ? Math.round(l.amount * 100) : 0), 0) / 100;
    const words = lines.length === 1 ? `${formatMoney(one.amount)} · ${one.to ? `${one.account} → ${one.to}` : one.account}`
      : ([["expense", "Out"], ["income", "In"], ["transfer", "Moved"]] as const).flatMap(([k, word]) => (sumOf(k) > 0 ? [`${word} ${formatMoney(sumOf(k))}`] : [])).join(" · ");
    say(lines.length > 1 ? `${lines.length} entries added` : `${one.what.length > 40 ? `${one.what.slice(0, 38).trimEnd()}…` : one.what} added`, saved.some((i) => i.kept) ? `${words}\n${KEPT}` : words, false, async () => {
      for (const i of saved) await herself!.undoNow(i.id);
      const left = herself!.get().items.some((i) => i.who === "saved" && !i.undone && saved.some((s) => s.id === i.id));
      if (left) say("Could not undo it", "Check the connection and try again.", true); else say("Taken back", words);
    });
  });
  /** Money that came has its own joy; else the first entry of a day that keeps the row going sounds like it. */
  const feelOf = (kind: SheetMode, date: string): Feel => (kind !== "income" && shell && keepsTheRow(ledger, date, today) ? "streak" : FEELS[kind]);
  /** What was just added goes out again with one tap. */
  const takeBack = (refs: Parameters<typeof book.undo>[0], what: string) => () => {
    readyFeel("undone", "wrong");
    book.undo(refs).then(() => { feel("undone"); say("Taken back", what); }, () => { feel("wrong"); say("Could not undo it", "Check the connection and try again.", true); });
  };
  /** Saved with one tap, so it can be taken back with one. */
  const saveNow = async (draft: Draft) => {
    const feels = feelOf(draft.kind, draft.date);
    readyFeel(feels, "wrong");
    const { refs, kept } = await book.save([draft]), what = draft.description || draft.category, figure = formatMoney(draft.amount ?? 0);
    const where = draft.kind === "transfer" ? `${accountName(draft.accountId)} → ${accountName(draft.toId)}` : draft.accountId && accountName(draft.accountId);
    feel(feels);
    say(`${what} added`, `${figure}${where ? ` · ${where}` : ""}${kept ? `\n${KEPT}` : ""}`, false, takeBack(refs, `${what}, ${figure}`));
  };
  /**
   * "Paid, add it" was tapped on the notice (or on several, one after the other): written down as last time, with the day of today and one Undo. The newest
   * entries are looked at first, or two admins who tap at once pay it twice. When only a person can say what is right, the form opens, filled in.
   */
  const lastPaid = useRef(0);
  const payBills = async (keys: string[]) => {
    // The second tap comes when the first has taken both already.
    if (!keys.length) { if (Date.now() - lastPaid.current > 15_000) showBills(); return; }
    lastPaid.current = Date.now();
    let known = entries, certain = true;
    try { known = (await bookSince(today, online)).records.entries; } catch { certain = false; }
    const due = billsDue(known, today, booksStart(accounts), everAside(accounts)).filter((b) => keys.includes(b.key) && !billsHidden.includes(b.key));
    if (!due.length) return say("Nothing to add", keys.length > 1 ? "These bills are in the book already, or put aside for this month." : "This bill is in the book already, or put aside for this month.");
    const sureOnes: Draft[] = [], asks: Bill[] = [];
    for (const b of due) {
      const id = live.some((a) => a.id === b.last.accountId) ? b.last.accountId! : defaultAccountId("expense"), from = live.find((a) => a.id === id);
      if (!certain || !from || from.openingDate >= today) asks.push(b);
      else sureOnes.push({ kind: "expense", amount: b.last.amount, date: today, category: b.last.category, description: b.title, ...(b.last.party ? { party: b.last.party } : {}), accountId: id, guessed: {} });
    }
    try {
      if (sureOnes.length === 1) await saveNow(sureOnes[0]);
      else if (sureOnes.length) {
        readyFeel(feelOf("expense", today), "wrong");
        const { refs, kept } = await book.save(sureOnes), what = sureOnes.map((d) => d.description).join(", "), sum = formatMoney(sureOnes.reduce((n, d) => n + Math.round((d.amount ?? 0) * 100), 0) / 100);
        feel(feelOf("expense", today));
        say(`${sureOnes.length} bills added`, `${sum} · ${what}${kept ? `\n${KEPT}` : ""}`, false, takeBack(refs, `${what}, ${sum}`));
      }
    } catch (e) { feel("wrong"); return say("It was not saved", whyNotSaved(e), true); }
    if (asks.length === 1) addBill(asks[0]); else if (asks.length) showBills();
  };
  /** The usual thing, with one tap. */
  const addAgain = async (h: Habit): Promise<boolean> => {
    try { await saveNow(draftOfHabit(h, today, defaultAccountId("expense"))); return true; }
    catch (e) { feel("wrong"); say("It was not saved", whyNotSaved(e), true); return false; }
  };
  const openMessage = (text: string) => { setSheet(null); setDetail(null); setMessage({ id: ++openings.current, text }); };
  /** From the form: what was pasted there, else what was copied last. Only a bank's message is taken; whatever else was copied is nobody's business here. */
  const fromMessage = (text?: string) => {
    openMessage(text ?? "");
    const id = openings.current;
    if (text === undefined) navigator.clipboard?.readText?.().then((copied) => {
      if (looksLikeBankMessage(copied)) setMessage((m) => (m?.id === id && !m.text ? { ...m, text: copied } : m));
    }, () => undefined);
  };
  /** Another app sent words: a bank's message, or a plain "tea 40 cash", or nothing the app can use, and then it says so. */
  const takeWords = (text: string) => {
    const read = readBankMessage(text, today), d = "not" in read && read.not === "none" ? draftOfWords(text, book) : null;
    if (d) add(d.kind, { amount: d.amount ?? undefined, date: d.date, accountId: d.accountId || undefined, category: d.guessed.category ? undefined : d.category, description: d.description, party: d.party });
    else openMessage(text);
  };

  /** One of hers is not hers to offer any more from here on, also when the app is closed before the book has answered. */
  const save = async (payload: SheetSave) => {
    readyFeel(feelOf(payload.type === "transfer" ? "transfer" : payload.input.kind, payload.input.date), "wrong"); // in the tap itself, before anything is waited for
    if (sheet?.draft !== undefined) herself?.sendingOnForm(sheet.draft);
    try { await put(payload); } catch (e) { if (sheet?.draft !== undefined) herself?.sendingOnForm(null); feel("wrong"); throw e; }
  };
  const put = async (payload: SheetSave) => {
    if (sheet?.draft !== undefined && !nidhi.state.drafts.some((d) => d.id === sheet.draft)) throw new Error(NOT_WAITING);
    let key: string, line: SavedLine, kept: boolean;
    /** Said on the sheet: the balance typed that day held it already, or did not. First, so that no balance jumps there and back. */
    const saidInside = (date: string, ids: (string | undefined)[]) => {
      const typed = payload.inside === undefined ? [] : accounts.filter((a) => a.openingDate === date && ids.includes(a.id));
      if (typed.length > 0) holdInside(key, payload.inside!, typed);
    };
    /** The word after saving; none over a check, which comes back and says it better. */
    const done = (title: string, description: string) => {
      if (checking || sheet?.draft !== undefined) return;
      const [kind, id] = key.split("#") as [SheetMode, string];
      // Not where the balance typed that day was told about it too: that word would stay behind.
      const back = !sheet?.entry && !sheet?.transfer && payload.inside === undefined ? takeBack([{ kind, id }], description) : undefined;
      say(title, kept ? `${description}\n${KEPT}` : description, false, back);
    };
    /** What the news says about either kind. */
    const news = (amount: number, was: { amount: number } | undefined, date: string) => ({
      act: was ? "changed" as const : "added" as const, key, amount, before: was && was.amount !== amount ? was.amount : undefined, day: date === today ? undefined : date,
    });
    if (payload.type === "transfer") {
      const { input } = payload, was = sheet?.transfer;
      const id = was?.id ?? newTransferId();
      key = `transfer#${id}`;
      saidInside(input.date, [input.fromId, input.toId]);
      line = { kind: "transfer", amount: input.amount, what: input.note?.trim() || "Transfer", category: "Transfer", account: accountName(input.fromId), to: accountName(input.toId) };
      kept = await write(was ? updateTransfer(was, input, uid, today) : addTransfer(input, uid, today, id),
        { ...news(input.amount, was, input.date), what: "transfer", description: input.note?.trim() || undefined, account: accountName(input.fromId), to: accountName(input.toId) });
      rememberAccount("transfer", input.fromId);
      done(was ? "Saved" : "Transferred", `${formatMoney(input.amount)} · ${accountName(input.fromId)} → ${accountName(input.toId)}`);
    } else {
      const { input } = payload, was = sheet?.entry;
      const id = was?.id ?? newMoneyId(input.kind);
      key = `${input.kind}#${id}`;
      const account = input.accountId ? accountName(input.accountId) : undefined;
      saidInside(input.date, [input.accountId]);
      line = { kind: input.kind, amount: input.amount, what: input.description.trim() || input.category.trim(), category: input.category.trim(), account: account ?? "No account" };
      kept = await write(was ? updateMoneyEntry(was, input, uid, today) : addMoneyEntry(input, uid, today, id),
        { ...news(input.amount, was, input.date), what: input.kind, category: input.category.trim(), description: input.description.trim(), party: input.party?.trim() || undefined, account });
      rememberAccount(input.kind, input.accountId ?? "");
      done(was ? "Saved" : input.kind === "income" ? "Income added" : "Expense added", `${formatMoney(input.amount)} · ${shortCategory(input.category)}${account ? ` · ${account}` : ""}`);
    }
    if (sheet?.draft !== undefined) {
      const [kind, id] = key.split("#") as [SheetMode, string];
      herself?.savedOnForm(sheet.draft, line, { kind, id }, kept, payload.type === "entry" && !!payload.input.receiptUrl);
    }
    if (sheet?.note !== undefined) herself?.settled(sheet.note);
    feel(feelOf(payload.type === "transfer" ? "transfer" : payload.input.kind, payload.input.date));
    setSheet(null);
    if (!(sheet?.entry || sheet?.transfer)) seeIt(payload);
    if (sheet?.draft === undefined) setAnswer((a) => { const id = (a?.id ?? 0) + 1, ways = ANSWERS[line.kind]; return { id, feels: [ways[id % ways.length]] }; });
    lightUp(key);
  };
  /** Money to or from a person: a transfer whose other end is that person. The sheet stays, and shows how it stands now. */
  const saveLent = async (input: LoanInput, was?: Transfer, draft?: number) => {
    const feels: Feel = input.way === "got" ? "came" : "moved", t = loanTransfer(input);
    readyFeel(feels, "wrong");
    if (draft !== undefined && !nidhi.state.drafts.some((d) => d.id === draft)) throw new Error(NOT_WAITING);
    if (draft !== undefined) herself?.sendingOnForm(draft);
    try {
      const id = was?.id ?? newTransferId();
      const kept = await write(was ? updateTransfer(was, t, uid, today) : addTransfer(t, uid, today, id), {
        act: was ? "changed" : "added", what: "transfer", key: `transfer#${id}`, amount: input.amount, before: was && was.amount !== input.amount ? was.amount : undefined,
        day: input.date === today ? undefined : input.date, description: input.note?.trim() || undefined, account: accountName(t.fromId), to: accountName(t.toId),
      });
      if (draft !== undefined) {
        const category = LOAN_NAME[input.way];
        herself?.savedOnForm(draft, { kind: "transfer", amount: input.amount, what: input.note?.trim() || category, category, account: accountName(t.fromId), to: accountName(t.toId) }, { kind: "transfer", id }, kept, false);
      }
      feel(feels);
      if (kept && draft === undefined) say("Saved", KEPT);
    } catch (e) { if (draft !== undefined) herself?.sendingOnForm(null); feel("wrong"); throw e; }
  };
  /** A new entry that the filters would hide looks as if it was not saved, and is typed once more: those that hide it are taken off. */
  const seeIt = ({ type, input }: SheetSave) => {
    const k = type === "transfer" ? "transfer" : input.kind, ids = type === "transfer" ? [input.fromId, input.toId] : [input.accountId];
    setOnly(null); setSearch(""); setSearching(false);
    if (kind !== "all" && kind !== k) { setKind("all"); setCategory(null); }
    if (category && (type === "transfer" || input.category.trim() !== category)) setCategory(null);
    if (account && !ids.includes(account.id)) setSelected("all");
    if (!withinPeriod(input.date, period) && withinPeriod(input.date, defaultPeriodFilter("cycle"))) setPeriod(defaultPeriodFilter("cycle"));
  };
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 2600);
    return () => clearTimeout(t);
  }, [fresh]);

  // ── The first time ──
  const coach = shell?.coach;
  const step = !coach || loading || refused || !canEdit ? null : noAccounts || needsBalances ? "start" as const : "done" as const;
  const nextStep = shell?.locked ? null : step;
  /** "Tell me the first expense" is not for a book that has some: there she only shows where she is. */
  const begun = entries.length > 0;
  useEffect(() => { if (nextStep && !(nextStep === "done" && begun)) coach?.say(nextStep); }, [nextStep, begun, coach]);
  // An entry is in the book, whichever way it came: nothing more has to be shown.
  useEffect(() => { if (fresh) coach?.end(); }, [fresh, coach]);
  /** The balances are asked for on her own screen, the last one of the welcome; "Not now" there leaves the card on the page. */
  const [notNow, setNotNow] = useState(false);
  /** They are on their way into the book: until it has taken them the question stays, to say so when it does not. */
  const [counting, setCounting] = useState(false);
  const asks = (step === "start" || counting) && !notNow && !typing ? coach?.ask : undefined;
  const wasAsking = useRef(false);
  useEffect(() => {
    if (!step) return; // new balances bring other days with them: what those hold is on its way
    if (wasAsking.current && !asks && step === "done" && !notNow) say("The balances are here", "Somebody else has typed them just now.");
    wasAsking.current = !!asks;
  }, [asks, step, notNow, say]);
  /** The count goes on from what was typed. */
  const countFrom = async (edits: AccountEdit[]) => {
    setCounting(true);
    let kept: boolean;
    try { kept = await saveAll(edits); setNotNow(true); } finally { setCounting(false); }
    setTyping(0);
    if (asks && !kept) return; // she says herself that everything is set, and the page shows the sum
    const sum = Math.round(edits.reduce((n, e) => n + e.input.openingBalance, 0) * 100) / 100;
    say("Counting from now", `${formatMoney(sum)} in ${edits.length === 1 ? edits[0].input.name.trim() : `${edits.length} accounts`}${kept ? `\n${KEPT}` : ""}`);
  };

  // ── Links ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const [params, setParams] = useSearchParams();
  const link = { entry: params.get("entry"), add: params.get("add"), run: params.get("do"), ask: params.get("ask") };
  const isHere = !!link.entry && ledger.some((l) => l.key === link.entry);
  /** A form that is open is never pushed aside: the link waits until it is closed. */
  const free = !shell?.locked && !shell?.busy && !sheet && !message && !managing && !typing && !tool;
  /** The one that was followed, for as long as it still stands in the address: what it opens may be here before the address has changed. */
  const taken = useRef("");
  /** Followed once: afterwards the address is the page's own again, and the same link can be used a second time. */
  const followed = () => {
    taken.current = params.toString();
    const rest = new URLSearchParams(params);
    ["entry", "add", "shared", "do", "ask", "at", "word", "said"].forEach((k) => rest.delete(k));
    setParams(rest, { replace: true });
    setDetail(null); setPerson(null); setCalendar(null);
    leaveCheck();
  };
  /** An entry that is not here may be on its way. How long it is waited for does not begin anew each time the page is drawn. */
  const lost = free && !loading && !!link.entry && !isHere;
  const giveUp = useRef(() => {});
  giveUp.current = () => { followed(); say("That entry is not in the list", "It was deleted, or it is from before the count began."); };
  useEffect(() => {
    if (!lost) return;
    const late = setTimeout(() => giveUp.current(), ON_ITS_WAY_MS);
    return () => clearTimeout(late);
  }, [lost, link.entry]);
  useEffect(() => {
    const here = link.entry || link.add || link.run || link.ask ? params.toString() : "";
    if (!here) taken.current = "";
    if (!free || !here || taken.current === here) return;
    if (link.entry) {
      if (isHere) { followed(); setDetail(link.entry); }
      return;
    }
    if (link.add === "message") {
      if (loading && online) return;
      const sent = shell?.takeText?.();
      followed();
      coach?.end();
      if (canEdit) void Promise.resolve(sent).then((text) => takeWords(text ?? ""));
      return;
    }
    if (link.add) {
      const mode = (["expense", "income", "transfer"] as const).find((m) => m === link.add), isShared = !!params.get("shared");
      // Nidhi needs the accounts to say where it went; the form can wait for them by itself.
      if (isShared && loading && online) return;
      const shared = isShared ? shell?.takePicture?.() : undefined;
      followed();
      if (mode && canEdit) void Promise.resolve(shared).then((picture) => {
        const toForm = () => add(mode, picture ? { picture } : undefined);
        if (picture) coach?.end();
        if (picture && hers && online) void nidhi.start("look", { photo: picture, now: true }).then((came) => { if (!came) toForm(); });
        else toForm();
      });
      return;
    }
    if (link.run === "details") { followed(); coach?.end(); shell?.onDetails?.(); return; }
    if (loading) return;
    const paid = link.run === "paid" ? shell?.takeBills?.() ?? Promise.resolve([]) : null;
    const called = link.ask === "call" && isCall(params.get("word")), answered = params.get("said") === "1";
    followed();
    if (link.ask) coach?.end();
    if (called) outsideWorks();
    // Her name was called outside the app (`android-money/`): she talks by herself where the phone lets a page sound without a finger, else she points at the mic. Only the app itself may ask for it (`isCall`):
    // no other link turns a microphone on.
    if (called && hers) void soundAllowed().then((may) => nidhi.start(may ? "talk" : "look", may ? {} : { nudge: "mic" }, answered ? "answered" : false));
    else if (link.ask && hers) void nidhi.start("look", { nudge: link.ask === "picture" ? "camera" : "mic" });
    if (link.run === "check" && canCheck) startCheck(due.accounts.length === 1 ? due.accounts[0].id : "");
    if (link.run === "bills" && canCheck) showBills();
    if (paid && canCheck) void paid.then(payBills);
    if (link.run === "budget") openTool("budget");
  });

  // ── Layout ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const page = useRef<HTMLDivElement>(null);
  const totalRef = useRef<HTMLParagraphElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const activity = useRef<HTMLElement>(null);
  const wide = useWide(page, TWO_COLUMNS);
  const { scrolled, past } = useScrolled(page, totalRef);
  useStayInView(rail, wide && !blank && !refused);

  // A frame later than the render: Safari puts the cursor in a new field just after it, which would stop a scroll already on its way.
  const showActivity = () => requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(activity.current)));
  /** From the insights: this category's entries, and nothing else. */
  const pick = (k: MoneyKind, c: string) => {
    setOnly(null); setKind(k); setCategory(c); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  /** From Nidhi's room: all she found. */
  const showFound = (found: LinesCard) => {
    nidhi.close();
    setSelected("all");
    setOnly({ title: found.title, keys: new Set(found.keys) }); setKind("all"); setCategory(null); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  const showKind = (k: MoneyKind) => {
    setOnly(null); setKind(k); setCategory(null); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  const showName = (b: NameBook) => {
    setPerson(null); setCalendar(null); setSelected("all");
    setOnly({ title: b.name, keys: new Set(b.lines.map((l) => l.key)), name: true }); setKind("all"); setCategory(null); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  /** From the Today card: these entries, whatever the page was filtered to. */
  const showOnly = (found: { title: string; keys: string[]; name?: boolean; day?: boolean }) => {
    setSelected("all");
    setOnly({ ...found, keys: new Set(found.keys) }); setKind("all"); setCategory(null); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  const openCalendar = (day: string) => setCalendar({ id: ++openings.current, month: day.slice(0, 7), day });
  const news = useNewFromOthers(ledger, uid, sure && !loading);
  /** From an entry: its name. The sheet it was opened from is still there, then it is only uncovered. */
  const openName = (key: string, from?: string) => { setDetail(null); setPerson((p) => (p?.key === key ? p : { key, from })); };
  /** From the head: the whole book, not what a filter had left. */
  const searchAll = () => { setOnly(null); setKind("all"); setCategory(null); setTab("activity"); startSearch(); };
  /** On a phone the field and what it finds go to the top, above the keyboard. */
  const startSearch = () => { setSearching(true); showActivity(); };

  // The phone's Back takes the search or the filter away first; it does not leave the app.
  useBackCloses(() => { setOnly(null); setSearch(""); setSearching(false); setCategory(null); }, searching || !!search || !!only || !!category);

  // ── What Nidhi noticed ── worked out here from the book the server has confirmed; one at a time.
  const noticed = useMemo(() => (hers && sure && !loading && !needsBalances ? noticesOf({ lines: ledger, accounts: live, figures, today, from: periodBounds(cycle)!.from, since: booksStart(accounts), budgeted: Object.keys(settings?.budgets ?? {}), standings }) : []),
    [hers, sure, loading, needsBalances, ledger, live, figures, today, cycle, accounts, settings, standings]);
  const { notice, putAway } = useNoticed(noticed, today);
  const showNotice = ({ go }: Notice) => {
    if (go.to === "talk") return void nidhi.start("talk");
    if (go.to === "person") return openLent({ at: "person", key: go.key });
    if (go.to === "account") { setOnly(null); setSelected(go.id); return showActivity(); }
    setSelected("all");
    if (go.to === "lines") { setOnly({ title: go.title, keys: new Set(go.keys) }); setKind("all"); setCategory(null); setSearch(""); setSearching(false); setTab("activity"); return showActivity(); }
    setPeriod(defaultPeriodFilter("cycle"));
    if (go.to === "category") pick("expense", go.category); else showKind("income");
  };

  /** What the add sheet offers. An old entry of an archived account can be corrected without giving it another one. */
  const choices = sheet?.entry || sheet?.transfer
    ? [...live, ...accounts.filter((a) => a.archived && [sheet.entry?.accountId, sheet.transfer?.fromId, sheet.transfer?.toId].includes(a.id))] : live;
  const label = account ? account.name : noAccounts && !loading ? "Money left" : "Total money";
  // All transfers, also those no account's book holds: money lent long ago is still to come back.
  const lent = useMemo(() => lentTotals(standings), [standings]);
  /** What went to people or came from them in the period, through the accounts that make the total. */
  const lentMoved = useMemo(() => {
    if (account || noAccounts) return 0;
    return scopedPeriod.reduce((sum, l) => (l.kind === "transfer" && loanOf(l) ? sum + live.reduce((n, a) => n + partOf(l, a), 0) : sum), 0) / 100;
  }, [account, noAccounts, scopedPeriod, live]);
  const lentNames = useMemo(() => (tool?.name !== "lent" ? [] : [...standings, ...namesOf(ledger, "expense")].filter((n, i, all) => all.findIndex((o) => o.key === n.key) === i).map((n) => n.name)), [tool?.name, standings, ledger]);
  const personBook = useMemo(() => (person ? nameBook(ledger, person.key) : null), [person, ledger]);
  const likely = useMemo(() => (only ? [] : namesLike(scopedAll, sought)), [only, scopedAll, sought]);
  const filtered = !!search.trim() || kind !== "all" || !!category || !!only;
  const checked = account && canCheck ? checkState(account, ledger) : null;

  const hero = (
    <BalanceHero label={label} skin={account && skins.get(account.id)} value={heroValue} now={!noAccounts && !!bounds && bounds.to < today} points={points} change={change} totals={totals}
      moved={change === null ? 0 : Math.round((change - totals.net - lentMoved) * 100) / 100} lent={lentMoved} span={span} today={today} loading={loading} chartNote={chartNote} viewOnly={!canEdit} totalRef={totalRef} onFlow={showKind}
      period={<PeriodControl value={period} onChange={(p) => { setOnly(null); setPeriod(p); }} today={today} />}
      foot={account && canCheck && (
        <div className="mn-checked" data-test="account-checked">
          {!checked ? <span>Not checked against {account.kind === "cash" ? "the cash" : "the bank"} yet</span>
            : checked.off === 0 ? <span data-good><BadgeCheck size={17} strokeWidth={2.2} aria-hidden="true" />Matched on {shortDay(checked.check.date)}</span>
              : <span data-warn><CircleAlert size={17} strokeWidth={2.2} aria-hidden="true" />{cover(formatMoney(Math.abs(checked.off)))} different on {shortDay(checked.check.date)}</span>}
          <button type="button" className="mn-link" onClick={() => startCheck(account.id)} data-test="check-account">{account.kind === "cash" ? "Count it" : "Check"}</button>
        </div>
      )} />
  );
  const setup = !loading && noAccounts && (
    <section className="mn-panel mn-setup">
      {nextStep ? <img className="mn-setup-her" src={FACE} alt="" width={92} height={92} decoding="async" />
        : <span className="mn-setup-cards" aria-hidden="true"><i style={{ "--c1": "#1C763B", "--c2": "#125027" } as React.CSSProperties} /><i style={{ "--c1": "#BA440A", "--c2": "#8A2F06" } as React.CSSProperties} /></span>}
      <h2 className="mn-h2">{canEdit ? "Start with what you have" : "No accounts yet"}</h2>
      <p>{nextStep ? LINES.start : canEdit ? "Type how much is in the bank and in your hand now. After that the app counts by itself." : "The balances show here once an admin adds the accounts."}</p>
      {canEdit && <button type="button" className="mn-btn is-solid" onClick={typeAll} data-test="start-count">Type the balances</button>}
    </section>
  );
  const hint = needsBalances ? (
    <div className="mn-panel mn-hint" data-test="set-balances-hint" role="status">
      <Wallet size={26} strokeWidth={1.9} aria-hidden="true" />
      <div><b>How much is in each account today?</b><p>Type it once. After that the app counts by itself. Old payments are not counted.</p></div>
      <button type="button" className="mn-btn is-solid" onClick={typeAll} data-test="set-balances">Set</button>
    </div>
  ) : null;
  const monthCheck = !needsBalances && canCheck && !coach && due.accounts.length > 0 && hiddenUntil <= today && (
    <div className="mn-row-wrap" data-test="check-due" role="status">
     <div className="mn-bill">
      <span className="mn-tile is-check" aria-hidden="true"><BadgeCheck size={21} strokeWidth={2.1} /></span>
      <div className="mn-row-text"><p className="mn-row-title"><span>{format(new Date(`${due.day}T00:00:00`), "MMMM")} is over</span></p><p className="mn-row-sub">{due.accounts.every((a) => a.kind === "cash") ? "Count the cash: is it the same?" : "Is the bank balance the same?"}</p></div>
      <button type="button" className="mn-btn is-short is-word is-solid" onClick={() => startCheck(due.accounts.length === 1 ? due.accounts[0].id : "")} data-test="check-due-start">Check</button>
      <button type="button" className="mn-round is-small is-bare" aria-label="Not now" title="Not now" data-test="check-due-later" onClick={() => {
        const until = format(addDays(new Date(`${today}T00:00:00`), LATER_DAYS), "yyyy-MM-dd");
        try { localStorage.setItem(LATER_KEY, until); } catch { /* private mode: until the page is opened again */ }
        setHiddenUntil(until);
      }}><X size={16} strokeWidth={2.4} aria-hidden="true" /></button>
     </div>
    </div>
  );
  const tiles = (loading || !noAccounts) && (
    <AccountTiles accounts={live} skins={skins} figures={figures} selected={account ? account.id : "all"} onSelect={(a) => { setOnly(null); setSelected(a); }} loading={loading} onEdit={canEdit && !loading ? () => manage() : undefined} onCheck={canCheck ? () => startCheck(account?.id) : undefined} />
  );
  const noticeCard = notice && !coach && <Noticed notice={notice} onGo={() => showNotice(notice)} onAway={() => putAway(notice.id)} />;
  const insights = loading ? <InsightsWait /> : (
    <MoneyInsights accounts={live} skins={skins} figures={figures} periodLines={scopedPeriod} allLines={scopedAll} basis={basis} chartEnd={chartEnd} today={today} nameOfUser={userName} onPick={pick} onName={(key) => openName(key)} showAccounts={!account && live.length > 1} />
  );
  const list = (
    <>
      <ActivityTools kind={kind} onKind={(k) => { setOnly(null); setKind(k); setCategory(null); }} search={search} onSearch={(t) => { setOnly(null); setSearch(t); }} searching={searching || !!search} onSearching={setSearching} wide={wide} />
      {category && (
        <p className="mn-only">Only
          <button type="button" className="mn-chip" onClick={() => { setCategory(null); setKind("all"); }} aria-label={`Only ${category}. Show everything again.`}><CategoryTile category={category} size="tiny" />{shortCategory(category)}<X size={14} strokeWidth={2.8} aria-hidden="true" /></button>
        </p>
      )}
      {only && (
        <p className="mn-only">Only
          <button type="button" className="mn-chip is-found" onClick={() => setOnly(null)} aria-label={`${only.name || only.day ? "Only" : `Only what ${her} found:`} ${only.title}. Show everything again.`} data-test="only-found">{only.name ? <User size={15} strokeWidth={2.2} aria-hidden="true" /> : only.day ? <CalendarDays size={15} strokeWidth={2.2} aria-hidden="true" /> : <Sparkles size={15} strokeWidth={2.2} aria-hidden="true" />}<span>{only.title}</span><X size={14} strokeWidth={2.8} aria-hidden="true" /></button>
        </p>
      )}
      {!loading && likely.length > 0 && (
        <div className="mn-names" data-test="names-like">
          {likely.map((n) => <button type="button" key={n.key} className="mn-chip" onClick={() => openName(n.key)} aria-label={`Everything with ${n.name}`}><User size={15} strokeWidth={2.2} aria-hidden="true" /><span>{n.name}</span><ChevronRight size={14} strokeWidth={2.6} aria-hidden="true" /></button>)}
        </div>
      )}
      {!loading && filtered && shown.length > 0 && <Sums lines={shown} />}
      <ActivityList lines={shown} loading={loading} today={today} accountId={account?.id} freshKey={fresh} nameOfAccount={accountName} nameOfUser={userName} canEdit={canEdit} onOpen={open} onEdit={edit} onDelete={remove}
        empty={only ? { title: "Nothing left of it", text: "These entries are not in the book any more." } : filtered && (search.trim() ? scopedAll : scopedPeriod).length > 0
          ? { title: "Nothing found", text: search.trim() ? `No entry matches “${search.trim()}” in ${account ? account.name : "the whole book"}.` : `There is none of this in ${periodTitle(period, today)}.` }
          : ledger.length === 0
            ? { title: "Nothing here yet", text: canEdit ? "Add the first income or expense. Approved sales and paid salaries come by themselves." : "Entries show here once they are added." }
            : { title: "No activity", text: `Nothing moved ${account ? `in ${account.name} ` : ""}in ${periodTitle(period, today)}.` }} />
    </>
  );
  const fullest = [...budgets].sort((a, b) => b.spent / b.limit - a.spent / a.limit)[0];
  const tools: MoneyTool[] = [
    ...(shell?.onDetails ? [{ key: "my-details", title: "My details", note: "Bank, UPI, cards", icon: WalletCards, colors: ["#8b5cf6", "#5b21b6"], busy: shell.detailsComing, onOpen: shell.onDetails } as MoneyTool] : []),
    { key: "coming", title: "Coming up", note: loading ? null : comingBills.length > 0 ? `${formatMoney(billsSum(comingBills))} in ${AHEAD_DAYS} days` : comingReminders.length > 0 ? `${comingReminders.length} ${comingReminders.length === 1 ? "reminder" : "reminders"}` : `No bill in ${AHEAD_DAYS} days`, icon: CalendarClock, colors: ["#3b82f6", "#1e40af"], onOpen: () => openTool("coming") },
    { key: "budget", title: "Budget", note: loading ? null : !fullest ? "Set a limit" : `${shortCategory(fullest.category)}: ${fullest.left < 0 ? budgetWords(fullest) : `${Math.floor((fullest.spent * 100) / fullest.limit)}% used`}`, warn: !!fullest && fullest.left < 0, icon: Gauge, colors: ["#f59e0b", "#b45309"], onOpen: () => openTool("budget") },
    ...(canEdit ? [{ key: "collect", title: "Collect", note: "What clients owe", icon: HandCoins, colors: ["#22a06b", "#0f5c3a"], onOpen: () => openTool("collect") } as MoneyTool] : []),
    { key: "lent", title: "Given and owed", note: loading ? null : lent.owed > 0 ? `${formatMoney(lent.owed)} comes back` : lent.owe > 0 ? `${formatMoney(lent.owe)} to give back` : standings.length > 0 ? "All settled" : "Lent or borrowed", icon: Handshake, colors: ["#d6457f", "#8f1f4f"], onOpen: () => openLent({ at: "list" }) },
  ];
  const toolTiles = <MoneyTools tools={covered ? tools.map((t) => ({ ...t, note: t.note && cover(t.note) })) : tools} />;
  /** Everything the book waits for, in one place (2026-12-25): the month's check, the reminders whose day has come, the bills nobody added. */
  const todo = (monthCheck || dueReminders.length > 0 || bills.length > 0) && (
    <section aria-label="To do" data-test="todo">
      <div className="mn-bar-row"><h2 className="mn-h2">To do</h2></div>
      <div className="mn-list mn-todo">
        {monthCheck}
        <Reminders due={dueReminders} today={today} onDone={reminderDone} onTomorrow={reminderTomorrow} />
        <UsualBills bills={bills} onAdd={addBill} onSkip={skipBill} innerRef={billsRef} />
      </div>
    </section>
  );
  const again = !loading && hers && <AddAgain habits={habits} onAdd={addAgain} />;
  const todayCard = (loading || !noAccounts) && (
    <TodayCard lines={ledger} today={today} loading={loading} short={wide} news={news.from} freshKey={fresh} nameOfAccount={accountName} nameOfUser={userName} onOpen={open} onCalendar={openCalendar} onSeen={() => news.seen()} foot={again}
      onAll={() => showOnly({ title: "Today", keys: ledger.filter((l) => l.date === today).map((l) => l.key), day: true })}
      onNews={(n) => { news.seen(n.uid); showOnly({ title: `New from ${userName(n.uid) || "another admin"}`, keys: n.keys, name: true }); }} />
  );
  /** Above the phone's three buttons; on a wider screen, where these are at the top, by itself. */
  const roomy = useMedia("(min-width: 640px)");
  /** "Hey Nidhi" is a tap on her microphone. Not while something is being written, asked or counted; what was only looked at is put away for her. */
  const hears = useHey(hers && !refused && !loading && !shell?.locked && !(nidhi.room && (nidhi.state.line !== "off" || nidhi.state.mic !== "off" || nidhi.state.speaking)) && !nidhi.opening && !sheet && !message && !question && !tool && !managing?.editId && !check && !typing && !asks && !shell?.busy, () => { coach?.end(); setDetail(null); setPerson(null); setCalendar(null); setManaging(null); setGetApp(0); void nidhi.start("talk", {}, true); });
  // Once, when the book is in use: that she can be called at all is not found by looking.
  const teachHey = () => { heyOffered(); void nidhi.start("look", { hey: true }); };
  // On an Android phone, in the app: the next step until "Hey" also works while it is closed (`outside.ts`).
  const outside = useOutside(!!shell && begun && canListen() && !coach && (shell.met ?? true), her, teachHey);
  const offersHey = useHeyOffer() && !outside && !outsideAway() && canListen() && begun && !coach && (shell?.met ?? true);
  useEffect(() => { if (offersHey) heyShown(); }, [offersHey]);
  const nidhiBar = hers && !refused && (
    <NidhiBar docked={!roomy} waiting={nidhi.state.drafts} away={!!nidhi.room} opening={nidhi.opening} disabled={loading} hears={hears} answers={answer}
      coach={coach && nextStep === "done" ? { words: begun ? SHOWN : LINES.done, onClose: coach.end } : outside ?? (offersHey ? { words: taughtBefore() ? `I hear better now. Teach me “Hey ${her}” once more.` : `Call me without tapping the mic: “Hey ${her}”. Say it three times to teach me.`, onClose: heyOffered,
        go: { label: "Teach", onGo: teachHey } } : undefined)}
      onOpen={() => { coach?.end(); void nidhi.start("look"); }} onTalk={() => { coach?.end(); void nidhi.start("talk"); }} onPhoto={(photo) => { coach?.end(); void nidhi.start("look", { photo }); }} />
  );
  const download = <><ReportButton onClick={() => openTool("report")} disabled={loading || noAccounts} /><DownloadButton onClick={exportCsv} disabled={loading || shown.length === 0} /></>;

  return (
    <div className="mn mn-page" ref={page} data-app={shell ? "" : undefined} data-behind={asks ? "" : undefined}>
      <header className="mn-head" data-stuck={scrolled || undefined} data-past={past || undefined}>
        <div className="mn-head-titles">
          <h1 className="mn-h1">{shell?.title ?? "Income & Expenses"}</h1>
          <p className="mn-head-mini mn-num" aria-hidden="true"><b>{loading ? "" : cover(formatMoney(heroValue))}</b>{label}</p>
        </div>
        <div className="mn-head-tools">
          {shell && !wide && !blank && !refused && <SearchButton onClick={searchAll} />}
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

      <Cover.Provider value={covered}>
      {refused ? (
        <div className="mn-stack mn-first">
          <Trouble title="The book could not be opened" text="The list of accounts did not come. Check the internet and try again." onRetry={() => window.location.reload()} test="book-trouble" />
        </div>
      ) : blank ? <div className="mn-stack mn-first">{setup}</div> : wide ? (
        <div className="mn-cols">
          <div className="mn-stack">
            {setup}{hint}{hero}{todayCard}{todo}{noticeCard}
            <section className="mn-activity" ref={activity} aria-label="Activity">
              <div className="mn-bar-row"><h2 className="mn-h2">Activity{account && <small>{account.name}</small>}</h2><div className="mn-rounds">{download}</div></div>
              {list}
            </section>
          </div>
          <div className="mn-stack mn-rail" ref={rail}>{tiles}{toolTiles}{insights}</div>
        </div>
      ) : (
        <div className="mn-stack">
          {setup}{hero}{hint}{todayCard}{todo}{noticeCard}{tiles}{toolTiles}
          <section className="mn-activity" ref={activity} aria-label={tab === "activity" ? "Activity" : "Insights"} data-searching={(tab === "activity" && searching) || undefined}>
            <div className="mn-bar-row">
              <div className="mn-tabs" role="tablist" aria-label="View">
                {([["activity", "Activity"], ["insights", "Insights"]] as const).map(([k, label]) => <button type="button" key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}
              </div>
              {tab === "activity" && <div className="mn-rounds">{!shell && !searching && !search && <SearchButton onClick={startSearch} />}{download}</div>}
            </div>
            {tab === "activity" ? list : <div className="mn-stack mn-rail" style={{ marginTop: 14 }}>{insights}</div>}
          </section>
        </div>
      )}

      {roomy && nidhiBar}
      </Cover.Provider>

      {canEdit && (
        <div className="mn-dock" data-test="add-bar">
          <Cover.Provider value={covered}>{!roomy && nidhiBar}</Cover.Provider>
          <div>
            <button type="button" className="mn-btn" onClick={() => add("income")} data-test="add-income-bar"><Plus size={18} strokeWidth={2.6} aria-hidden="true" /> Income</button>
            <button type="button" className="mn-btn is-solid" onClick={() => add("expense")} data-test="add-expense-bar"><Plus size={18} strokeWidth={2.6} aria-hidden="true" /> Expense</button>
            <button type="button" className="mn-btn" onClick={() => add("transfer")} data-test="add-transfer-bar"><ArrowLeftRight size={17} strokeWidth={2.3} aria-hidden="true" /> Transfer</button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {nidhi.room && nidhi.parts && (
          <nidhi.parts.engine.Room key={`nidhi-${nidhi.room.id}`} nidhi={nidhi.parts.nidhi} start={nidhi.room} book={cardBook} name={myName} habits={habits} reminders={reminders} onEdit={editDraft} onForm={(note) => setSheet({ id: ++openings.current, mode: "expense", note })} onOpen={open} onPerson={(key) => openLent({ at: "person", key })} onOpenSaved={(ref) => setDetail(keyOf(ref))} onAll={showFound}
            onHabit={(h) => herself?.quick(draftOfHabit(h, today, defaultAccountId("expense"))) ?? Promise.resolve(false)} onForgetReminder={(r) => { dropReminder(r).catch(cannot); }} choose={nidhi.choose} onClose={nidhi.close} />
        )}
        {line && (
          <EntrySheet key="detail" line={line} accountId={account?.id} accounts={live} skins={skins} nameOfAccount={accountName} nameOfUser={userName} canEdit={canEdit} onEdit={() => edit(line)} onAgain={() => repeat(line)} onDelete={() => remove(line)} onMove={(to) => move(line, to)} onInside={(inside, typed) => holdInside(line.key, inside, typed)}
            onName={(key) => openName(key, line.key)} onPerson={(key) => openLent({ at: "person", key })} onBack={person || calendar ? () => setDetail(null) : undefined} onClose={() => { setDetail(null); setPerson(null); setCalendar(null); }} />
        )}
        {person && personBook && !line && !sheet && !managing && (
          <NameSheet key={`name-${person.key}`} book={personBook} basis={basis} month={basis === "cycle" ? currentCycleMonth() : currentMonth()} today={today} nameOfAccount={accountName}
            onOpen={open} onAll={() => showName(personBook)} onBack={person.from && ledger.some((l) => l.key === person.from) ? () => { setDetail(person.from!); setPerson(null); } : undefined} onClose={() => { setPerson(null); setCalendar(null); }} />
        )}
        {calendar && !line && !person && !sheet && !managing && !message && !tool && (
          <CalendarSheet key={`calendar-${calendar.id}`} at={calendar} onAt={setCalendar} lines={scopedAll} of={account?.name} today={today} since={account ? bookStart(account) : booksStart(accounts) || null} nameOfAccount={accountName} canEdit={canEdit}
            onOpen={open} onAdd={(date) => add("expense", { date })} onClose={() => setCalendar(null)} />
        )}
        {canEdit && sheet && (
          <AddMoneySheet key={`add-${sheet.id}`} mode={sheet.mode} entry={sheet.entry} transfer={sheet.transfer} start={sheet.start} draft={sheet.draft !== undefined} accounts={choices} skins={skins} balances={balances} loading={loading} today={today} entries={entries} categories={categories} categoryOf={categoryOf} defaultAccountId={defaultAccountId}
            onManageAccounts={() => { setSheet(null); manage(); }} onMessage={sheet.note === undefined ? fromMessage : undefined} onLent={sheet.note === undefined ? (amount, accountId) => { setSheet(null); openLent({ at: "form", way: "gave", amount, accountId: accountId || undefined }); } : undefined} onClose={() => setSheet(null)} onSave={save} />
        )}
        {canEdit && message && (
          <MessageSheet key={`message-${message.id}`} text={message.text} today={today} loading={loading} accounts={live} skins={skins} ledger={ledger} categories={categories} categoryOf={categoryOf} usualAccount={defaultAccountId} nameOfAccount={accountName}
            onText={(text) => setMessage((m) => m && { ...m, text })} onClose={() => setMessage(null)}
            onForm={(mode, start) => { setMessage(null); add(mode, start); }} onOpen={(l) => { setMessage(null); open(l); }}
            onSave={async (draft) => { await saveNow(draft); setMessage(null); seeIt(saveOf(draft)); }} />
        )}
        {canCheck && check && !sheet && !message && !line && !managing && (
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
              try { await write(setAccountArchived(a, archived, accounts, (await bookSince(bookStart(a))).records), null); }
              catch { say("Could not change the account", "Check the connection and try again.", true); }
            }} />
        )}
        {canEdit && typing > 0 && (
          <StartSheet key={`start-${typing}`} accounts={sortAccounts(accounts)} balances={balances} today={today} newId={newAccountId} onClose={() => setTyping(0)} onSave={countFrom} />
        )}
        {tool?.name === "coming" && !loading && (
          <ComingSheet key={`tool-${tool.id}`} bills={comingBills} reminders={comingReminders} total={total} today={today} canEdit={canCheck && !needsBalances} onAdd={(b) => { setTool(null); addBill(b); }} onClose={() => setTool(null)} />
        )}
        {tool?.name === "budget" && !loading && settings && (
          <BudgetSheet key={`tool-${tool.id}`} rows={budgets} period={periodTitle(cycle, today)} categories={categories("expense")} before={spentBefore} canEdit={canEdit} onSave={(c, limit) => saveBudget(c, limit, cannot)} onClose={() => setTool(null)} />
        )}
        {tool?.name === "collect" && canEdit && <CollectSheet key={`tool-${tool.id}`} onClose={() => setTool(null)} />}
        {tool?.name === "lent" && !loading && (
          <LentSheet key={`tool-${tool.id}`} start={tool.lent ?? { at: "list" }} standings={standings} names={lentNames} skins={skins} balances={balances} loading={loading} today={today} canEdit={canEdit} nameOfAccount={accountName}
            accounts={sortAccounts(accounts)} usualAccount={(way) => defaultAccountId(way === "gave" ? "expense" : "income")}
            onSave={saveLent} onDelete={(t) => remove(transferLine(t))} onClose={() => setTool(null)} />
        )}
        {tool?.name === "report" && !loading && (
          <ReportSheet key={`tool-${tool.id}`} onClose={() => setTool(null)}
            report={reportOf({ of: account?.name ?? "All accounts", period: periodLabel(period), accounts: scope, gone: account ? [] : accounts.filter((a) => a.archived), lines: scopedAll, bounds, today, made: `Made on ${format(new Date(`${today}T00:00:00`), "d MMM yyyy")}` })} />
        )}
        {getApp > 0 && <GetAppSheet key={`app-${getApp}`} onClose={() => setGetApp(0)} />}
      </AnimatePresence>
      {asks && <StartSheet frame={asks} shut={!!shell?.locked} accounts={sortAccounts(accounts)} balances={balances} today={today} newId={newAccountId} onClose={() => setNotNow(true)} onSave={countFrom} />}
      <MoneyAlert question={question} />
    </div>
  );
}

/** What the filtered list comes to. */
function Sums({ lines }: { lines: LedgerLine[] }) {
  const t = ledgerTotals(lines), cover = useCover();
  return (
    <p className="mn-sums mn-num" data-test="list-sums">
      <span>{lines.length === 1 ? "1 entry" : `${lines.length} entries`}</span>
      {t.incomeCount > 0 && <span>In <b>{cover(formatMoney(t.income))}</b></span>}
      {t.expenseCount > 0 && <span>Out <b>{cover(formatMoney(t.expense))}</b></span>}
    </p>
  );
}

const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
