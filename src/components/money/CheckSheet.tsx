import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, CircleAlert, FileText, LoaderCircle, Plus } from "lucide-react";
import type { SheetMode, SheetStart } from "@/components/money/AddMoneySheet";
import MoneySheet from "@/components/money/MoneySheet";
import { lineTitle, lineWhat, type NameOf } from "@/components/money/lineWords";
import { AccountBadge, AmountField, CategoryTile, DateField, Rupees, Segmented } from "@/components/money/parts";
import { feel, readyFeel } from "@/components/money/feel";
import { shortDay } from "@/components/money/screen";
import type { AccountSkin } from "@/components/money/accountStyle";
import type { StatementProblem } from "@/services/statementFile";
import { bankGuess, bankName, type BankStatement } from "@/utils/bankStatement";
import { formatMoney } from "@/utils/formatters";
import { MAX_BALANCE, type BalanceCheck, type LedgerLine, type MoneyAccount } from "@/utils/moneyAccounts";
import { checkState, checksDue, heldOn, lastMonthEnd, matchStatement, whyApart, type MissingLine, type Reason } from "@/utils/moneyCheck";

/**
 * Does the app hold what the bank holds? (2026-12-22, the owner: once a month, so a missed entry is found.)
 *
 * Choose the account; type what the bank app shows (or count the cash), or open the bank's statement; see whether the two agree. When
 * they do not, the sheet says where the difference most likely is, and every answer is one tap: the missing entry opens filled in,
 * the doubtful one opens to be corrected, and then this sheet comes back with the difference worked out again (`utils/moneyCheck`).
 *
 * The app's own figure is shown only after the balance was typed: seen first, it would be copied, and nothing would be checked.
 */

/** A check under way. The page keeps it: it waits while an entry is added or corrected from it. */
export interface CheckDraft {
  /** A new one each time the sheet comes up. */
  id: number;
  step: "pick" | "ask" | "result";
  accountId: string;
  /** `yyyy-MM-dd`: today = as it is now, an earlier day = at its end. */
  day: string;
  typed: string;
  statement?: BankStatement;
}

/** A client's balance that is still to come, to recognise a payment by its amount. */
export interface Owed { client: string; amount: number }

const PROBLEMS: Record<Exclude<StatementProblem, "password" | "wrong-password">, string> = {
  scan: "This PDF is a picture, so its lines cannot be read. Download the statement from the bank's app or website, or type the balance.",
  unread: "No list of payments was found in this file. Choose the account statement (PDF, Excel or CSV), or type the balance.",
  "locked-sheet": "This Excel file has a password. Choose the PDF instead, or save a copy without the password.",
  big: "This file is too long. Download a shorter period.",
  offline: "The reader could not be loaded. Check the connection and try again. Still the same? Close the app and open it again.",
};
const FILES = ".pdf,.xls,.xlsx,.csv,.txt,.tsv,application/pdf,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** A first statement can hold a hundred lines nobody has entered yet. */
const FIRST_LINES = 25;

const paise = (n: number) => Math.round(n * 100);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function CheckSheet({ draft, onChange, accounts, skins, ledger, awaiting, owed, today, nameOfAccount, onSave, onAdd, onOpen, onStartFrom, onClose }: {
  draft: CheckDraft;
  onChange: (part: Partial<CheckDraft>) => void;
  /** Live (not archived) accounts, in display order. */
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  ledger: LedgerLine[];
  /** Payments of sales that wait for approval. */
  awaiting: LedgerLine[];
  owed: Owed[];
  today: string;
  nameOfAccount: NameOf;
  onSave: (account: MoneyAccount, check: Pick<BalanceCheck, "date" | "balance" | "app">) => Promise<void>;
  onAdd: (mode: SheetMode, start: SheetStart) => void;
  onOpen: (line: LedgerLine) => void;
  /** Corrects what the account started from. It says so itself when that could not be done. */
  onStartFrom: (account: MoneyAccount, opening: number) => Promise<void>;
  onClose: () => void;
}) {
  const account = accounts.find((a) => a.id === draft.accountId);
  const step = account ? draft.step : "pick";
  const cash = account?.kind === "cash";
  const { statement } = draft;

  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  /** The file that asks for a password. It is never kept anywhere else. */
  const [locked, setLocked] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const [starting, setStarting] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // It comes in with the sheet; after that each step slides, forward from the right and back from the left.
  const from = useRef<"left" | "right" | undefined>(undefined);
  useEffect(() => setError(null), [draft.typed, draft.day]);
  // On a computer only, like the sheet itself: a phone's keyboard would cover what is written above the field.
  useEffect(() => {
    if (step === "ask" && window.matchMedia?.("(min-width: 640px)").matches) (locked ? passwordRef : amountRef).current?.focus();
  }, [step, locked]);

  const go = (part: Partial<CheckDraft>, side: "left" | "right" = "right") => { from.current = side; setError(null); setLocked(null); setPassword(""); onChange(part); };
  // Not while a statement is read: it belongs to this account, and would come up on the one chosen meanwhile.
  const back = reading ? undefined : step === "result" ? () => go({ step: "ask", statement: undefined }, "left")
    : locked ? () => { setLocked(null); setPassword(""); setError(null); }
      : step === "ask" && accounts.length > 1 ? () => go({ step: "pick" }, "left") : undefined;

  /** What was compared last, worked out again whenever the book changes. */
  const compared = useMemo(() => {
    if (!account || step !== "result") return null;
    const found = statement && matchStatement({ account, ledger, awaiting, statement, today });
    const day = found ? found.to : draft.day;
    const bank = statement ? statement.closing : Number(draft.typed), app = heldOn(account, ledger, day);
    return { found, day, bank, app, off: bank === undefined || app === null ? null : (paise(bank) - paise(app)) / 100 };
  }, [account, step, statement, ledger, awaiting, today, draft.day, draft.typed]);

  const save = (to: MoneyAccount, date: string, balance: number) => {
    setUnsaved(false);
    const app = heldOn(to, ledger, date);
    onSave(to, { date, balance, ...(app === null ? {} : { app }) }).catch(() => setUnsaved(true));
  };
  // Put right the same day: from then on that check is judged by this moment (`checkState`), not by what is entered after it.
  const agree = compared?.off === 0 && compared.day === today ? compared.bank : undefined;
  const stored = account?.checks?.find((c) => c.date === today);
  useEffect(() => {
    if (account && agree !== undefined && stored && stored.balance === agree && stored.app !== agree) save(account, today, agree);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agree, stored]);

  const compare = () => {
    if (!account) return;
    readyFeel("agrees");
    const balance = Number(draft.typed);
    if (!/\d/.test(draft.typed)) { setError(cash ? "Type how much cash there is." : "Type the balance the bank shows."); return; }
    if (Math.abs(balance) > MAX_BALANCE) { setError("That balance looks too large. Check the zeros."); return; }
    if (heldOn(account, ledger, draft.day) === null) { setError(`The balance of ${account.name} was typed on ${shortDay(account.openingDate)}. Choose that day or a later one.`); return; }
    go({ step: "result", statement: undefined });
    save(account, draft.day, balance);
  };

  const read = async (file: File | undefined | null, key?: string) => {
    if (!file || !account || reading) return;
    readyFeel("agrees");
    setReading(true); setError(null);
    try {
      const { openStatement } = await import("@/services/statementFile");
      const opened = await openStatement(file, key);
      // The last day that is compared: a statement "to 31 Dec" taken on the 15th says nothing after its last line.
      const { to } = matchStatement({ account, ledger, awaiting, statement: opened, today });
      if (to < account.openingDate) {
        setLocked(null);
        setError(`This statement ends on ${shortDay(to)}, and the balance of ${account.name} was typed on ${shortDay(account.openingDate)}. Choose one that goes past that day.`);
        return;
      }
      go({ step: "result", accountId: account.id, statement: opened });
      if (opened.closing !== undefined) save(account, to, opened.closing);
    } catch (e) {
      const problem = (e as { problem?: StatementProblem }).problem ?? "offline";
      if (problem === "password" || problem === "wrong-password") {
        from.current = "right";
        // Also when it was chosen from the result: the password is asked on the step before it.
        if (step !== "ask") onChange({ step: "ask" });
        setLocked(file);
        setError(problem === "wrong-password" ? "That password did not open it. Try again." : null);
      } else {
        setLocked(null);
        setError(PROBLEMS[problem]);
      }
    } finally {
      setReading(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step !== "ask" || reading) return;
    if (locked) { if (password) void read(locked, password); else setError("Type the password of the file."); } else compare();
  };

  const missing = compared?.off && !statement ? Math.abs(compared.off) : 0;
  const waiting = checksDue(accounts, today);
  /** The next account nobody has looked at yet, so a round over all of them is one tap each. */
  const next = accounts.find((a) => a.id !== account?.id && a.kind !== "personal" && !a.checks?.some((c) => c.date >= (waiting.day > a.openingDate ? waiting.day : a.openingDate)));
  const settled = compared?.off === 0 && !compared.found?.missing.length && !compared.found?.extra.length;
  /** To the rupee: the bell, also when the last missing entry was just put in from here. */
  useEffect(() => { if (settled) feel("agrees"); }, [settled]);

  return (
    <MoneySheet title={account && step !== "pick" ? `Check ${account.name}` : "Check the balances"} onClose={onClose} onBack={back} locked={starting} onSubmit={submit} focusRef={amountRef}
      onDrop={step === "ask" && !cash ? (e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); } : undefined}
      footer={step === "ask" ? (
        <>
          {error && <p className="mn-error" role="alert" data-test="check-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
          <button type="submit" className="mn-btn is-big is-solid" disabled={reading} data-test="check-compare">
            {reading && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}{reading ? "Reading the statement…" : locked ? "Open" : "Compare"}
          </button>
        </>
      ) : step === "result" && account ? (
        missing && compared ? (
          <button type="button" className="mn-btn is-big is-solid" data-test="check-add"
            onClick={() => onAdd(compared.off! < 0 ? "expense" : "income", {
              amount: missing, date: compared.day, accountId: account.id,
              ...(cash ? { description: "Cash count difference", category: compared.off! < 0 ? "Miscellaneous" : "Other income" } : {}),
            })}>
            <Plus size={18} strokeWidth={2.6} aria-hidden="true" /> Add the missing {formatMoney(missing)}
          </button>
        ) : settled && next ? (
          <div className="mn-two">
            <button type="button" className="mn-btn is-big" onClick={onClose} data-test="check-done">Done</button>
            <button type="button" className="mn-btn is-big is-solid" onClick={() => go({ step: "ask", accountId: next.id, typed: "", statement: undefined })} data-test="check-next"><span className="mn-cut">Check {next.name}</span></button>
          </div>
        ) : <button type="button" className="mn-btn is-big is-solid" onClick={onClose} data-test="check-done">Done</button>
      ) : undefined}>
      <input ref={fileRef} type="file" accept={FILES} hidden data-test="statement-file" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void read(file); }} />

      {step === "pick" || !account ? (
        <div className="mn-step" data-from={from.current} key="pick">
          <p className="mn-tip is-lead">Once a month, see that each account really holds what the app says. A missed entry shows up at once.</p>
          <div className="mn-block mn-group">
            {accounts.map((a) => (
              <button type="button" key={a.id} className="mn-acct" onClick={() => go({ step: "ask", accountId: a.id, typed: "", statement: undefined })} data-test={`check-${a.name}`}>
                <AccountBadge kind={a.kind} skin={skins.get(a.id)} />
                <div><b><span className="mn-cut">{a.name}</span></b><Status account={a} ledger={ledger} /></div>
                <ChevronRight size={16} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ) : step === "ask" && locked ? (
        <div className="mn-step" data-from={from.current} key="locked">
          <p className="mn-tip is-lead">The bank locked this statement with a password. The email it came with says what it is, often a part of the name and the birth date.</p>
          <div className="mn-block mn-group">
            <label className="mn-field"><span>Password</span><input ref={passwordRef} type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} autoComplete="off" aria-label="Password of the statement" data-test="statement-password" /></label>
          </div>
          <p className="mn-tip">It opens the file on this device and is not kept.</p>
        </div>
      ) : step === "ask" ? (
        <Ask key="ask" side={from.current} account={account} draft={draft} onChange={onChange} today={today} ledger={ledger} amountRef={amountRef} reading={reading} onPickFile={cash ? undefined : () => fileRef.current?.click()} />
      ) : compared && (
        <div className="mn-step" data-from={from.current} key="result" data-test="check-result">
          {compared.found
            ? <StatementVerdict account={account} compared={compared} total={compared.found.found + compared.found.missing.length} />
            : <Verdict account={account} day={compared.day} today={today} bank={compared.bank ?? 0} app={compared.app ?? 0} off={compared.off ?? 0} />}
          {unsaved && <p className="mn-tip" data-warn role="alert">This check could not be saved. Check the connection and compare again.</p>}

          {!statement && !!compared.off && (
            <Reasons reasons={whyApart({ account, accounts, ledger, awaiting, check: { date: compared.day, balance: compared.bank ?? 0 } })} account={account} off={compared.off} day={compared.day} nameOfAccount={nameOfAccount} busy={starting}
              onAdd={onAdd} onOpen={onOpen} onStartFrom={async (opening) => { setStarting(true); await onStartFrom(account, opening); setStarting(false); }} />
          )}
          {!statement && !!compared.off && !cash && (
            <div className="mn-block">
              <button type="button" className="mn-shot" onClick={() => fileRef.current?.click()} disabled={reading} data-test="check-statement">
                {reading ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <FileText size={17} strokeWidth={2.3} aria-hidden="true" />} {reading ? "Reading the statement…" : "Find it with the bank statement"}
              </button>
              {error && <p className="mn-error is-inline" role="alert" data-test="check-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error}</span></p>}
            </div>
          )}

          {statement && compared.found && (
            <Findings account={account} accounts={accounts} statement={statement} found={compared.found} owed={owed} nameOfAccount={nameOfAccount} busy={starting} onAdd={onAdd} onOpen={onOpen}
              onStartFrom={async (opening) => { setStarting(true); await onStartFrom(account, opening); setStarting(false); }} />
          )}
        </div>
      )}
    </MoneySheet>
  );
}

/** How the last check of an account stands today. */
export function Status({ account, ledger }: { account: MoneyAccount; ledger: LedgerLine[] }) {
  const state = checkState(account, ledger);
  if (!state) return <small>Not checked yet</small>;
  return state.off === 0
    ? <small data-good>Matched on {shortDay(state.check.date)}</small>
    : <small data-warn><span className="mn-num">{formatMoney(Math.abs(state.off))}</span> different on {shortDay(state.check.date)}</small>;
}

function Ask({ side, account, draft, onChange, today, ledger, amountRef, reading, onPickFile }: {
  side: "left" | "right" | undefined; account: MoneyAccount; draft: CheckDraft; onChange: (part: Partial<CheckDraft>) => void; today: string; ledger: LedgerLine[];
  amountRef: React.RefObject<HTMLInputElement>; reading: boolean;
  /** Absent for cash: nobody prints a statement of it. */
  onPickFile?: () => void;
}) {
  const last = checkState(account, ledger);
  const monthEnd = lastMonthEnd(today);
  const days = [{ key: today, label: "Now" }, ...(account.openingDate <= monthEnd ? [{ key: monthEnd, label: shortDay(monthEnd) }] : [])];
  const picked = !days.some((d) => d.key === draft.day);
  return (
    <div className="mn-step" data-from={side}>
      <p className="mn-tip is-lead">{onPickFile ? "Open the bank's app and type the balance it shows." : "Count the cash and type how much there is."} Then see if this app says the same.</p>
      <AmountField value={draft.typed} onChange={(typed) => onChange({ typed })} label={onPickFile ? "Balance the bank shows" : "Cash counted"} inputRef={amountRef} test="check-amount" allowMinus={!!onPickFile} />
      {onPickFile && (
        <>
          <button type="button" className="mn-shot" onClick={onPickFile} disabled={reading} data-test="check-statement"><FileText size={17} strokeWidth={2.3} aria-hidden="true" /> Use the bank statement</button>
          <p className="mn-tip is-mid">PDF, Excel or CSV. It finds each missing entry, and it is read on this device only.</p>
        </>
      )}
      <div className="mn-block">
        <p className="mn-cap">Balance of</p>
        <Segmented label="Balance of" value={draft.day} onChange={(day) => onChange({ day })} options={days} extraOn={picked}>
          <DateField className="mn-seg-item" on={picked} value={draft.day} min={account.openingDate} max={today} label="Pick a date" onChange={(day) => onChange({ day })}>{picked ? shortDay(draft.day) : "Other day"}</DateField>
        </Segmented>
        {draft.day !== today && <p className="mn-tip">What it held at the end of {shortDay(draft.day)}, after the last payment of that day.</p>}
        {last && <p className="mn-tip">Last checked for {shortDay(last.check.date)}{last.check.byName ? ` by ${last.check.byName}` : ""}: {last.off === 0 ? "it matched." : `${formatMoney(Math.abs(last.off))} different.`}</p>}
      </div>
    </div>
  );
}

/** It agrees to the rupee: a small shower of paper, once. */
const Tick = () => (
  <span className="mn-tick" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--n": i } as React.CSSProperties} />)}<svg viewBox="0 0 64 64" width="64" height="64"><path d="M19 33.5 28.5 43 46 22.5" pathLength={1} /></svg></span>
);

function Verdict({ account, day, today, bank, app, off }: { account: MoneyAccount; day: string; today: string; bank: number; app: number; off: number }) {
  const cash = account.kind === "cash", more = off > 0;
  const when = day === today ? "now" : `at the end of ${shortDay(day)}`;
  if (!off) {
    return (
      <div className="mn-verdict" role="status" data-test="check-verdict">
        <Tick />
        <h3>It matches</h3>
        <p>{cash ? "The cash and the app" : "The bank and the app"} both say <b className="mn-num">{formatMoney(bank)}</b> {when}.</p>
      </div>
    );
  }
  return (
    <>
      <div className="mn-verdict" role="status" data-test="check-verdict">
        <h3><span className="mn-num">{formatMoney(Math.abs(off))}</span> {cash ? (more ? "more cash" : "less cash") : more ? "more in the bank" : "less in the bank"}</h3>
        <p>{more ? "Something that came in is not in the app yet." : "Something that was paid is not in the app yet."}</p>
      </div>
      <dl className="mn-group mn-facts">
        <div className="mn-fact"><dt>{cash ? "You counted" : "The bank has"}</dt><dd className="mn-num">{formatMoney(bank)}</dd></div>
        <div className="mn-fact"><dt>The app has</dt><dd className="mn-num">{formatMoney(app)}</dd></div>
        <div className="mn-fact"><dt>Balance of</dt><dd>{day === today ? "Now" : `End of ${shortDay(day)}`}</dd></div>
      </dl>
    </>
  );
}

function StatementVerdict({ account, compared, total }: { account: MoneyAccount; compared: { found?: ReturnType<typeof matchStatement>; bank?: number; app: number | null; off: number | null }; total: number }) {
  const { found, bank, app, off } = compared;
  const open = found!.missing.length + found!.extra.length;
  const span = found!.from === found!.to ? shortDay(found!.to) : `${shortDay(found!.from)} – ${shortDay(found!.to)}`;
  // Without a balance on the statement, only lines that were found say that it matches.
  const good = open === 0 && (off === 0 || (off === null && total > 0));
  return (
    <>
      <div className="mn-verdict" role="status" data-test="check-verdict">
        {good && <Tick />}
        <h3>{good ? "Everything matches" : off === null && open === 0 ? "Nothing to compare" : off === 0 ? "The balance matches" : open > 0 ? `${plural(open, "line")} to look at` : <><span className="mn-num">{formatMoney(Math.abs(off ?? 0))}</span> {off! > 0 ? "more in the bank" : "less in the bank"}</>}</h3>
        <p>{good && total > 0 ? `All ${plural(total, "line")} of the statement are in the app` : total > 0 ? `${found!.found} of ${plural(total, "line")} of the statement are in the app` : "The statement has no payments in these days"}, {span}.</p>
      </div>
      {bank !== undefined && app !== null && (
        <dl className="mn-group mn-facts">
          <div className="mn-fact"><dt>{account.name} in the bank</dt><dd className="mn-num">{formatMoney(bank)}</dd></div>
          <div className="mn-fact"><dt>In the app</dt><dd className="mn-num">{formatMoney(app)}</dd></div>
        </dl>
      )}
    </>
  );
}

/** One thing to look at or to put right. The whole row is the button; without an answer to give it is only told. */
function Row({ icon, title, text, value, go, onClick, disabled, test }: {
  icon: React.ReactNode; title: React.ReactNode; text: React.ReactNode; value?: number; go?: string; onClick?: () => void; disabled?: boolean; test?: string;
}) {
  const inside = (
    <>
      {icon}
      <div><b><span>{title}</span></b><small>{text}</small></div>
      {value !== undefined && <span className="mn-find-val"><span className="mn-num" data-in={value > 0 || undefined}><Rupees value={value} plus /></span>{go && <small>{go}</small>}</span>}
      {onClick && !go && <ChevronRight size={16} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />}
    </>
  );
  return onClick
    ? <button type="button" className="mn-acct mn-find" onClick={onClick} disabled={disabled} data-test={test}>{inside}</button>
    : <div className="mn-acct mn-find" data-test={test}>{inside}</div>;
}
const Way = ({ inward }: { inward: boolean }) => <i className="mn-way" data-in={inward || undefined} aria-hidden="true">{inward ? <ArrowDown size={16} strokeWidth={2.8} /> : <ArrowUp size={16} strokeWidth={2.8} />}</i>;

function Reasons({ reasons, account, off, day, nameOfAccount, busy, onAdd, onOpen, onStartFrom }: {
  reasons: Reason[]; account: MoneyAccount; off: number; day: string; nameOfAccount: NameOf; busy: boolean;
  onAdd: (mode: SheetMode, start: SheetStart) => void; onOpen: (line: LedgerLine) => void; onStartFrom: (opening: number) => Promise<void>;
}) {
  if (reasons.length === 0) return null;
  const say = (r: Reason): { title: string; text: string; onClick?: () => void } => {
    const { line } = r, what = line ? `${lineTitle(line, nameOfAccount)}, ${formatMoney(line.amount)} on ${shortDay(line.date)}` : "";
    const look = line && (() => onOpen(line));
    switch (r.kind) {
      case "start": return { title: `Start from ${formatMoney(r.opening!)} instead`, text: `The balance typed for ${shortDay(account.openingDate)} already held that day's entries.`, onClick: () => void onStartFrom(r.opening!) };
      case "awaiting": return { title: "A sale waits for approval", text: `${what}. It comes in by itself once it is approved.` };
      case "transfer": return {
        title: off < 0 ? `A transfer to ${r.other!.name}?` : `A transfer from ${r.other!.name}?`, text: `${r.other!.name} is different by the same amount, the other way round. Tap to add it.`,
        onClick: () => onAdd("transfer", { amount: Math.abs(off), date: day, accountId: off < 0 ? account.id : r.other!.id, toId: off < 0 ? r.other!.id : account.id }),
      };
      case "twice": return { title: "Entered two times?", text: what, onClick: look };
      case "side": return { title: line!.kind === "income" ? "Entered as income. Was it paid out?" : "Entered as an expense. Did it come in?", text: what, onClick: look };
      case "elsewhere": return { title: line!.kind === "transfer" ? "Did this transfer touch this account?" : `It is in ${nameOfAccount(line!.accountId)}`, text: what, onClick: look };
      case "later": return { title: "Dated after that day", text: what, onClick: look };
      default: return { title: "One entry is for exactly this amount", text: what, onClick: look };
    }
  };
  return (
    <div className="mn-block" data-test="check-reasons">
      <p className="mn-cap">Where it may come from</p>
      <div className="mn-group">
        {reasons.map((r) => (
          <Row key={r.kind} test={`why-${r.kind}`} disabled={busy} {...say(r)}
            icon={r.line ? <CategoryTile category={r.line.category} size="small" /> : r.other ? <CategoryTile category="Transfer" size="small" /> : <i className="mn-way" aria-hidden="true"><Plus size={16} strokeWidth={2.8} /></i>} />
        ))}
      </div>
    </div>
  );
}

function Findings({ account, accounts, statement, found, owed, nameOfAccount, busy, onAdd, onOpen, onStartFrom }: {
  account: MoneyAccount; accounts: MoneyAccount[]; statement: BankStatement; found: ReturnType<typeof matchStatement>; owed: Owed[]; nameOfAccount: NameOf; busy: boolean;
  onAdd: (mode: SheetMode, start: SheetStart) => void; onOpen: (line: LedgerLine) => void; onStartFrom: (opening: number) => Promise<void>;
}) {
  const [all, setAll] = useState(false);
  const missing = all ? found.missing : found.missing.slice(0, FIRST_LINES);
  const cashBox = accounts.find((a) => a.kind === "cash" && a.id !== account.id)?.id;

  const add = ({ bank }: MissingLine) => {
    const out = bank.amount < 0, amount = Math.abs(bank.amount), guess = bankGuess(bank.text, out);
    if (guess.mode === "transfer" && accounts.length > 1) {
      onAdd("transfer", { amount, date: bank.date, accountId: out ? account.id : cashBox, toId: out ? cashBox : account.id });
      return;
    }
    const client = out ? undefined : owed.find((o) => paise(o.amount) === paise(amount))?.client;
    onAdd(out ? "expense" : "income", {
      amount, date: bank.date, accountId: account.id, category: guess.category, party: bankName(bank.text).slice(0, 100),
      note: out || guess.category ? undefined
        : client ? `${client} still owes exactly this. If it is that payment, the salesperson records it on the sale, and it comes in by itself.`
          : "Did a client pay this? Then do not add it here: the salesperson records the sale, and it comes in by itself.",
    });
  };
  const line = (l: LedgerLine) => {
    const what = lineWhat(l, nameOfAccount), out = l.kind === "expense" || (l.kind === "transfer" && l.accountId === account.id);
    return <Row key={l.key} test="check-line" icon={<CategoryTile category={l.kind === "transfer" ? "Transfer" : l.category} size="small" />} title={lineTitle(l, nameOfAccount)} text={`${shortDay(l.date)}${what ? ` · ${what}` : ""}`} value={out ? -l.amount : l.amount} onClick={() => onOpen(l)} />;
  };

  return (
    <>
      {statement.gaps > 0 && <p className="mn-tip" data-warn>{plural(statement.gaps, "place")} in this file could not be read, so this list may not be complete.</p>}

      {found.opening !== undefined && (
        <div className="mn-block mn-group">
          <Row test="why-start" disabled={busy} icon={<i className="mn-way" aria-hidden="true"><Plus size={16} strokeWidth={2.8} /></i>} title={`Start from ${formatMoney(found.opening)} instead`}
            text={`The bank held this as ${shortDay(account.openingDate)} began, and the balance typed that day does not go with it.`} onClick={() => void onStartFrom(found.opening!)} />
        </div>
      )}

      {found.missing.length > 0 && (
        <div className="mn-block" data-test="check-missing">
          <p className="mn-cap">In the bank, not in the app<span>{found.missing.length}</span></p>
          <div className="mn-group">
            {missing.map((m, i) => {
              const { bank, elsewhere } = m, here = elsewhere ? nameOfAccount(elsewhere.accountId) : "";
              return (
                <Row key={`${bank.date}#${bank.amount}#${i}`} test="missing-line" icon={<Way inward={bank.amount > 0} />} value={bank.amount} title={bankName(bank.text) || (bank.amount > 0 ? "Money in" : "Money out")}
                  text={m.awaiting ? `${shortDay(bank.date)} · A sale that waits for approval. It comes in by itself.` : elsewhere ? `${shortDay(bank.date)} · The app has it in ${here}` : `${shortDay(bank.date)} · ${bank.text}`}
                  go={m.awaiting ? undefined : elsewhere ? "Look" : "Add"} onClick={m.awaiting ? undefined : elsewhere ? () => onOpen(elsewhere) : () => add(m)} />
              );
            })}
            {!all && found.missing.length > FIRST_LINES && <button type="button" className="mn-acct is-add" onClick={() => setAll(true)}>Show all {found.missing.length}</button>}
          </div>
        </div>
      )}

      {found.extra.length > 0 && (
        <div className="mn-block" data-test="check-extra">
          <p className="mn-cap">In the app, not in the bank<span>{found.extra.length}</span></p>
          <div className="mn-group">{found.extra.map(line)}</div>
          <p className="mn-tip">Typed two times, a wrong amount, or paid from another account? Tap to correct it.</p>
        </div>
      )}

      {found.late.length > 0 && (
        <div className="mn-block" data-test="check-late">
          <p className="mn-cap">The app dates these after {shortDay(found.to)}<span>{found.late.length}</span></p>
          <div className="mn-group">{found.late.map(line)}</div>
        </div>
      )}

      {found.before !== 0 && (
        <p className="mn-tip" data-test="check-before">
          <b className="mn-num">{formatMoney(Math.abs(found.before))}</b> {found.from > account.openingDate ? `was different already before ${shortDay(found.from)}. The statement of the days before shows why.` : "is still different, without a line that explains it."}
        </p>
      )}
    </>
  );
}
