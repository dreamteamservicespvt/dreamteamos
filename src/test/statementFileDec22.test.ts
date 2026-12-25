import { Blob as NodeBlob } from "node:buffer";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { deflateRawSync, gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { openStatement, StatementError } from "@/services/statementFile";
import type { BankStatement } from "@/utils/bankStatement";

/**
 * Opening a bank statement on the device (2026-12-22): the kind is told from the bytes, and each kind is read. The two old Excel files were
 * written by another program (xlwt), with invented people; one of them keeps its workbook in the "small pieces" of the format.
 */

// The first PDF loads the whole reader: two seconds here, more while the other tests keep the computer busy.
vi.setConfig({ testTimeout: 30_000 });
// The browser's Blob, which the test page lacks half of.
vi.stubGlobal("Blob", NodeBlob);
// The page asks for the reader's worker by its address; here that is a file.
vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url", () => ({ default: pathToFileURL(createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs")).href }));

const OLD_EXCEL = [
  "H4sIAAAAAAAC/+1YTWwTRxT+1rvrPxLHgaQlgNAqEhQI1LFdAhcwCYQkauIGm0JBldp1shJWnHW63rRKL/yGGxISJ1BViYoLFwoX2qggAScOSFTlgARCSuBWTkgg9QBx3zyvF7vNgUgt6s++1b6Z78",
  "3M+97uvJ3Z3Z/vNs+ev7JiDn+Q7ZAxXw7BX2OT6AxVQRTUXi6LarUM0ln25F8loSBNpF/FT413AmIOxXzPwYfLyk3SwGM6P8UE0kXT0N6i9HAMuiRi2EZawjdkiaCNo1rKeoT1Mtbfc89rrHew5RTr",
  "bdR3VjqIu6n0hq1OFn/ia+e2CITfH3jMA7bE0YrbIosPn5YqfVV0W3m98M9sWK004AJo3voM07D0wixaaAIv4EVZA55Xn9Qbmmd/u3YJZP+t3h5YwH7GpwBHUP6cE3waq/BCES0t+Ghir6WbJX3Ezh",
  "fN/nzJLlpTL9EjvcvJD0oAZLV08f0wsE8vTBraLt026EmuGcWmRmDnIeML6pCeHM8Z1rL6LhljXLfGSsuB/Xn70Kilf6UXtO7x4qRpa+sG0hltfSuwy5golvJ2vT0C9OgF3RwxHANlZpyi6YzH4vFY",
  "ojPRRYZNHcDHwwOxrmQyHk8kP9jctWVrLGOYdszSv8zvmMoVYgeMktajm2PaoD1KIxLCRaLqog1SGr3Yjb3YhDSS6EQX1QbRjQ+RRT+GMEC3NEt6kC0aZjTykhReNle9LKF7NZTVdvZ3Z/p6s2Gxif",
  "GiF61b9Bp5MWggPYomrjfzkhClbe3lxWe/DOWGU5+x5QhvdJXtcI2YQZRxVIygwRHu4edWsVVuYNzB+hh7Xcn1FaxbaB6pXDvc6lR2H+c+J7h1LfEkWe6l3qupr6P69NM9P66efpJaT/VLfXNft1y6",
  "nzqPduIcpfHiOI6N0kbp3FkhM6lqKTlL5yPWbX9aRoO+KJchlJ09vwmvEHbuh5AK8hGSXCQ796qCFEKyi1RCiov8hFQXBQj5XRQkFHBikBeIQeYYgk5/mWMIuUiuQyKGsItEDJQFuI7lhEQMuV/hxN",
  "yM9k6VvApWZQFWhVkbHF8Ksza6SK5DtawKs0YcVoVZK3zfnRQeb131O6zqAqwqszY5vlRmjbpIrkO1rCqzNjusKrN2zLy+1ocXv/UFsd23FFeFgbbK1xKGJ5544oknnnjyvxDxEifeBMQLl1L5sOBX",
  "soDzX+cVnfPeb5L/rGRQpMOmL6demFRamFpU/rwDVar6kt5wTPV/oZD9xG5hDDmOY2zR+UufM1Lt9bzxwOhf9wgtln9+MXH+zfy/A+BmOagAFgAA",
].join("");
const OLD_EXCEL_SMALL = [
  "H4sIAAAAAAAC/+1WTWwbVRCe/XPskDh2k1KSQrqKRP/S4thu015aN+lPEpGYYJcWEBKsk5VqxVmn6w0ovVAo4YaExAmEkIq49FLopW0ESMCJA1IRHJBAlZL2BiekVuLQxnxv9nlrlxzaS6HFs5rZ98",
  "2+NzP75r1578cr8eWzF3pW6C7aTxqtViMUqtMpkpliRKrEq9VqtaauNumhotvgVck68meARc5bZF6b9GhTjsp4PDLpMDl4u7RA90OPk6HUbCn3OEYTotVvH4d3l2aowHHM0P3SOlKV+v+513EdYWqS",
  "rN+qzMnd+19MUUSm6jFwG7gdHBXz5x8BFOccEHWCu8DreU0QbQA/Ae4G94A3gp8EPwXuBW8Cm80a869TJIwshgz6sv0HkXLO/QpWxBf6t7wuroFfoTnKlh3bfIA0zDFYiohhH6RCH0MTxXpS/V0POc",
  "Wyk+Xn3PMrlgdY8x7Lfei7rLxMVzLZ7Xvlin9R7eNvURJ2L/GYX1mTxPr9Xtxi3nxf8fsaNOQWrdJ/80Ov3kafia06Yju2a5WWsQVD0NysYmvdqG3xb8ym/sHqFVHa/mrUt6yh/0BFyT1N1dd4gS+i",
  "QN4UNRi9n5s76lpOxZryimVntFjxyu7CLRpWNshyizKdN7PlZ1Caj1mleds8ZHk2dnLdKFahXB88YZ9Eh+z8bMF2Oxu75OxZy52poFAfL3onpl3rDatkDs2W5x3P3DqWzZnbUM8P2XPlStFr1OMMGL",
  "ZKljNlSwVWZhLRDCQTyWQiNZAahGJnP9ELk2OJwXQ6mUyld+0e3LM3kbMdL+FarxcPLBRKiZfsijlsOTPmuDeNESlhIlUz0U1KFveSI3SUdlKW0jRAg2iN0xA9S3kapQkaw5TmIcdZY9KSCStpYWV3",
  "zQqOrvxE3jw4OpQbOZwXh5lf9GINRa+di0Eb5DQON9GOc0mI4Ri8de7PnyYKk5lXWXOawsHR+bTIIFXpLTECg6PcI8RfxdG5nXE/y7fZ6kZu97DsQh7x3jy5XjaOnOE+7/DXzfCTZvo5s6WuvRXtxT",
  "+ev9y7eD2zDe3zIyunus7/kjlLffA5jfHiOUM7lB3KRx8KWsrU3oosnVdZdv+jjIbVGL8jJG9SSgfdxgXAnw9BPlKBlABpcq58pANpATKA9ACFgIwAtQCFAhQGapExaGvEoHEMYdlf4xgiAdIakIih",
  "NUAiBnGB+RpXEo1jKPxOMuY49Q0YsCq86mt41dlrm7Sls9f2AGkNqN6rzl6j0qvOXn1/n74rLH53MSS9Gmt4Ndhrh7RlsNdYgLQGVO/VYK9x6dVgr/1Ld/71t3OfqGHar66ji0KBo/IOtTZvw/8/+h",
  "u6HDt8ABIAAA==",
].join("");

const short = (s: BankStatement) => s.lines.map((l) => `${l.date} ${l.amount} ${l.text}`);
const problem = (file: Blob, password?: string) => openStatement(file, password).then(() => "opened", (e) => (e instanceof StatementError ? e.problem : String(e)));
const text = (s: string) => new Blob([s]);

/** A zip with the given files, packed or not. */
function zip(files: Record<string, string>, packed: boolean): Blob {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content), data = packed ? deflateRawSync(raw) : raw, n = Buffer.from(name);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(packed ? 8 : 0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(packed ? 8 : 0, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(local, n, data); list.push(entry, n);
    at += 30 + n.length + data.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(names.length, 12); end.writeUInt32LE(at, 16);
  return new Blob([Buffer.concat([...parts, names, end])]);
}

const SHEET = '<worksheet><sheetData>'
  + '<row r="1"><c r="A1" t="inlineStr"><is><t>Statement</t></is></c></row>'
  + '<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="s"><v>1</v></c><c r="D3" t="s"><v>2</v></c><c r="E3" t="s"><v>3</v></c><c r="F3" t="s"><v>4</v></c></row>'
  + '<row r="4"><c r="A4" s="2"><v>46327</v></c><c r="B4" t="s"><v>5</v></c><c r="C4"/><c r="D4"><v>15000</v></c><c r="F4"><v>85000</v></c></row>'
  + '<row r="5"><c r="A5" s="2"><v>46328.58</v></c><c r="B5" t="s"><v>6</v></c><c r="E5"><v>25000.499999999996</v></c><c r="F5" t="str"><f>F4+E5</f><v>110000.50</v></c></row>'
  + '</sheetData></worksheet>';
const STRINGS = '<sst><si><t>Txn Date</t></si><si><t xml:space="preserve">Description </t></si><si><t>Debit</t></si><si><t>Credit</t></si><si><t>Balance</t></si>'
  + '<si><r><t>RAVI </t></r><r><t>&amp; SONS &lt;1&gt;</t></r><rPh sb="0" eb="1"><t>no</t></rPh></si><si><t>LAKSHMI SILKS &#8377;</t></si></sst>';

describe("Excel", () => {
  it.each([["in one piece", OLD_EXCEL], ["in small pieces", OLD_EXCEL_SMALL]])("an old file, its workbook %s", async (_, packed) => {
    const s = await openStatement(new Blob([gunzipSync(Buffer.from(packed, "base64"))]));
    expect(short(s)).toEqual(["2026-11-01 -15000 UPI/633112345678/Rent/ravi@ybl/Yes Bank Ltd", "2026-11-02 25000 NEFT-N306-LAKSHMI SILKS ₹", "2026-11-05 -118.5 SMS CHARGES"]);
    expect(s).toMatchObject({ closing: 109881.5, gaps: 0 });
  });

  it("a file with a password says so, the old kind and the new one", async () => {
    // Old: the workbook says it is locked. New: the packed file is hidden in the old wrapping, under another name.
    const old = gunzipSync(Buffer.from(OLD_EXCEL, "base64")), start = old.indexOf(Buffer.from([0x09, 0x08, 0x10, 0x00]));
    expect(start).toBeGreaterThan(0);
    const locked = Buffer.from(old);
    locked.writeUInt16LE(0x002f, start + 20); // the record after the first one
    expect(await problem(new Blob([locked]))).toBe("locked-sheet");
    const wrapped = Buffer.from(old), name = wrapped.indexOf(Buffer.from("Workbook", "utf16le"));
    expect(name).toBeGreaterThan(0);
    wrapped.write("EncryptedPackage", name, "utf16le");
    wrapped.writeUInt16LE(34, name + 64);
    expect(await problem(new Blob([wrapped]))).toBe("locked-sheet");
  });

  it.each([["packed", true], ["not packed", false]])("a new file, %s: numbers for days, shared and own words, the sheet with the movements", async (_, packed) => {
    const s = await openStatement(zip({ "xl/workbook.xml": "<workbook/>", "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>', "xl/worksheets/sheet2.xml": SHEET, "xl/sharedStrings.xml": STRINGS }, packed));
    expect(short(s)).toEqual(["2026-11-01 -15000 RAVI & SONS <1>", "2026-11-02 25000.5 LAKSHMI SILKS ₹"]);
    expect(s).toMatchObject({ closing: 110000.5, gaps: 0 });
  });

  it("a payment in the last minutes of a day stays on that day", async () => {
    const late = SHEET.replace("46328.58", "46328.998");
    expect(late).not.toBe(SHEET);
    expect(short(await openStatement(zip({ "xl/worksheets/sheet1.xml": late, "xl/sharedStrings.xml": STRINGS }, true)))[1]).toBe("2026-11-02 25000.5 LAKSHMI SILKS ₹");
  });

  it("the names other programs give the same parts", async () => {
    const named = (xml: string) => xml.replace(/<(\/?)(worksheet|sheetData|row|c|v|is|t|sst|si|r)\b/g, "<$1x:$2");
    expect(short(await openStatement(zip({ "xl/worksheets/sheet.xml": named(SHEET), "xl/sharedStrings.xml": named(STRINGS) }, true)))).toHaveLength(2);
  });

  it("a web page called .xls", async () => {
    const cells = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join("")}</tr>`;
    const s = await openStatement(text(`<html><body><table><tr><td colspan="3">Statement</td></tr>${cells("Date", "Particulars", "Debit", "Credit", "Balance")}${cells("01/11/2026", "RAVI&nbsp;TEJA", "15,000.00", "", "85,000.00")}${cells("02/11/2026", "LAKSHMI", "", "25,000.00", "1,10,000.00")}</table></body></html>`));
    expect(short(s)).toEqual(["2026-11-01 -15000 RAVI TEJA", "2026-11-02 25000 LAKSHMI"]);
  });
});

describe("text", () => {
  const CSV = "Date,Particulars,Debit,Credit,Balance\n01/11/2026,CAFÉ ₹,500,,99500\n02/11/2026,B,,100,99600";
  it.each([
    ["UTF-8", new Blob(["\ufeff" + CSV])],
    ["UTF-16", new Blob([Buffer.from("\ufeff" + CSV, "utf16le")])],
    ["Windows letters", new Blob([Buffer.from(CSV.replace(" ₹", ""), "latin1")])],
  ])("%s", async (_, file) => {
    const s = await openStatement(file);
    expect(short(s)[0]).toMatch(/^2026-11-01 -500 CAFÉ/);
    expect(s.closing).toBe(99600);
  });
});

describe("PDF", () => {
  const pdf = async (password?: string): Promise<Blob> => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", ...(password ? { encryption: { userPassword: password, ownerPassword: "owner", userPermissions: ["print"] } } : {}) });
    const line = (y: number, day: string, words: string, out: string, into: string, held: string) => {
      doc.setFontSize(8).text(day, 30, y).text(words, 100, y);
      if (out) doc.text(out, 380, y, { align: "right" });
      if (into) doc.text(into, 460, y, { align: "right" });
      doc.text(held, 550, y, { align: "right" });
    };
    doc.setFontSize(8).text("Statement from 01/11/2026 to 30/11/2026", 30, 40);
    line(60, "01/11/2026", "UPI/DR/6331/RAVI TEJA", "15,000.00", "", "85,000.00");
    doc.text("YESB/ravi@ybl", 100, 70);
    line(84, "02/11/2026", "NEFT LAKSHMI SILKS", "", "25,000.00", "1,10,000.00");
    doc.addPage();
    line(60, "05/11/2026", "SMS CHARGES", "118.50", "", "1,09,881.50");
    return new Blob([doc.output("arraybuffer")]);
  };

  it("two pages, and what the statement says about itself", async () => {
    const s = await openStatement(await pdf());
    expect(short(s)).toEqual(["2026-11-01 -15000 UPI/DR/6331/RAVI TEJA YESB/ravi@ybl", "2026-11-02 25000 NEFT LAKSHMI SILKS", "2026-11-05 -118.5 SMS CHARGES"]);
    expect(s).toMatchObject({ from: "2026-11-01", to: "2026-11-30", closing: 109881.5, gaps: 0 });
  });

  it("asks for a password, says when it is wrong, and opens with the right one", async () => {
    const locked = await pdf("ravi1234");
    expect(await problem(locked)).toBe("password");
    expect(await problem(locked, "nope")).toBe("wrong-password");
    expect((await openStatement(locked, "ravi1234")).lines).toHaveLength(3);
  });
});

describe("what cannot be read says so", () => {
  it("in its own words, and never throws anything else", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await problem(text("just a letter to the bank"))).toBe("unread");
    expect(await problem(text(""))).toBe("unread");
    expect(await problem(new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 0xff])]))).toBe("unread");
    expect(await problem(text("PK\u0003\u0004 broken"))).toBe("unread");
    expect(await problem(new Blob([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])]))).toBe("unread");
    expect(await problem(text("%PDF-1.4 broken"))).toBe("unread");
    expect(await problem({ size: 30 * 1024 * 1024 } as Blob)).toBe("big");
  });
});
