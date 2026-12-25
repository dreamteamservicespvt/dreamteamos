import { describe, expect, it } from "vitest";
import { bankGuess, bankName, readDate, readMoney, readPages, readTable, splitRows, type BankStatement, type Word } from "@/utils/bankStatement";

/**
 * Reading a bank statement (2026-12-22). The files here are written the way the banks print them, with invented people and amounts.
 */

const csv = (text: string) => readTable(splitRows(text.trim()));
const short = (s: BankStatement | null) => s?.lines.map((l) => `${l.date} ${l.amount}`);

/** A PDF page: each line is [x, text] pairs; a figure is right-aligned, so its `x` is where it ENDS. */
const page = (...lines: ([number, string] | [number, string, "end"])[][]): Word[] =>
  lines.flatMap((line, i) => line.flatMap(([at, text, side]) => {
    if (side) return [{ text, x: at - text.length * 5, end: at, y: 100 + i * 12, height: 9 }];
    let x = at;
    return text.split(" ").map((word) => { const w = { text: word, x, end: x + word.length * 5, y: 100 + i * 12, height: 9 }; x = w.end + 3; return w; });
  }));

describe("readDate", () => {
  it.each([
    ["01/11/2026", "2026-11-01"], ["1-11-26", "2026-11-01"], ["2026-11-01", "2026-11-01"], ["01.11.2026", "2026-11-01"],
    ["01-Nov-2026", "2026-11-01"], ["1 Nov 2026", "2026-11-01"], ["01NOV2026", "2026-11-01"], ["01-NOV-26", "2026-11-01"],
    ["1 November, 2026", "2026-11-01"], ["Nov 1, 2026", "2026-11-01"], ["2nd Nov 2026", "2026-11-02"], ["01/11/2026 14:05:11", "2026-11-01"],
  ])("%s", (text, date) => expect(readDate(text)?.date).toBe(date));

  it.each(["31/02/2026", "13/13/2026", "UPI/633112345678", "1,20,450.00", "12", "Nov", "15.00", ""])("%s is no date", (text) => expect(readDate(text)).toBeNull());

  it("keeps what follows it", () => expect(readDate("01/11/2026 UPI RAVI")?.rest).toBe(" UPI RAVI"));
});

describe("readMoney", () => {
  it.each([
    ["1,20,450.00", 12045000, 0], ["450", 45000, 0], ["450.5", 45050, 0], ["85,000.00 Cr", 8500000, 1], ["85,000.00CR", 8500000, 1], ["1,234.00(Dr)", 123400, -1],
    ["1,234.00 (Cr)", 123400, 1], ["-500.00", 50000, -1], ["(500.00)", 50000, -1], ["₹1,200", 120000, 0], ["Rs. 99.50", 9950, 0], ["- ₹20", 2000, -1], ["\u22125.00", 500, -1],
  ])("%s", (text, paise, side) => expect(readMoney(text)).toEqual({ paise, side }));

  it.each(["", "-", "NA", "UPI", "12/11/2026", "1.234", "Rs"])("%s is no money", (text) => expect(readMoney(text)).toBeNull());

  it("on paper only a figure with its paise is money, not a reference number", () => {
    expect(readMoney("633112345678", true)).toBeNull();
    expect(readMoney("15,000.00", true)?.paise).toBe(1500000);
  });
});

describe("splitRows", () => {
  it("finds the mark between the cells and keeps one inside quotes", () => {
    expect(splitRows('a,"1,234.00",c,d\n1,2,3,4')).toEqual([["a", "1,234.00", "c", "d"], ["1", "2", "3", "4"]]);
    expect(splitRows("a\tb\tc\td\r\n1\t2,5\t3\t4\r\n")).toEqual([["a", "b", "c", "d"], ["1", "2,5", "3", "4"]]);
  });
  it('reads ="…" and a doubled quote, and survives a quote nobody closed', () => {
    expect(splitRows('="01-11-2026",="x ""y""",3,4')).toEqual([["01-11-2026", 'x "y"', "3", "4"]]);
    expect(splitRows('a,"b,c,d\n1,2,3,4\n5,6,7,8')).toHaveLength(3);
  });
});

describe("a table (CSV or Excel)", () => {
  it("HDFC: two amount columns with 0.00 in the empty one", () => {
    const s = csv(`
Date,Narration,Value Dat,Debit Amount,Credit Amount,Chq/Ref Number,Closing Balance
01/11/26,UPI-RAVI TEJA-RAVI@YBL-YESB0YBLUPI-633112345678-RENT,01/11/26,15000.00,0.00,0000633112345678,85000.00
02/11/26,NEFT CR-SBIN0001234-LAKSHMI SILKS-N306,02/11/26,0.00,25000.00,N306261234567,110000.00
05/11/26,ATW-512967XXXXXX1234-KAKINADA,05/11/26,10000.00,0.00,0000004321,100000.00`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000", "2026-11-05 -10000"]);
    expect(s).toMatchObject({ from: "2026-11-01", to: "2026-11-05", closing: 100000, gaps: 0 });
  });

  it("SBI: tabs, words around the table, and the period printed above it", () => {
    const s = csv(`
Account Name\t:\tMs. X
Start Date\t:\t1 Nov 2026
End Date\t:\t30 Nov 2026
Balance on 1 Nov 2026\t:\t1,00,000.00

Txn Date\tValue Date\tDescription\tRef No./Cheque No.\t        Debit\tCredit\tBalance
1 Nov 2026\t1 Nov 2026\tTO TRANSFER-UPI/DR/633112345678/RAVI TEJ/YESB/ravi@ybl/Rent--\tTRANSFER TO 4897695162091\t15,000.00\t \t85,000.00
12 Nov 2026\t12 Nov 2026\tBY TRANSFER-NEFT*HDFC0000001*N1*LAKSHMI SILKS--\t\t \t25,000.00\t1,10,000.00
**This is a computer generated statement`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-12 25000"]);
    expect(s).toMatchObject({ from: "2026-11-01", to: "2026-11-30", closing: 110000, gaps: 0 });
  });

  it("ICICI: a serial number first and long headings", () => {
    const s = csv(`
,"S No.","Value Date","Transaction Date","Cheque Number","Transaction Remarks","Withdrawal Amount (INR )","Deposit Amount (INR )","Balance (INR )"
,"1","01/11/2026","01/11/2026","-","UPI/633112345678/Rent/ravi@ybl/Yes Bank Ltd","15000.0","0.0","85000.0"
,"2","03/11/2026","02/11/2026","-","NEFT-N306-LAKSHMI SILKS","0.0","25000.0","110000.0"`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
  });

  it("Kotak: one amount with DR / CR beside it, and beside the balance too", () => {
    const s = csv(`
Sl. No.,Date,Description,Chq / Ref number,Amount,Dr / Cr,Balance,Dr / Cr
1,01/11/2026,UPI/RAVI TEJA/633112345678/Rent,UPI-1,"15,000.00",DR,"85,000.00",CR
2,02/11/2026,NEFT LAKSHMI SILKS,N306,"25,000.00",CR,"1,10,000.00",CR`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s?.closing).toBe(110000);
  });

  it("an overdrawn account: the balance is below zero", () => {
    const s = csv(`
Sl. No.,Date,Description,Chq / Ref number,Amount,Dr / Cr,Balance,Dr / Cr
1,01/11/2026,CASH CREDIT,1,"15,000.00",DR,"5,000.00",DR
2,02/11/2026,NEFT LAKSHMI SILKS,2,"25,000.00",CR,"20,000.00",CR`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s).toMatchObject({ gaps: 0, closing: 20000 });
  });

  it("Axis: DR and CR as headings", () => {
    const s = csv(`
Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL
01-11-2026,-,UPI/P2A/633112345678/RAVI TEJA/YESB/Rent,15000.00, ,85000.00,248
02-11-2026,-,NEFT/N306/LAKSHMI SILKS, ,25000.00,110000.00,248`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
  });

  it("Union Bank: the side inside the amount", () => {
    const s = csv(`
Date,Tran Id,Remarks,Amount(Rs.),Balance(Rs.)
01/11/2026,S12345678,UPIAR/633112345678/DR/RAVI TEJA/YESB/ravi@ybl,15000.00 (Dr),85000.00 (Cr)
02/11/2026,S12345679,NEFT:LAKSHMI SILKS,25000.00 (Cr),110000.00 (Cr)`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
  });

  it("Bank of Baroda: the newest line first is turned round", () => {
    const s = csv(`
Serial No,Transaction Date,Value Date,Description,Cheque Number,Debit,Credit,Balance
1,02-11-2026,02-11-2026,NEFT-LAKSHMI SILKS,-,-,"25,000.00","1,10,000.00 Cr"
2,01-11-2026,01-11-2026,UPI/633112345678/12:30:45/UPI/ravi@ybl/Rent,-,"15,000.00",-,"85,000.00 Cr"`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s).toMatchObject({ closing: 110000, gaps: 0 });
  });

  it("Canara: dates kept as text with their time", () => {
    const s = csv(`
Txn Date,Value Date,Cheque No.,Description,Branch Code,Debit,Credit,Balance
="01-11-2026 12:30:45",="01 Nov 2026",="",UPI/DR/633112345678/RAVI TEJA,33,"15,000.00",,"85,000.00"
="02-11-2026 09:01:02",="02 Nov 2026",="",NEFT CR LAKSHMI SILKS,33,,"25,000.00","1,10,000.00"`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
  });

  it("one column of amounts with a minus for what went out", () => {
    const s = csv(`
Date,Description,Amount,Balance
01/11/2026,RAVI TEJA,"-15,000.00","85,000.00"
02/11/2026,LAKSHMI SILKS,"25,000.00","1,10,000.00"`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
  });

  it("one column of amounts and no sign at all: the balance says which way, and an opening line gives the first", () => {
    const s = csv(`
Date,Particulars,Ref,Amount,Balance
,Opening Balance,,,"1,00,000.00"
01/11/2026,RAVI TEJA,1,"15,000.00","85,000.00"
02/11/2026,LAKSHMI SILKS,2,"25,000.00","1,10,000.00"
,Closing Balance,,,"1,10,000.00"`);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s).toMatchObject({ gaps: 0, closing: 110000 });
  });

  it("without that opening line the first way is not known: the line is left out and counted, never put in the wrong way", () => {
    const s = csv(`
Date,Particulars,Ref,Amount,Balance
01/11/2026,LAKSHMI SILKS,1,"25,000.00","1,25,000.00"
02/11/2026,RAVI TEJA,2,"15,000.00","1,10,000.00"
03/11/2026,ACT FIBERNET,3,"1,000.00","1,09,000.00"`);
    expect(short(s)).toEqual(["2026-11-02 -15000", "2026-11-03 -1000"]);
    expect(s).toMatchObject({ gaps: 1, closing: 109000 });
  });

  it("Excel keeps days as numbers; a long description goes on in the next row", () => {
    const s = readTable([
      ["Txn Date", "Description", "Debit", "Credit", "Balance"],
      ["46327", "UPI RAVI TEJA", "15000", "", "85000"],
      ["", "Rent for November", "", "", ""],
      ["46328.5", "LAKSHMI SILKS", "", "25000", "110000"],
    ]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s?.lines[0].text).toBe("UPI RAVI TEJA Rent for November");
  });

  it("a movement whose words say 'total' or 'closing' is still a movement; a totals row is not", () => {
    const s = csv(`
Date,Particulars,Ref,Debit,Credit,Balance
01/11/2026,TOTAL ENERGIES FUEL,1,500.00,,"99,500.00"
02/11/2026,CLOSING BALANCE CERTIFICATE CHARGES,2,59.00,,"99,441.00"
,Total,,559.00,0.00,`);
    expect(short(s)).toEqual(["2026-11-01 -500", "2026-11-02 -59"]);
  });

  it("HDFC's Excel file: stars round the table, and its totals under it are no movements", () => {
    const s = readTable([
      ["HDFC BANK Ltd."], ["Statement From : 01/11/2026 To : 30/11/2026"], ["********", "********", "**", "**", "**", "**", "**"],
      ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"], ["********", "********", "**", "**", "**", "**", "**"],
      ["01/11/26", "UPI-RAVI TEJA", "0000633112345678", "01/11/26", "15000", "", "85000"],
      ["02/11/26", "NEFT CR-LAKSHMI SILKS", "N306", "02/11/26", "", "25000", "110000"],
      ["********", "********", "**", "**", "**", "**", "**"], ["STATEMENT SUMMARY :-"],
      ["Opening Balance", "", "", "", "Debits", "Credits", "Closing Bal"], ["45210", "", "", "", "15000", "25000", "110000"],
      ["Generated On: 22/12/2026"],
    ]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s).toMatchObject({ from: "2026-11-01", to: "2026-11-30", closing: 110000, gaps: 0 });
    expect(s?.lines[1].text).toBe("NEFT CR-LAKSHMI SILKS");
  });

  it("a day printed once for all of its movements", () => {
    const s = csv(`
Date,Particulars,Ref,Debit,Credit,Balance
01/11/2026,A,1,500.00,,"99,500.00"
,B,2,100.00,,"99,400.00"
02/11/2026,C,3,,50.00,"99,450.00"`);
    expect(short(s)).toEqual(["2026-11-01 -500", "2026-11-01 -100", "2026-11-02 50"]);
  });

  it("says where a line is missing", () => {
    const s = csv(`
Date,Particulars,Ref,Debit,Credit,Balance
01/11/2026,A,1,500.00,,"99,500.00"
03/11/2026,B,2,100.00,,"98,000.00"`);
    expect(s?.gaps).toBe(1);
    expect(short(s)).toEqual(["2026-11-01 -500", "2026-11-03 -100"]);
  });

  it("without a balance column the columns alone decide, and nothing is claimed about the closing", () => {
    const s = csv(`
Date,Particulars,Ref,Debit,Credit
01/11/2026,A,1,500.00,
03/11/2026,B,2,,100.00`);
    expect(short(s)).toEqual(["2026-11-01 -500", "2026-11-03 100"]);
    expect(s).toMatchObject({ gaps: 0 });
    expect(s).not.toHaveProperty("closing");
  });

  it("anything else is not a statement", () => {
    expect(csv("Name,Phone,City\nA,1,Kakinada\nB,2,Vizag")).toBeNull();
    expect(csv("")).toBeNull();
    expect(csv("Date,Debit,Credit,Balance")).toBeNull();
  });
});

describe("a page (PDF)", () => {
  it("HDFC: the balance decides which way the money went, a long description joins its line", () => {
    const s = readPages([page(
      [[30, "Statement of account From : 01/11/2026 To : 30/11/2026"]],
      [[30, "Date"], [80, "Narration"], [300, "Withdrawal Amt."], [400, "Deposit Amt."], [500, "Closing Balance"]],
      [[30, "01/11/26"], [80, "UPI-RAVI TEJA-RAVI@YBL"], [220, "0000633112345678"], [270, "01/11/26"], [380, "15,000.00", "end"], [560, "85,000.00", "end"]],
      [[80, "YESB0YBLUPI-RENT"]],
      [[30, "02/11/26"], [80, "NEFT CR-LAKSHMI SILKS"], [270, "02/11/26"], [470, "25,000.00", "end"], [560, "1,10,000.00", "end"]],
      [[30, "05/11/26"], [80, "ATW-KAKINADA"], [270, "05/11/26"], [380, "10,000.00", "end"], [560, "1,00,000.00", "end"]],
    )]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000", "2026-11-05 -10000"]);
    expect(s).toMatchObject({ to: "2026-11-30", closing: 100000, gaps: 0 });
    expect(s?.lines[0].text).toContain("RENT");
  });

  it("SBI: the year on the line below the day, for both dates", () => {
    const s = readPages([page(
      [[30, "Account Statement from 1 Nov 2026 to 30 Nov 2026"]],
      [[30, "Txn"], [80, "Value"], [130, "Description"], [350, "Debit"], [420, "Credit"], [500, "Balance"]],
      [[30, "1 Nov"], [80, "1 Nov"], [130, "TO TRANSFER-UPI/DR/6331"], [380, "15,000.00", "end"], [560, "85,000.00", "end"]],
      [[30, "2026"], [80, "2026"], [130, "RAVI TEJA/YESB"]],
      [[30, "25 Nov"], [80, "25 Nov"], [130, "BY TRANSFER-NEFT"], [460, "25,000.00", "end"], [560, "1,10,000.00", "end"]],
      [[30, "2026"], [80, "2026"], [130, "LAKSHMI SILKS"]],
      [[30, "28 Nov"], [80, "28 Nov"], [130, "CHARGES"], [380, "118.00", "end"], [560, "1,09,882.00", "end"]],
      [[30, "2026"], [80, "2026"]],
    )]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-25 25000", "2026-11-28 -118"]);
    expect(s).toMatchObject({ to: "2026-11-30", gaps: 0 });
  });

  it("an opening line, 'Cr' as its own word, and a second page", () => {
    const s = readPages([
      page(
        [[30, "Date"], [80, "Particulars"], [350, "Debit"], [420, "Credit"], [500, "Balance"]],
        [[80, "Opening Balance"], [560, "1,00,000.00", "end"], [563, "Cr"]],
        [[30, "01-11-2026"], [80, "UPI RAVI TEJA"], [380, "15,000.00", "end"], [560, "85,000.00", "end"], [563, "Cr"]],
        [[30, "Page 1 of 2"]],
      ),
      page(
        [[30, "Date"], [80, "Particulars"], [350, "Debit"], [420, "Credit"], [500, "Balance"]],
        [[30, "02-11-2026"], [80, "NEFT LAKSHMI SILKS"], [460, "25,000.00", "end"], [560, "1,10,000.00", "end"], [563, "Cr"]],
        [[80, "Closing Balance"], [560, "1,10,000.00", "end"], [563, "Cr"]],
      ),
    ]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s).toMatchObject({ closing: 110000, gaps: 0 });
    expect(s?.lines[0].text).toBe("UPI RAVI TEJA");
  });

  it("ICICI: a numbered row, and a description centred round it", () => {
    const s = readPages([page(
      [[30, "S"], [60, "Transaction"], [130, "Remarks"], [350, "Withdrawal"], [420, "Deposit"], [500, "Balance"]],
      [[130, "UPI/6331/Rent"]],
      [[30, "1"], [60, "01.11.2026"], [130, "RAVI TEJA"], [380, "15000.00", "end"], [560, "85000.00", "end"]],
      [[130, "YES BANK"]],
      [[130, "NEFT-N306"]],
      [[30, "2"], [60, "02.11.2026"], [130, "LAKSHMI SILKS"], [460, "25000.00", "end"], [560, "110000.00", "end"]],
      [[130, "SBIN"]],
    )]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s?.lines[0].text).toBe("UPI/6331/Rent RAVI TEJA YES BANK");
    expect(s?.lines[1].text).toBe("NEFT-N306 LAKSHMI SILKS SBIN");
  });

  it("the first line has no balance before it: its column decides", () => {
    const s = readPages([page(
      [[30, "01-11-2026"], [80, "RAVI TEJA"], [380, "15,000.00", "end"], [560, "85,000.00", "end"]],
      [[30, "02-11-2026"], [80, "LAKSHMI SILKS"], [460, "25,000.00", "end"], [560, "1,10,000.00", "end"]],
      [[30, "03-11-2026"], [80, "SUNRISE CAFE"], [380, "400.00", "end"], [560, "1,09,600.00", "end"]],
    )]);
    expect(short(s)).toEqual(["2026-11-01 -15000", "2026-11-02 25000", "2026-11-03 -400"]);
  });

  it("the newest first, and every letter placed by itself", () => {
    const letters = (words: Word[]) => words.flatMap((w) => [...w.text].map((c, i) => ({ ...w, text: c, x: w.x + i * 5, end: w.x + i * 5 + 5 })));
    const s = readPages([letters(page(
      [[30, "02-11-2026"], [100, "LAKSHMI SILKS"], [460, "25,000.00", "end"], [560, "1,10,000.00", "end"]],
      [[30, "01-11-2026"], [100, "RAVI TEJA"], [380, "15,000.00", "end"], [560, "85,000.00", "end"]],
      [[30, "31-10-2026"], [100, "SUNRISE CAFE"], [380, "400.00", "end"], [560, "1,00,000.00", "end"]],
    ))]);
    expect(short(s)).toEqual(["2026-10-31 -400", "2026-11-01 -15000", "2026-11-02 25000"]);
    expect(s).toMatchObject({ closing: 110000, gaps: 0 });
    expect(s?.lines[2].text).toBe("LAKSHMI SILKS");
  });

  it("a letter with a date and a figure is not a statement; an empty page is nothing", () => {
    expect(readPages([page([[30, "Dear customer, your loan is approved"]])])).toBeNull();
    expect(readPages([[]])).toBeNull();
  });
});

describe("bankName", () => {
  it.each([
    ["UPI/DR/633112345678/RAVI TEJA/SBIN/ravi@ybl/Rent", "Ravi Teja"],
    ["UPI-RAVI TEJA-RAVI@YBL-YESB0YBLUPI-633112345678-RENT", "Ravi Teja"],
    ["TO TRANSFER-UPI/DR/633112345678/RAVI TEJ/YESB/ravi@ybl/Rent--", "Ravi Tej"],
    ["NEFT CR-SBIN0001234-LAKSHMI SILKS-N306261234567", "Lakshmi Silks"],
    ["BY TRANSFER-NEFT*HDFC0000001*N1*LAKSHMI SILKS--", "Lakshmi Silks"],
    ["SMS CHARGES", "SMS Charges"],
    ["Airtel Broadband", "Airtel Broadband"],
    ["633112345678", "633112345678"],
  ])("%s", (text, name) => expect(bankName(text)).toBe(name));
});

describe("bankGuess", () => {
  it("cash out of a machine is a transfer; charges and interest have their category", () => {
    expect(bankGuess("ATM WDL KAKINADA", true)).toEqual({ mode: "transfer" });
    expect(bankGuess("SMS CHRG JUL-SEP", true)).toEqual({ mode: "expense", category: "Taxes & fees" });
    expect(bankGuess("INT.PD:01-07-2026 to 30-09-2026", false)).toEqual({ mode: "income", category: "Interest" });
    expect(bankGuess("UPI/RAVI TEJA", true)).toEqual({ mode: "expense" });
    // 2026-12-26: a card's yearly fee was a transfer, a recharge a bank fee, and a salon cash for oneself.
    for (const fee of ["ATM ANNUAL CHARGES", "ATM AMC CHARGE", "DEBIT CARD FEE"]) expect(bankGuess(fee, true)).toEqual({ mode: "expense", category: "Taxes & fees" });
    for (const paid of ["UPI/JIO RECHARGE", "UPI/SELF CARE SALON"]) expect(bankGuess(paid, true)).toEqual({ mode: "expense" });
    for (const cash of ["CHQ PAID SELF", "SELF CHQ 000123", "CASH/SELF/KAKINADA"]) expect(bankGuess(cash, true)).toEqual({ mode: "transfer" });
    expect(bankGuess("UPI/RAVI TEJA", false)).toEqual({ mode: "income" });
  });
});
