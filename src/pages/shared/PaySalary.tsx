import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  BadgeCheck, Check, ChevronLeft, ChevronRight, Copy, FileUp, IndianRupee, Loader2, QrCode, Search, Smartphone, Undo2, Wallet,
} from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useFirestoreCollection } from "@/hooks/useFirestore";
import { useMonthPayroll } from "@/hooks/useMonthPayroll";
import { useSalesMemberPay } from "@/hooks/useSalesMemberPay";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { formatCurrency } from "@/utils/formatters";
import { isActiveUser } from "@/utils/roleHelpers";
import { EMPLOYMENT_LABELS, employmentOf, type EmploymentType } from "@/services/employment";
import { importSheetAccounts, payoutMethodOf } from "@/services/payroll";
import { earlyPayDays, isLinePaid, markSalaryPaid, undoSalaryPayment, type PaySalaryInput } from "@/services/payrollRun";
import {
  currentPayMonth, earlyPayWarning, payMonthsBetween, payPeriodLabel, salaryMonthDue, shiftPayMonth,
} from "@/utils/payrollEngine";
import {
  bankAccountOf, buildUpiLink, matchSheetRow, parseBankSheet, phonePeNumberOf, sheetAccounts, upiAccountOf, upiIdOf,
  type SheetBankRow,
} from "@/utils/salaryPayout";
import type { AppUser } from "@/types";
import type { EmployeeBank, PayrollLine, SalaryComputation } from "@/types/payroll";
import { cn } from "@/lib/utils";

/**
 * Pay Salary (owner, 2026-12-10) — the one screen to send salaries, for the tech admin and the sales admin.
 *
 * Choose the Tech team (then Full-time / Part-time) or the Sales team; each person shows what to pay this
 * period (Payroll's own figure — `useMonthPayroll` / `useSalesMemberPay`, never a second calculation), their
 * bank account and PhonePe number with Copy buttons, a Pay button that opens the phone's UPI app with the
 * amount filled in (a QR of the same link on a laptop — `utils/salaryPayout`), and Mark paid, which writes the
 * SAME payment record Payroll writes (`payrollRun.markSalaryPaid`): the member gets "Salary Paid" and their
 * salary page shows it paid. Payroll stays the place for deductions, comp-off, receipts and payslips.
 */

type Team = "tech" | "sales";
type EmpFilter = "all" | EmploymentType;

interface PayItem {
  member: AppUser;
  amount: number;
  salary?: number;
  incentive?: number;
  incentiveWithheld?: boolean;
  /** Sales only: why the figures are what they are (owner, 2026-12-10: "salary plus incentives correct ga ledhu"). */
  why?: { salesBase: number; rate: number; periodTarget: number; shortfall: number; monthlySalary: number; absentDays: number };
  computation: SalaryComputation;
  line: PayrollLine | null;
  bank: EmployeeBank | null;
  input: (earlyPayConfirmed: boolean) => PaySalaryInput;
}

const isPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function CopyValue({ label, value, mono = true }: { label: string; value: string | null | undefined; mono?: boolean }) {
  const { toast } = useToast();
  const [done, setDone] = useState(false);
  if (!value) {
    return (
      <div className="flex items-center justify-between gap-2 py-1.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xs text-muted-foreground italic">Not added</span>
      </div>
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast({ title: "Could not copy", description: value, variant: "destructive" });
    }
  };
  return (
    <div className="flex items-center justify-between gap-2 py-1.5" data-test={`copy-${label}`}>
      <span className="text-xs text-muted-foreground shrink-0">{label}</span>
      <button type="button" onClick={copy} title={`Copy ${label}`}
        className="flex items-center gap-1.5 min-w-0 min-h-[32px] rounded-md px-2 hover:bg-accent text-right">
        <span className={cn("text-sm text-foreground truncate select-all", mono && "font-mono tabular-nums")}>{value}</span>
        {done ? <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
      </button>
    </div>
  );
}

/** The amount, big; a tap copies the plain number (no ₹ or commas) to paste into PhonePe / net banking. */
function AmountCopy({ amount }: { amount: number }) {
  const [done, setDone] = useState(false);
  const value = String(Math.round(amount));
  return (
    <button type="button" data-test="amount-copy" title="Copy amount"
      onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => undefined)}
      className="flex items-center gap-2 text-2xl font-bold text-foreground tabular-nums rounded-md hover:bg-accent px-1 -mx-1">
      <span className="flex items-center"><IndianRupee className="w-5 h-5" />{Math.round(amount).toLocaleString("en-IN")}</span>
      {done ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-muted-foreground" />}
    </button>
  );
}

export default function PaySalary() {
  const user = useAuthStore(s => s.user);
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const { data: allUsers, loading: usersLoading } = useFirestoreCollection<AppUser>("users");

  const [team, setTeam] = useState<Team>(user?.role === "sales_admin" ? "sales" : "tech");
  const [emp, setEmp] = useState<EmpFilter>("all");
  const [search, setSearch] = useState("");
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [qrFor, setQrFor] = useState<{ uid: string; src: string; link: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [monthOffset, setMonthOffset] = useState(0);
  const dueMonth = salaryMonthDue();
  const maxOffset = Math.max(0, payMonthsBetween(dueMonth, currentPayMonth()));
  const month = shiftPayMonth(dueMonth, monthOffset);
  const monthLabel = payPeriodLabel(month);

  const techMembers = useMemo(
    () => allUsers.filter(u => u.role === "tech_member" && isActiveUser(u) && !u.externalCreator),
    [allUsers],
  );
  const salesMembers = useMemo(() => allUsers.filter(u => u.role === "sales_member" && isActiveUser(u)), [allUsers]);

  // Only the team on screen is listened to — the other hook gets no members and reads nothing per person.
  const tech = useMonthPayroll(team === "tech" ? techMembers : [], month);
  const sales = useSalesMemberPay(team === "sales" ? salesMembers : [], month);
  const state = team === "tech" ? tech : sales;

  const items: PayItem[] = useMemo(() => {
    if (team === "tech") {
      return tech.rows.map(r => ({
        member: r.member, amount: r.netSalary, computation: r.computation, line: r.line, bank: r.bank,
        input: (early: boolean) => ({ month, member: r.member, netSalary: r.netSalary, computation: r.computation, earlyPayConfirmed: early }),
      }));
    }
    return sales.rows.map(r => ({
      member: r.member, amount: r.totalEarnings, salary: r.salaryPayable, incentive: r.commission,
      incentiveWithheld: r.incentiveWithheld, computation: r.computation,
      why: {
        salesBase: r.salesBase, rate: r.rate, periodTarget: r.periodTarget, shortfall: r.shortfall,
        monthlySalary: r.computation.monthlySalary, absentDays: r.computation.absentDays,
      }, line: r.line, bank: r.bank,
      // The same record Sales Payroll writes (its `payInput`), so the payslip itemises the incentive.
      input: (early: boolean) => ({
        month, member: r.member, netSalary: r.totalEarnings, computation: r.computation, earlyPayConfirmed: early,
        incentive: {
          salesBase: r.salesBase, rate: r.rate, amount: r.commission, withheld: r.incentiveWithheld,
          ...(r.settledKeys.length > 0 ? { settledBase: r.settledBase, settledKeys: r.settledKeys } : {}),
        },
      }),
    }));
  }, [team, tech.rows, sales.rows, month]);

  const empCounts = useMemo(() => {
    const c = { all: items.length, full_time: 0, part_time: 0 };
    for (const i of items) c[employmentOf(i.member.employmentType)] += 1;
    return c;
  }, [items]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter(i => team === "sales" || emp === "all" || employmentOf(i.member.employmentType) === emp)
      .filter(i => !unpaidOnly || !isLinePaid(i.line))
      .filter(i => !q || (i.member.name ?? "").toLowerCase().includes(q))
      .sort((a, b) => Number(isLinePaid(a.line)) - Number(isLinePaid(b.line)) || (a.member.name ?? "").localeCompare(b.member.name ?? ""));
  }, [items, team, emp, unpaidOnly, search]);

  const toPay = shown.filter(i => !isLinePaid(i.line)).reduce((s, i) => s + i.amount, 0);
  const paidCount = shown.filter(i => isLinePaid(i.line)).length;

  const upiFor = (i: PayItem) => {
    const account = upiAccountOf(i.bank);
    return buildUpiLink({
      upiId: upiIdOf(account),
      payeeName: account?.accountHolderName || i.member.name || "",
      amount: Math.round(i.amount), // as the page shows it and as the book counts it
      note: `DTS salary ${monthLabel}`,
    });
  };

  const showQr = async (i: PayItem) => {
    const link = upiFor(i);
    if (!link) return;
    if (qrFor?.uid === i.member.uid) { setQrFor(null); return; }
    try {
      const src = await QRCode.toDataURL(link, { width: 240, margin: 1 });
      setQrFor({ uid: i.member.uid, src, link });
    } catch {
      toast({ title: "Could not make the QR", variant: "destructive" });
    }
  };

  const markPaid = async (i: PayItem) => {
    if (!user) return;
    const early = earlyPayDays(month, i.computation);
    const { confirmed, inputValue } = await confirm({
      title: early ? `Pay ${i.member.name} before the period ends?` : `Did you pay ${i.member.name}?`,
      description: `${formatCurrency(i.amount)} for ${monthLabel}. They will get "Salary Paid" and see it on their salary page.`
        + (early ? ` ${earlyPayWarning(i.member.name, monthLabel, early)}` : "")
        + " You can undo this if it's wrong.",
      confirmText: early ? "Pay early" : "Yes, mark paid",
      variant: early ? "destructive" : undefined,
      withInput: true,
      inputPlaceholder: "UTR / transaction ID (optional)",
    });
    if (!confirmed) return;
    setBusy(i.member.uid);
    try {
      await markSalaryPaid(i.input(!!early), { uid: user.uid, name: user.name },
        { transactionId: inputValue?.trim() || undefined, paidVia: payoutMethodOf(i.bank) });
      toast({ title: "Salary marked paid", description: `${i.member.name} · ${formatCurrency(i.amount)}` });
      if (qrFor?.uid === i.member.uid) setQrFor(null);
    } catch (error) {
      console.error("Pay Salary: mark paid failed", error);
      toast({ title: "Could not record the payment", description: "Nothing was saved. Check the connection and try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const undo = async (i: PayItem) => {
    if (!user || !i.line) return;
    const { confirmed } = await confirm({
      title: `Undo ${i.member.name}'s payment?`,
      description: `The ${formatCurrency(i.line.netSalary)} record for ${monthLabel} is removed and they show as unpaid again.`,
      confirmText: "Undo payment",
      variant: "destructive",
    });
    if (!confirmed) return;
    setBusy(i.member.uid);
    try {
      await undoSalaryPayment({ ...i.line, memberRole: i.line.memberRole ?? i.member.role }, { uid: user.uid, name: user.name });
      toast({ title: "Payment undone" });
    } catch {
      toast({ title: "Could not undo", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const phone = isPhone();
  const loading = usersLoading || state.loading;

  return (
    <div className="max-w-6xl mx-auto">
      {ConfirmDialog}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Wallet className="w-6 h-6 text-primary" /> Pay Salary</h1>
          <p className="text-sm text-muted-foreground">Pick a team, pay by PhonePe / UPI or bank transfer, then press Mark paid.</p>
        </div>
        <button type="button" onClick={() => setImportOpen(true)} data-test="open-import"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm border border-border bg-card hover:bg-accent">
          <FileUp className="w-4 h-4" /> Import bank sheet
        </button>
      </div>

      {/* Team + type + period */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="inline-flex rounded-lg border border-border bg-card p-1" role="tablist">
          {(["tech", "sales"] as Team[]).map(t => (
            <button key={t} role="tab" aria-selected={team === t} data-test={`team-${t}`} onClick={() => { setTeam(t); setQrFor(null); }}
              className={cn("px-4 py-1.5 rounded-md text-sm font-medium min-h-[36px]", team === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {t === "tech" ? "Tech team" : "Sales team"}
            </button>
          ))}
        </div>
        {team === "tech" && (
          <div className="inline-flex rounded-lg border border-border bg-card p-1">
            {(["all", "full_time", "part_time"] as EmpFilter[]).map(e => (
              <button key={e} data-test={`emp-${e}`} onClick={() => setEmp(e)}
                className={cn("px-3 py-1.5 rounded-md text-xs font-medium min-h-[32px]", emp === e ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {e === "all" ? "All" : EMPLOYMENT_LABELS[e]} ({empCounts[e]})
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1 rounded-lg border border-border bg-card px-1 ml-auto">
          <button onClick={() => setMonthOffset(o => o - 1)} className="p-2 hover:bg-accent rounded-md" aria-label="Earlier period"><ChevronLeft className="w-4 h-4" /></button>
          <span className="px-1 text-center leading-tight min-w-[120px]">
            <span className="block text-sm font-semibold text-foreground">{monthLabel}</span>
            <span className="block text-[10px] text-muted-foreground">{monthOffset === 0 ? "Due now" : monthOffset > 0 ? "Not ended yet" : "Past period"}</span>
          </span>
          <button onClick={() => setMonthOffset(o => Math.min(maxOffset, o + 1))} disabled={monthOffset >= maxOffset}
            className="p-2 hover:bg-accent rounded-md disabled:opacity-30" aria-label="Later period"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name"
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-border bg-card text-base md:text-sm" />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={unpaidOnly} onChange={e => setUnpaidOnly(e.target.checked)} /> Unpaid only
        </label>
        <div className="ml-auto text-sm text-muted-foreground" data-test="pay-summary">
          To pay: <span className="font-semibold text-foreground">{formatCurrency(toPay)}</span> · Paid {paidCount} of {shown.length}
        </div>
      </div>

      {state.error ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">{state.error}</div>
      ) : loading ? (
        <div className="flex items-center gap-2 text-muted-foreground py-10 justify-center"><Loader2 className="w-5 h-5 animate-spin" /> Loading salaries…</div>
      ) : shown.length === 0 ? (
        <div className="text-center text-muted-foreground py-10">Nobody here.</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map(i => {
            const paid = isLinePaid(i.line);
            const bankAcc = bankAccountOf(i.bank);
            const upiAcc = upiAccountOf(i.bank);
            const link = upiFor(i);
            const rowBusy = busy === i.member.uid;
            return (
              <div key={i.member.uid} data-test="pay-card"
                className={cn("rounded-xl border bg-card p-4 flex flex-col", paid ? "border-emerald-500/40" : "border-border")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground truncate">{i.member.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {team === "tech" ? EMPLOYMENT_LABELS[employmentOf(i.member.employmentType)] : "Sales"}
                    </div>
                  </div>
                  {paid ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600" data-test="paid-chip">
                      <BadgeCheck className="w-3.5 h-3.5" /> Paid
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600">Unpaid</span>
                  )}
                </div>

                {/* The amount — big, and copyable */}
                <div className="mt-3 rounded-lg bg-muted/50 px-3 py-2">
                  {team === "sales" && (
                    <div className="text-xs text-muted-foreground tabular-nums mb-1" data-test="sales-split">
                      Salary {formatCurrency(i.salary ?? 0)} + Incentive {formatCurrency(i.incentive ?? 0)}
                      {i.incentiveWithheld && <span className="text-amber-600"> (held: target under 75%)</span>}
                    </div>
                  )}
                  {team === "sales" && i.why && (
                    <div className="text-[11px] text-muted-foreground tabular-nums mb-1 space-y-0.5" data-test="sales-why">
                      <div>
                        Verified sales {formatCurrency(i.why.salesBase)} × {i.why.rate}%
                        {i.why.periodTarget > 0 ? ` · target ${formatCurrency(i.why.periodTarget)} (75% = ${formatCurrency(Math.ceil(i.why.periodTarget * 0.75))})` : " · no target set"}
                        {i.incentiveWithheld && i.why.shortfall > 0 && <span className="text-amber-600"> · {formatCurrency(i.why.shortfall)} short</span>}
                      </div>
                      <div>
                        {i.why.monthlySalary > 0
                          ? `Monthly salary ${formatCurrency(i.why.monthlySalary)}${i.why.absentDays > 0 ? ` · ${i.why.absentDays} absent day(s) cut` : ""}`
                          : <span className="text-amber-600">No monthly salary set in their profile</span>}
                      </div>
                    </div>
                  )}
                  <div className="text-[11px] text-muted-foreground">{paid ? "Paid" : "To pay"} · {monthLabel}</div>
                  <AmountCopy amount={i.amount} />
                </div>

                <div className="mt-2 divide-y divide-border/60">
                  <CopyValue label="PhonePe" value={phonePeNumberOf(i.bank)} />
                  <CopyValue label="UPI ID" value={upiIdOf(upiAcc)} />
                  <CopyValue label="Account name" value={bankAcc?.accountHolderName ?? upiAcc?.accountHolderName} mono={false} />
                  <CopyValue label="Account no." value={bankAcc?.accountNumber} />
                  <CopyValue label="IFSC" value={bankAcc?.ifsc} />
                  {bankAcc?.bankName && <CopyValue label="Bank" value={bankAcc.bankName} mono={false} />}
                </div>

                {qrFor?.uid === i.member.uid && (
                  <div className="mt-3 flex flex-col items-center gap-1 rounded-lg border border-border p-3" data-test="pay-qr">
                    <img src={qrFor.src} alt={`UPI QR to pay ${i.member.name}`} className="w-48 h-48 bg-white rounded" />
                    <p className="text-[11px] text-muted-foreground text-center">Scan with PhonePe. Check the name it shows before you pay.</p>
                  </div>
                )}

                <div className="mt-auto pt-3 flex flex-wrap gap-2">
                  {!paid && link && phone && (
                    <a href={link} data-test="pay-upi"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium min-h-[40px]">
                      <Smartphone className="w-4 h-4" /> Pay {formatCurrency(i.amount)}
                    </a>
                  )}
                  {!paid && link && (
                    <button type="button" onClick={() => showQr(i)} data-test="pay-qr-btn"
                      className={cn("inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium min-h-[40px]",
                        phone ? "border border-border hover:bg-accent" : "flex-1 bg-primary text-primary-foreground")}>
                      <QrCode className="w-4 h-4" /> {phone ? "QR" : `Pay ${formatCurrency(i.amount)} (QR)`}
                    </button>
                  )}
                  {!paid && !link && (
                    <p className="w-full text-[11px] text-muted-foreground">No PhonePe / UPI saved — pay to the bank account above.</p>
                  )}
                  {!paid ? (
                    <button type="button" disabled={rowBusy || i.amount <= 0} onClick={() => markPaid(i)} data-test="mark-paid"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium min-h-[40px] bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50">
                      {rowBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Mark paid
                    </button>
                  ) : (
                    <button type="button" disabled={rowBusy} onClick={() => undo(i)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs text-muted-foreground border border-border hover:bg-accent min-h-[36px]">
                      <Undo2 className="w-3.5 h-3.5" /> Undo
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {importOpen && (
        <ImportBankSheet members={[...techMembers, ...salesMembers]} onClose={() => setImportOpen(false)} />
      )}
    </div>
  );
}

/**
 * Import the team's bank-details sheet: paste it (CSV, or rows copied from Google Sheets) or pick the CSV
 * file; each row is matched to a member by name (`utils/salaryPayout.matchSheetRow`), the admin fixes any
 * match, and Save puts the accounts on each member (`payroll.importSheetAccounts`).
 */
function ImportBankSheet({ members, onClose }: { members: AppUser[]; onClose: () => void }) {
  const user = useAuthStore(s => s.user);
  const { toast } = useToast();
  const { data: banks } = useFirestoreCollection<EmployeeBank & { id: string }>("employee_bank");
  const [text, setText] = useState("");
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  const rows: SheetBankRow[] = useMemo(() => parseBankSheet(text), [text]);
  useEffect(() => {
    const next: Record<number, string> = {};
    rows.forEach((r, idx) => { next[idx] = matchSheetRow(r, members)?.uid ?? ""; });
    setPicks(next);
  }, [rows, members]);

  const readFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then(setText).catch(() => toast({ title: "Could not read the file", variant: "destructive" }));
  };

  const save = async () => {
    if (!user) return;
    setSaving(true);
    let done = 0;
    try {
      for (const [idx, uid] of Object.entries(picks)) {
        if (!uid) continue;
        const row = rows[Number(idx)];
        const existing = banks.find(b => b.id === uid) ?? null;
        await importSheetAccounts(uid, existing ? { ...existing, uid, accounts: existing.accounts ?? [] } : null, sheetAccounts(row), { uid: user.uid, name: user.name });
        done += 1;
      }
      toast({ title: "Bank details saved", description: `${done} people updated.` });
      onClose();
    } catch (error) {
      console.error("Bank sheet import failed", error);
      toast({ title: "Could not save all", description: `${done} saved before the error.`, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const matched = Object.values(picks).filter(Boolean).length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-foreground">Import bank sheet</h2>
        <p className="text-xs text-muted-foreground mb-3">
          In Google Sheets: File → Download → CSV, and pick it here, or select all rows and paste them below.
          Each row is matched to a member by name; fix any that are wrong. A re-import replaces the sheet's details, never the ones members added.
        </p>
        <div className="flex flex-wrap gap-2 mb-2">
          <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={e => readFile(e.target.files?.[0])} className="text-sm" />
        </div>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={4} placeholder="…or paste the sheet here"
          className="w-full rounded-lg border border-border bg-background p-2 text-sm font-mono" data-test="import-text" />
        {rows.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-2">Sheet name</th><th className="pr-2">Account</th><th className="pr-2">PhonePe</th><th>Member</th></tr></thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={idx} className="border-t border-border/60" data-test="import-row">
                    <td className="py-1.5 pr-2">{r.name}<div className="text-[10px] text-muted-foreground">{r.holderName}</div></td>
                    <td className="pr-2 font-mono text-xs">{r.accountNumber ? `••${r.accountNumber.slice(-4)}` : "—"} {r.ifsc}</td>
                    <td className="pr-2 font-mono text-xs">{r.phonePe || "—"}</td>
                    <td>
                      <select value={picks[idx] ?? ""} onChange={e => setPicks(p => ({ ...p, [idx]: e.target.value }))}
                        className={cn("w-full rounded-md border bg-background px-2 py-1 text-sm", picks[idx] ? "border-border" : "border-amber-500")}>
                        <option value="">— Skip —</option>
                        {members.map(m => <option key={m.uid} value={m.uid}>{m.name} ({m.role === "sales_member" ? "Sales" : "Tech"})</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-2 rounded-lg border border-border text-sm">Cancel</button>
          <button onClick={save} disabled={saving || matched === 0} data-test="import-save"
            className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save {matched} {matched === 1 ? "person" : "people"}
          </button>
        </div>
      </div>
    </div>
  );
}
