import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { AnimatePresence } from "framer-motion";
import { ArrowLeftRight, Plus, Wallet, X } from "lucide-react";
import "@/components/money/money.css";
import AccountsSheet from "@/components/money/AccountsSheet";
import AccountWallet, { type AccountFilter } from "@/components/money/AccountWallet";
import ActivityList, { ActivityTools, DownloadButton, SearchButton, type KindFilter } from "@/components/money/ActivityList";
import AddMoneySheet, { type SheetMode, type SheetSave } from "@/components/money/AddMoneySheet";
import BalanceHero from "@/components/money/BalanceHero";
import EntrySheet from "@/components/money/EntrySheet";
import MoneyAlert from "@/components/money/MoneyAlert";
import MoneyInsights, { InsightsWait } from "@/components/money/MoneyInsights";
import PeriodControl from "@/components/money/PeriodControl";
import { accountSkins } from "@/components/money/accountStyle";
import { shortCategory } from "@/components/money/categoryStyle";
import { lineTitle } from "@/components/money/lineWords";
import { CategoryTile } from "@/components/money/parts";
import { periodTitle, shortDay, useQuestion, useWide } from "@/components/money/screen";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { useToday } from "@/hooks/useToday";
import { useFirestoreCollection } from "@/hooks/useFirestore";
import { db } from "@/services/firebase";
import { addMoneyEntry, deleteMoneyEntry, listenMoneyBook, updateMoneyEntry } from "@/services/moneyBook";
import {
  addAccount, addTransfer, deleteTransfer, listenMoneyAccounts, listenTransfers, setAccountArchived, updateAccount, updateTransfer,
} from "@/services/moneyAccounts";
import { formatMoney } from "@/utils/formatters";
import { currentCycleMonth, currentMonth, defaultPeriodFilter, periodBounds, periodLabel, withinPeriod, type PeriodFilter } from "@/utils/periodFilter";
import { categoriesByUse, type MoneyEntry, type MoneyKind } from "@/utils/moneyBook";
import {
  accountFigures, balanceSeries, buildLedger, isCounted, ledgerCsv, ledgerTotals, salesAccountOf, sortAccounts, totalBalance, touchesAccount,
  type LedgerLine, type MoneyAccount, type Transfer,
} from "@/utils/moneyAccounts";
import type { AppUser, Lead } from "@/types";
import type { PayrollLine } from "@/types/payroll";

/**
 * Income & Expenses: the company's money, account by account (accounts 2026-12-21; this design 2026-12-22).
 *
 * The balance and how it moved, the accounts as cards in a wallet, then the day-by-day activity — hand-made entries,
 * transfers, and the sales and salaries that come in and go out by themselves — and the insights. Choosing an account or a
 * period narrows all of it at once. Wide enough, the accounts and the insights stand beside the activity; on a phone they
 * are above it and behind a tab. Everything is added through ONE sheet. The four admins write; anyone else would only read.
 */

const LAST_KEY = "dts.money.lastAccount.";
const lastAccount = (mode: string): string => { try { return localStorage.getItem(LAST_KEY + mode) ?? ""; } catch { return ""; } };
const rememberAccount = (mode: string, id: string) => { try { if (id) localStorage.setItem(LAST_KEY + mode, id); } catch { /* private mode */ } };

/** `id`: every opening is a new sheet. Opened again while the last one is still leaving, it must not come back with its amount. */
type Sheet = { id: number; mode: SheetMode; entry?: MoneyEntry; transfer?: Transfer };

/** The page needs this much for two columns: less, and the rows of the activity would wrap. */
const TWO_COLUMNS = 980;

export default function IncomeExpenses() {
  const uid = useAuthStore((s) => s.user?.uid ?? "");
  // The four admins read and write the book (2026-12-21); the Firestore rules say the same, so a hidden button is never
  // the only guard. Anyone else would be view only.
  const canEdit = useAuthStore((s) => ["main_admin", "tech_admin", "sales_admin", "accounts_admin"].includes(s.user?.role ?? ""));
  const { toast } = useToast();
  /** The word after something was done, or was not: the app's own message, dressed for this screen. */
  const say = useCallback((title: string, description?: string, bad = false) => { toast({ title, description, className: "mn mn-toast", variant: bad ? "destructive" : "default" }); }, [toast]);
  const { ask, question } = useQuestion();
  const today = useToday();

  const [entries, setEntries] = useState<MoneyEntry[]>([]);
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [payroll, setPayroll] = useState<PayrollLine[]>([]);
  const [loaded, setLoaded] = useState({ book: false, accounts: false, transfers: false });
  const { data: leads, loading: leadsLoading } = useFirestoreCollection<Lead>("leads");
  const { data: users } = useFirestoreCollection<AppUser>("users");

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
  const openings = useRef(0);
  const [fresh, setFresh] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    const fail = () => say("Could not load part of the book", "Check the connection and open the page again.", true);
    const unsubs = [
      listenMoneyBook((all, done) => { setEntries(all); if (done) setLoaded((l) => ({ ...l, book: true })); }, fail),
      listenMoneyAccounts((all, done) => { setAccounts(all); if (done) setLoaded((l) => ({ ...l, accounts: true })); }, fail),
      listenTransfers((all, done) => { setTransfers(all); if (done) setLoaded((l) => ({ ...l, transfers: true })); }, fail),
      // Salaries Payroll paid leave the sales account by themselves. A refused read just means no automatic salary lines.
      onSnapshot(collection(db, "payroll_lines"), (snap) => setPayroll(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PayrollLine)), () => setPayroll([])),
    ];
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const loading = !loaded.book || !loaded.accounts || !loaded.transfers || leadsLoading;
  const live = useMemo(() => sortAccounts(accounts.filter((a) => !a.archived)), [accounts]);
  const skins = useMemo(() => accountSkins(accounts), [accounts]);
  const accountName = useCallback((id: string | null | undefined) => (id ? accounts.find((a) => a.id === id)?.name ?? "Old account" : "No account"), [accounts]);
  const userName = useCallback((id: string | undefined) => (id ? users.find((u) => u.uid === id)?.name || "Team member" : ""), [users]);

  // Only what is on or after each account's opening date: the owner starts the books from the balance he types (isCounted).
  const ledger = useMemo(() => buildLedger({ entries, transfers, leads, payroll, accounts }).filter((l) => isCounted(l, live)), [entries, transfers, leads, payroll, accounts, live]);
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

  const add = (mode: SheetMode) => setSheet({ id: ++openings.current, mode });
  const manage = (editId?: string) => setManaging({ id: ++openings.current, editId });
  const open = useCallback((l: LedgerLine) => setDetail(l.key), []);
  const edit = useCallback((l: LedgerLine) => {
    setDetail(null);
    if (l.transfer) setSheet({ id: ++openings.current, mode: "transfer", transfer: l.transfer });
    else if (l.entry) setSheet({ id: ++openings.current, mode: l.entry.kind, entry: l.entry });
  }, []);

  const remove = useCallback(async (l: LedgerLine) => {
    const yes = await ask({
      title: `Delete this ${l.kind}?`,
      text: `“${lineTitle(l, accountName)}”, ${formatMoney(l.amount)} on ${shortDay(l.date)}. The balances change with it, and it cannot be undone.`,
      action: "Delete",
    });
    if (!yes) return;
    try {
      if (l.transfer) await deleteTransfer(l.transfer);
      else if (l.entry) await deleteMoneyEntry(l.entry);
      setDetail(null);
      say("Deleted");
    } catch {
      say("Could not delete", "Check the connection and try again.", true);
    }
  }, [ask, accountName, say]);

  const save = async (payload: SheetSave) => {
    let key: string;
    if (payload.type === "transfer") {
      const { input } = payload;
      let id = sheet?.transfer?.id;
      if (sheet?.transfer) await updateTransfer(sheet.transfer, input, uid, today);
      else id = await addTransfer(input, uid, today);
      key = `transfer#${id}`;
      rememberAccount("transfer", input.fromId);
      say(sheet?.transfer ? "Saved" : "Transferred", `${formatMoney(input.amount)} · ${accountName(input.fromId)} → ${accountName(input.toId)}`);
    } else {
      const { input } = payload;
      let id = sheet?.entry?.id;
      if (sheet?.entry) await updateMoneyEntry(sheet.entry, input, uid, today);
      else id = await addMoneyEntry(input, uid, today);
      key = `${input.kind}#${id}`;
      rememberAccount(input.kind, input.accountId ?? "");
      say(sheet?.entry ? "Saved" : input.kind === "income" ? "Income added" : "Expense added",
        `${formatMoney(input.amount)} · ${shortCategory(input.category)}${input.accountId ? ` · ${accountName(input.accountId)}` : ""}`);
    }
    setSheet(null);
    setFresh(key);
  };
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 2600);
    return () => clearTimeout(t);
  }, [fresh]);

  // ── Layout ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const page = useRef<HTMLDivElement>(null);
  const totalRef = useRef<HTMLParagraphElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const activity = useRef<HTMLElement>(null);
  const wide = useWide(page, TWO_COLUMNS);
  const { scrolled, past } = useScrolled(page, totalRef);
  useStayInView(rail, wide);

  // A frame later than the render: Safari puts the cursor in a new field just after it, which would stop a scroll already on its way.
  const showActivity = () => requestAnimationFrame(() => requestAnimationFrame(() => activity.current?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })));
  /** From the insights: this category's entries, and nothing else. */
  const pick = (k: MoneyKind, c: string) => {
    setKind(k); setCategory(c); setSearch(""); setSearching(false); setTab("activity");
    showActivity();
  };
  /** On a phone the field and what it finds go to the top, above the keyboard. */
  const startSearch = () => { setSearching(true); showActivity(); };

  const line = detail ? ledger.find((l) => l.key === detail) : undefined;
  const label = account ? account.name : noAccounts && !loading ? "Money left" : "Total money";
  const filtered = !!search.trim() || kind !== "all" || !!category;

  const hero = (
    <BalanceHero label={label} skin={account && skins.get(account.id)} value={heroValue} now={!noAccounts && !!bounds && bounds.to < today} points={points} change={change} totals={totals}
      moved={change === null ? 0 : Math.round((change - totals.net) * 100) / 100} span={span} today={today} loading={loading} chartNote={chartNote} viewOnly={!canEdit} totalRef={totalRef}
      period={<PeriodControl value={period} onChange={setPeriod} today={today} />} />
  );
  const setup = !loading && noAccounts && (
    <section className="mn-panel mn-setup">
      <span className="mn-setup-cards" aria-hidden="true"><i style={{ "--c1": "#1C763B", "--c2": "#125027" } as React.CSSProperties} /><i style={{ "--c1": "#BA440A", "--c2": "#8A2F06" } as React.CSSProperties} /></span>
      <h2 className="mn-h2">{canEdit ? "Set up your accounts" : "No accounts yet"}</h2>
      <p>{canEdit ? "DTS bank, Cash, a personal account. Type what each holds today, and every sale, salary and entry moves it from then on." : "The balances show here once an admin adds the accounts."}</p>
      {canEdit && <button type="button" className="mn-btn is-solid" onClick={() => manage()}>Add accounts</button>}
    </section>
  );
  const hint = needsBalances && (
    <div className="mn-panel mn-hint" data-test="set-balances-hint" role="status">
      <Wallet size={26} strokeWidth={1.9} aria-hidden="true" />
      <div><b>What does each account hold today?</b><p>Type it once. New sales and entries move the balance from then on; old history is left out.</p></div>
      <button type="button" className="mn-btn is-solid" onClick={() => manage(live[0]?.id)} data-test="set-balances">Set</button>
    </div>
  );
  const wallet = (loading || !noAccounts) && (
    <AccountWallet accounts={live} skins={skins} figures={figures} total={total} selected={account ? account.id : "all"} onSelect={setSelected} stacked={wide} loading={loading} onEdit={canEdit && !loading ? () => manage() : undefined} />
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
  const download = <DownloadButton onClick={exportCsv} disabled={loading || shown.length === 0} />;

  return (
    <div className="mn mn-page" ref={page}>
      <header className="mn-head" data-stuck={scrolled || undefined} data-past={past || undefined}>
        <div className="mn-head-titles">
          <h1 className="mn-h1">Income &amp; Expenses</h1>
          <p className="mn-head-mini mn-num" aria-hidden="true"><b>{loading ? "" : formatMoney(heroValue)}</b>{label}</p>
        </div>
        {canEdit && (
          <div className="mn-actions">
            <button type="button" className="mn-btn" onClick={() => add("transfer")} data-test="add-transfer" aria-label="Transfer" title="Transfer"><ArrowLeftRight size={16} strokeWidth={2.3} aria-hidden="true" /><span>Transfer</span></button>
            <button type="button" className="mn-btn" onClick={() => add("income")} data-test="add-income" aria-label="Add income"><Plus size={17} strokeWidth={2.6} aria-hidden="true" /> Income</button>
            <button type="button" className="mn-btn is-solid" onClick={() => add("expense")} data-test="add-expense" aria-label="Add expense"><Plus size={17} strokeWidth={2.6} aria-hidden="true" /> Expense</button>
          </div>
        )}
      </header>

      {blank ? <div className="mn-stack mn-first">{setup}</div> : wide ? (
        <div className="mn-cols">
          <div className="mn-stack">
            {setup}{hint}{hero}
            <section className="mn-activity" ref={activity} aria-label="Activity">
              <div className="mn-bar-row"><h2 className="mn-h2">Activity{account && <small>{account.name}</small>}</h2>{download}</div>
              {list}
            </section>
          </div>
          <div className="mn-stack mn-rail" ref={rail}>{wallet}{insights}</div>
        </div>
      ) : (
        <div className="mn-stack">
          {setup}{hero}{hint}{wallet}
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
          <EntrySheet key="detail" line={line} accountId={account?.id} skins={skins} nameOfAccount={accountName} nameOfUser={userName} canEdit={canEdit} onEdit={() => edit(line)} onDelete={() => remove(line)} onClose={() => setDetail(null)} />
        )}
        {canEdit && sheet && (
          <AddMoneySheet key={`add-${sheet.id}`} mode={sheet.mode} entry={sheet.entry} transfer={sheet.transfer} accounts={live} skins={skins} balances={balances} loading={loading} today={today} categories={categories} defaultAccountId={defaultAccountId}
            onManageAccounts={() => { setSheet(null); manage(); }} onClose={() => setSheet(null)} onSave={save} />
        )}
        {canEdit && managing && (
          <AccountsSheet key={`accounts-${managing.id}`} accounts={sortAccounts(accounts)} balances={balances} startEditId={managing.editId} today={today} onClose={() => setManaging(null)}
            onSave={async (input, existing) => {
              if (!existing) return addAccount(input, uid, today, accounts);
              await updateAccount(existing, input, uid, today, accounts);
              return existing.id;
            }}
            onArchive={async (a, archived) => {
              try { await setAccountArchived(a, archived); }
              catch { say("Could not change the account", "Check the connection and try again.", true); }
            }} />
        )}
      </AnimatePresence>
      <MoneyAlert question={question} />
    </div>
  );
}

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
