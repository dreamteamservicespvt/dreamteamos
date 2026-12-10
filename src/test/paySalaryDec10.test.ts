import { describe, it, expect } from "vitest";
import {
  buildUpiLink, matchSheetRow, mobileDigits, parseBankSheet, phonePeNumberOf, sheetAccounts, toCsv, upiAccountOf, upiIdOf,
} from "@/utils/salaryPayout";
import type { EmployeeBank } from "@/types/payroll";

// The sheet's own layout (title rows, an empty first column, an empty 4th column), with made-up people.
const SHEET = [
  ",,,,,,,,,",
  ",Team Bank Account Details Register,,,,,,,,",
  ",\"Official record for payroll, disbursements, and team account verification\",,,,,,,,",
  ",,,,,,,,,",
  ",Sl. No.,Team Member Name,,Bank Name,Account Holder Name,Account Number,IFSC Code,Branch Name,phone pay number ",
  ",1,ravi kumar ,,union bank of india ,Eeli Ravi Kumar ,123456789012,ubin0812345,Thimmapuram ,98480 12345",
  ",2,Sita ,,Canara Bank ,Patta Sita ,9988776655,CNRB0001234,kakinada ,",
  ",3,No Details,,,,,,,",
  ",4,Lakshmi,,,,,,,+91 7012345678",
].join("\r\n");

describe("parseBankSheet", () => {
  it("finds the header under the title rows and reads every person with details", () => {
    const rows = parseBankSheet(SHEET);
    expect(rows.map(r => r.name)).toEqual(["ravi kumar", "Sita", "Lakshmi"]);
    expect(rows[0]).toMatchObject({
      bankName: "union bank of india", holderName: "Eeli Ravi Kumar", accountNumber: "123456789012",
      ifsc: "UBIN0812345", branch: "Thimmapuram", phonePe: "9848012345",
    });
    expect(rows[1].phonePe).toBe("");
    expect(rows[2]).toMatchObject({ accountNumber: "", phonePe: "7012345678" });
  });

  it("reads tab-separated rows pasted from Google Sheets", () => {
    const tsv = "Sl. No.\tTeam Member Name\tBank Name\tAccount Holder Name\tAccount Number\tIFSC Code\tBranch Name\tphone pay number\n1\tRavi\tSBI\tRavi K\t111222333\tSBIN0000001\tKKD\t9848012345";
    expect(parseBankSheet(tsv)).toHaveLength(1);
  });
});

describe("matchSheetRow", () => {
  const members = [
    { uid: "a", name: "Ravi Kumar" }, { uid: "b", name: "Sita Devi" }, { uid: "c", name: "Ravi Teja" },
  ];
  it("matches by full name, by all words, else by the holder's name; ambiguous → null", () => {
    const [ravi, sita] = parseBankSheet(SHEET);
    expect(matchSheetRow(ravi, members)?.uid).toBe("a");
    expect(matchSheetRow(sita, members)?.uid).toBe("b");
    expect(matchSheetRow({ ...ravi, name: "Ravi", holderName: "" }, members)).toBeNull();
  });
});

describe("sheetAccounts", () => {
  it("makes a primary PhonePe account and a bank account with stable ids", () => {
    const [ravi, sita] = parseBankSheet(SHEET);
    const accounts = sheetAccounts(ravi);
    expect(accounts.map(a => [a.id, a.method, a.isPrimary])).toEqual([
      ["sheet_phonepe", "phonepe", true], ["sheet_bank", "bank_transfer", false],
    ]);
    expect(sheetAccounts(sita)).toEqual([expect.objectContaining({ id: "sheet_bank", isPrimary: true })]);
  });
});

describe("UPI", () => {
  const bank = (accounts: EmployeeBank["accounts"]): EmployeeBank => ({ uid: "u", accounts } as EmployeeBank);
  it("uses a saved UPI id, or <number>@ybl for a PhonePe number", () => {
    expect(upiIdOf({ method: "upi", upiId: "ravi@okaxis" })).toBe("ravi@okaxis");
    expect(upiIdOf({ method: "phonepe", upiId: "98480 12345" })).toBe("9848012345@ybl");
    expect(upiIdOf({ method: "bank_transfer" })).toBeNull();
    expect(mobileDigits("12345")).toBeNull();
  });
  it("builds the upi://pay link with the amount and no '+' for spaces", () => {
    const link = buildUpiLink({ upiId: "9848012345@ybl", payeeName: "Ravi Kumar", amount: 12500, note: "DTS salary Nov 2026" });
    expect(link).toBe("upi://pay?pa=9848012345%40ybl&pn=Ravi%20Kumar&am=12500.00&cu=INR&tn=DTS%20salary%20Nov%202026");
    expect(buildUpiLink({ upiId: "x@y", payeeName: "R", amount: 0, note: "" })).toBeNull();
    expect(buildUpiLink({ upiId: null, payeeName: "R", amount: 10, note: "" })).toBeNull();
  });
  it("picks the account to pay and the PhonePe number", () => {
    const [ravi] = parseBankSheet(SHEET);
    const b = bank(sheetAccounts(ravi).map(a => ({ ...a, verified: false })));
    expect(upiAccountOf(b)?.id).toBe("sheet_phonepe");
    expect(phonePeNumberOf(b)).toBe("9848012345");
    expect(upiAccountOf(bank([]))).toBeNull();
  });
});

describe("toCsv", () => {
  it("quotes cells and defuses formula text, never numbers", () => {
    expect(toCsv([["=SUM(A1)", -5, 'a "b"']])).toBe(`"'=SUM(A1)","-5","a ""b"""`);
  });
});
