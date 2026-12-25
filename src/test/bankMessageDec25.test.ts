import { describe, expect, it } from "vitest";
import { alreadyIn, looksLikeBankMessage, readBankMessage, type BankMessage } from "@/utils/bankMessage";
import type { LedgerLine } from "@/utils/moneyAccounts";

const TODAY = "2026-12-25";
const read = (t: string) => readBankMessage(t, TODAY);
/** amount, out, party, date, tail */
const MESSAGES: [string, number, boolean, string, string, string][] = [
  ["Rs.500.00 debited from A/c XX1234 on 24-12-26 to VPA raju@ybl (UPI Ref No 536112345678). Not you? Call 18001234", 500, true, "raju@ybl", "2026-12-24", "1234"],
  ["Sent Rs.500.00\nFrom HDFC Bank A/C *1234\nTo RAJU STORES\nOn 24/12/26\nRef 536112345678\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808", 500, true, "Raju Stores", "2026-12-24", "1234"],
  ["Spent Rs.1,200 On HDFC Bank Card 1234 At AMAZON PAY On 2026-12-24:10:20:11 Not You? Call 18002586161", 1200, true, "Amazon Pay", "2026-12-24", "1234"],
  ["Dear UPI user A/C X1234 debited by 500.0 on date 24Dec26 trf to RAJU STORES Refno 536112345678. If not u? call 1800111109. -SBI", 500, true, "Raju Stores", "2026-12-24", "1234"],
  ["Dear SBI User, your A/c X1234-credited by Rs.5000 on 24Dec26 transfer from RAVI KUMAR Ref No 536112345678 -SBI", 5000, false, "Ravi Kumar", "2026-12-24", "1234"],
  ["ICICI Bank Acct XX123 debited for Rs 500.00 on 24-Dec-26; RAJU STORES credited. UPI:536112345678. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.", 500, true, "Raju Stores", "2026-12-24", "123"],
  ["Dear Customer, Acct XX123 is credited with Rs 5000.00 on 24-Dec-26 from RAVI KUMAR. UPI:536112345678-ICICI Bank.", 5000, false, "Ravi Kumar", "2026-12-24", "123"],
  ["INR 500.00 debited\nA/c no. XX1234\n24-12-26, 10:20:11\nUPI/P2M/536112345678/RAJU STORES\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank", 500, true, "Raju Stores", "2026-12-24", "1234"],
  ["Sent Rs.500.00 from Kotak Bank AC X1234 to raju@ybl on 24-12-26.UPI Ref 536112345678. Not you, https://kotak.com/fraud", 500, true, "raju@ybl", "2026-12-24", "1234"],
  ["Received Rs.5000.00 in your Kotak Bank AC X1234 from ravi.k@ybl on 24-12-26.UPI Ref:536112345678.", 5000, false, "ravi.k@ybl", "2026-12-24", "1234"],
  ["A/c *1234 Debited for Rs:500.00 on 24-12-2026 10:20:11 by Mob Bk ref no 536112345678 Avl Bal Rs:12000.50.If not you, Call 1800222243", 500, true, "", "2026-12-24", "1234"],
  ["Rs.500.00 Dr. from A/C XXXXXX1234 and Cr. to raju@ybl. Ref:536112345678. AvlBal:Rs12000.50(2026:12:24 10:20:11). Not you? Call 18005700", 500, true, "raju@ybl", "2026-12-24", "1234"],
  ["An amount of INR 1,20,450.75 has been CREDITED to your account XXX1234 on 23/12/2026 towards NEFT by SURYA TRADERS. Total Avail.bal INR 2,12,000.50.", 120450.75, false, "Surya Traders", "2026-12-23", "1234"],
  ["Rs.500.00 paid thru A/C XX1234 on 24-12-26 10:20:11 to RAJU STORES, UPI Ref 536112345678. If not done, SMS BLOCKUPI to 9901771222.-Canara Bank", 500, true, "Raju Stores", "2026-12-24", "1234"],
  ["You paid ₹500 to Raju Stores", 500, true, "Raju Stores", TODAY, ""],
  ["Raju Stores paid you ₹500.50 on 24 Dec 2026", 500.5, false, "Raju Stores", "2026-12-24", ""],
  ["Your NEFT of Rs 25,000.00 with UTR N123 has been credited to the beneficiary account on 24-12-2026", 25000, true, "", "2026-12-24", ""],
];

describe("a bank's message", () => {
  it.each(MESSAGES)("%s", (text, amount, out, party, date, tail) => {
    expect(read(text)).toMatchObject({ amount, out, party, date, tail, unsure: false, cash: false });
  });
  it("cash out of a machine only changes its place", () => {
    expect(read("Rs.5000 withdrawn from A/c XX1234 at ATM KAKINADA on 24-12-26. Avl Bal Rs 700.")).toMatchObject({ amount: 5000, out: true, cash: true, unsure: false });
  });
  it("money that came back is income", () => {
    expect(read("Refund of Rs 499 for the failed txn is credited to A/c XX1234 on 24-12-26")).toMatchObject({ amount: 499, out: false });
  });
  it("two figures that both could be it: it says so", () => {
    expect(read("Rs 500 debited from A/c XX1234 on 24-12-26 towards bill of Rs 1500")).toMatchObject({ amount: 500, unsure: true });
  });
  it("paid, and the next one is named as well: it is paid", () => {
    expect(read("EMI of Rs 5,000 debited from A/c XX1234 on 24-12-26. Next EMI is due on 24-01-27.")).toMatchObject({ amount: 5000, out: true, date: "2026-12-24", unsure: false });
    expect(read("Rs 199 debited from A/c XX1234 on 24-12-26 for NETFLIX. Next payment of Rs 249 will be debited on 24-01-27")).toMatchObject({ amount: 199, unsure: false });
    expect(read("Rs 500 debited from A/c XX1234 on 24-12-26 to RAJU. If not requested, call 1800 111 109")).toMatchObject({ amount: 500, party: "Raju" });
    expect(read("Your next EMI of Rs 5,000 will be debited from A/c XX1234 on 05-01-27")).toEqual({ not: "ahead" });
  });
  it("a bank's charge and a cash-back are payments of their own; beside a payment they are not", () => {
    expect(read("Bank charges Rs 118 debited from A/c XX1234 on 24-12-26. Avl Bal Rs 12,000")).toMatchObject({ amount: 118, out: true, unsure: false });
    expect(read("Cashback of Rs 50 credited to your A/c XX1234 on 24-12-26")).toMatchObject({ amount: 50, out: false });
    expect(read("Rs 500 debited from A/c XX1234 on 24-12-26 to RAJU. Charges Rs 5")).toMatchObject({ amount: 500, unsure: false });
  });
  it("a day to come, or from years ago, is not taken; then it is today", () => {
    expect(read("Rs 500 debited from A/c XX1234 on 24-12-27 to RAJU")).toMatchObject({ date: TODAY, dated: false });
  });
  it.each([
    ["458712 is the OTP for your txn of Rs 500 at AMAZON on card XX1234. Do not share it.", "otp"],
    ["Rs 500 sent to RAJU from A/c XX1234 failed. Money is not deducted.", "failed"],
    ["Txn of INR 900 on card XX1234 at SHELL declined due to insufficient funds", "failed"],
    ["RAJU STORES has requested Rs 500 from you on UPI", "ahead"],
    ["Rs 199 will be debited from A/c XX1234 on 28-12-26 for NETFLIX", "ahead"],
    ["Your bill: total due Rs 5,300 on card XX1234. Pay by 02 Jan", "ahead"],
    ["Get a personal loan up to Rs 5,00,000. Apply now, money credited in 10 minutes", "ahead"],
    ["Payment of Rs 5,300 received towards your credit card XX1234", "card"],
    ["Hello, how are you?", "none"], ["Avl Bal in A/c XX1234 is Rs 12,000 as on 24-12-26", "none"], ["", "none"],
  ])("nothing to add: %s", (text, not) => expect(read(text)).toEqual({ not }));
  it("a warning never to share the code is no code", () => {
    expect(read("Rs.500.00 debited from A/c XX1234 on 24-12-26 to RAJU STORES. Never share your OTP with anyone.")).toMatchObject({ amount: 500, party: "Raju Stores" });
  });
  it("Nidhi's plain sentences stay hers", () => {
    expect(MESSAGES.filter(([t]) => t.length > 40 && !/paid you|You paid|NEFT of/.test(t)).every(([t]) => looksLikeBankMessage(t))).toBe(true);
    for (const t of ["petrol 500 cash", "paid Rs 500 to Raju Stores for the new banner of Sree Silvers yesterday", "how much did we receive on the account this month?"]) expect(looksLikeBankMessage(t)).toBe(false);
  });
});

describe("the same payment is not counted twice", () => {
  const m = read(MESSAGES[1][0]) as BankMessage;
  const line = (p: Partial<LedgerLine>) => ({ key: "expense#1", kind: "expense", date: "2026-12-24", amount: 500, accountId: "bank", ...p }) as LedgerLine;
  it("the same rupees, the same way, at most a day apart", () => {
    expect(alreadyIn(m, [line({})], "bank")?.key).toBe("expense#1");
    expect(alreadyIn(m, [line({ date: "2026-12-25" })], "")).toBeTruthy();
    expect(alreadyIn(m, [line({ kind: "transfer", toAccountId: "cash" })], "bank")).toBeTruthy();
    expect(alreadyIn(m, [line({ accountId: null })], "bank")).toBeTruthy();
    for (const other of [line({ amount: 500.5 }), line({ kind: "income" }), line({ date: "2026-12-22" }), line({ accountId: "cash" }), line({ kind: "transfer", accountId: "cash", toAccountId: "bank" })]) expect(alreadyIn(m, [other], "bank")).toBeUndefined();
  });
});
