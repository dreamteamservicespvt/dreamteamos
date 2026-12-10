/**
 * Pay Salary (owner, 2026-12-10) — the pure half: where a salary can be sent, the UPI link that opens a
 * payment app with the amount filled in, and reading the team's bank-details sheet.
 *
 * ── Why a UPI link and not "open PhonePe" ──
 * PhonePe has no public "pay this phone number" link. The UPI standard link (`upi://pay?pa=…&am=…`) opens
 * the phone's UPI app chooser (PhonePe, GPay, Paytm …) with the payee and amount filled in, and the app
 * shows the payee's bank name before the PIN — the admin checks that name. On a laptop a `upi://` link
 * does nothing, so the page shows the same link as a QR to scan with the phone.
 *
 * ── A PhonePe NUMBER is not a UPI id ──
 * PhonePe gives every user `<number>@ybl` (older accounts; new ones may be `@ibl` / `@axl`). We use `@ybl`
 * for a 10-digit PhonePe number with no saved UPI id; if it is wrong, the payment app says the id is
 * invalid before any money moves, and the admin pays to the bank account (shown with Copy buttons).
 */
import type { PayoutAccount, EmployeeBank } from "@/types/payroll";

/** 10-digit Indian mobile number from anything ("+91 98480-12345" → "9848012345"), else null. */
export function mobileDigits(value: string | undefined | null): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  const last10 = digits.length >= 10 ? digits.slice(-10) : "";
  return /^[6-9]\d{9}$/.test(last10) ? last10 : null;
}

/** The UPI id an account can be paid at: its own id (has "@"), or `<number>@ybl` for a PhonePe number. */
export function upiIdOf(account: Pick<PayoutAccount, "method" | "upiId" | "phoneNumber"> | null | undefined): string | null {
  if (!account) return null;
  const raw = (account.upiId ?? "").trim();
  if (raw.includes("@")) return raw;
  if (account.method === "phonepe") {
    const mobile = mobileDigits(raw) ?? mobileDigits(account.phoneNumber);
    return mobile ? `${mobile}@ybl` : null;
  }
  return null;
}

/** The PhonePe / UPI phone number to show and copy, if the person has one. */
export function phonePeNumberOf(bank: EmployeeBank | null): string | null {
  for (const a of bank?.accounts ?? []) {
    if (a.method === "phonepe" || a.method === "upi" || a.method === "google_pay" || a.method === "paytm") {
      const n = mobileDigits(a.phoneNumber) ?? mobileDigits(a.upiId);
      if (n) return n;
    }
  }
  return null;
}

/** The account to pay by UPI: the primary one when it has a UPI id, else the first that does. */
export function upiAccountOf(bank: EmployeeBank | null): PayoutAccount | null {
  const accounts = bank?.accounts ?? [];
  const primary = accounts.find(a => a.isPrimary);
  if (primary && upiIdOf(primary)) return primary;
  return accounts.find(a => upiIdOf(a)) ?? null;
}

/** The bank-transfer account, if any. */
export function bankAccountOf(bank: EmployeeBank | null): PayoutAccount | null {
  return (bank?.accounts ?? []).find(a => a.method === "bank_transfer" && a.accountNumber) ?? null;
}

/** `upi://pay` link — payee, name, amount (2 decimals, INR) and a note. Null without a payee or a positive amount. */
export function buildUpiLink(input: { upiId: string | null; payeeName: string; amount: number; note: string }): string | null {
  const amount = Math.round(input.amount * 100) / 100;
  if (!input.upiId || !(amount > 0)) return null;
  const params = new URLSearchParams({
    pa: input.upiId,
    pn: input.payeeName.trim().slice(0, 50) || "Employee",
    am: amount.toFixed(2),
    cu: "INR",
    tn: input.note.slice(0, 60),
  });
  // URLSearchParams writes spaces as "+", which some UPI apps show literally — use %20.
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}

// ─── The bank-details sheet ────────────────────────────────────────────────

export interface SheetBankRow {
  /** The name as the sheet writes it ("sai veni"). */
  name: string;
  bankName: string;
  holderName: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  /** 10 digits, or "" when the sheet has none / an unreadable one. */
  phonePe: string;
}

/** One CSV line → cells (quotes, doubled quotes and commas inside quotes). */
function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\t") { cells.push(cur); cur = ""; }
    else cur += ch;
  }
  cells.push(cur);
  return cells.map(c => c.trim());
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Read the "Team Bank Account Details Register" (CSV, or tab-separated text copied from the sheet).
 * Finds the header row by its "Account Number" cell, so title rows and empty columns above or beside it
 * do not matter; a row without an account number and without a PhonePe number is skipped.
 */
export function parseBankSheet(text: string): SheetBankRow[] {
  const lines = text.replace(/\r/g, "").split("\n");
  let header: string[] | null = null;
  const rows: SheetBankRow[] = [];
  for (const line of lines) {
    const cells = csvCells(line);
    if (!header) {
      if (cells.some(c => norm(c) === "accountnumber")) header = cells.map(norm);
      continue;
    }
    const col = (...keys: string[]) => {
      const i = header!.findIndex(h => keys.some(k => h.includes(k)));
      return i >= 0 ? (cells[i] ?? "").trim() : "";
    };
    const name = col("teammembername", "membername", "name");
    const accountNumber = col("accountnumber").replace(/\s/g, "");
    const phonePe = mobileDigits(col("phonepay", "phonepe", "phone")) ?? "";
    if (!name || (!accountNumber && !phonePe)) continue;
    rows.push({
      name: name.replace(/\s+/g, " "),
      bankName: col("bankname"),
      holderName: col("accountholder", "holder").replace(/\s+/g, " "),
      accountNumber,
      ifsc: col("ifsc").replace(/\s/g, "").toUpperCase(),
      branch: col("branch"),
      phonePe,
    });
  }
  return rows;
}

/**
 * The member a sheet row belongs to: an exact full-name match, else the ONE member whose name words
 * contain all the sheet name's words (or the reverse — the holder name), else the one matched by the
 * account holder's name. Ambiguous or no match → null; the admin picks by hand.
 */
export function matchSheetRow<T extends { uid: string; name?: string }>(row: SheetBankRow, members: T[]): T | null {
  const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 1);
  const exact = members.filter(m => norm(m.name ?? "") === norm(row.name));
  if (exact.length === 1) return exact[0];
  const tryWords = (source: string) => {
    const want = words(source);
    if (want.length === 0) return null;
    const hits = members.filter(m => {
      const have = words(m.name ?? "");
      return have.length > 0 && (want.every(w => have.includes(w)) || have.every(w => want.includes(w)));
    });
    return hits.length === 1 ? hits[0] : null;
  };
  return tryWords(row.name) ?? tryWords(row.holderName);
}

/** Sheet row → the two payout accounts it describes (stable ids, so a re-import replaces, never duplicates). */
export function sheetAccounts(row: SheetBankRow): Omit<PayoutAccount, "verified" | "verifiedBy" | "verifiedAt">[] {
  const holder = row.holderName || row.name;
  const out: Omit<PayoutAccount, "verified" | "verifiedBy" | "verifiedAt">[] = [];
  if (row.phonePe) {
    out.push({ id: "sheet_phonepe", method: "phonepe", accountHolderName: holder, upiId: row.phonePe, phoneNumber: row.phonePe, label: "From the bank sheet", isPrimary: true });
  }
  if (row.accountNumber) {
    out.push({
      id: "sheet_bank", method: "bank_transfer", accountHolderName: holder, bankName: row.bankName,
      accountNumber: row.accountNumber, ifsc: row.ifsc, label: row.branch ? `Branch: ${row.branch}` : "From the bank sheet",
      isPrimary: !row.phonePe,
    });
  }
  return out;
}

/** Rows for a CSV download (quotes every cell; a leading = + - @ is prefixed with ' so Excel never runs it). */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return rows.map(r => r.map(cell).join(",")).join("\r\n");
}

/** Save text as a file in the browser. */
export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob(["﻿" + text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
