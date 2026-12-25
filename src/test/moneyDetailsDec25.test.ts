import { describe, expect, it } from "vitest";
import {
  asPhone, bankOfIfsc, byUse, cardBrand, checkDetail, detailLine, detailRows, findDetails, isCardNumber, isGstin, masked, neverKept, readDetails, readUpiLink, toDetail, upiLink, usualTitle, wholeText,
  type Detail, type DetailDraft,
} from "@/utils/moneyDetails";
import { seal, toKey, unseal } from "@/utils/moneySeal";
import { mendRow, readPicture, rowsOf, secretBoxes } from "@/utils/pictureDetails";
import { cleanGray } from "@/utils/pictureClean";
import { asksDetails } from "@/utils/nidhiAtHand";

// Made-up numbers: 4111… and 5555… are the card companies' own test numbers.
const only = (text: string) => { const r = readDetails(text); expect(r.drafts).toHaveLength(1); return r.drafts[0]; };

describe("a text becomes fields", () => {
  it("reads a bank's details as people send them", () => {
    expect(only("Name : Ravi Kumar\nA/c No : 1234 5678 901\nIFSC Code : HDFC0001234\nBranch : Kakinada")).toMatchObject({
      kind: "bank", title: "HDFC Bank 8901", fields: { name: "Ravi Kumar", number: "12345678901", ifsc: "HDFC0001234", bank: "HDFC Bank", branch: "Kakinada" },
    });
    expect(only("Account holder name - Dream Works\nAccount number 50200012345678\nifsc sbin0004321\nCurrent account\nUPI: dream.works@okaxis")).toMatchObject({
      kind: "bank", fields: { number: "50200012345678", ifsc: "SBIN0004321", type: "Current", upi: "dream.works@okaxis", bank: "State Bank of India", name: "Dream Works" },
    });
  });
  it("a label alone on its line has its value on the next one", () => {
    expect(only("Beneficiary Name\nSRI SAI TRADERS\nAccount Number\n309912345678\nIFSC\nUBIN0812345").fields).toMatchObject({ name: "SRI SAI TRADERS", number: "309912345678", ifsc: "UBIN0812345" });
  });
  it("without any label, and with a phone number beside it", () => {
    const d = only("ravi kumar\n30991234567\nUBIN0812345\n9848012345");
    expect(d.fields).toMatchObject({ number: "30991234567", ifsc: "UBIN0812345" });
  });
  it("a camera's O in an IFSC is its zero", () => { expect(only("A/c No: 123456789012\nIFSC: SBINO001234").fields.ifsc).toBe("SBIN0001234"); });
  it("a card, with the later date and the name in capitals; its CVV is left out and said", () => {
    const r = readDetails("HDFC BANK\n4111 1111 1111 1111\nVALID FROM 08/24 VALID THRU 08/29\nRAVI KUMAR\nCVV 123");
    expect(r.leftOut).toEqual(["CVV"]);
    expect(r.drafts).toEqual([{ kind: "card", title: "HDFC Bank card 1111", extras: [], fields: { name: "RAVI KUMAR", number: "4111111111111111", expiry: "08/29", bank: "HDFC Bank" } }]);
    expect(JSON.stringify(r)).not.toContain("123\"");
  });
  it("on one line, only the secret goes", () => {
    const r = readDetails("5555 5555 5555 4444 exp 11/28 cvv 987");
    expect(r.leftOut).toEqual(["CVV"]);
    expect(r.drafts[0].fields).toEqual({ number: "5555555555554444", expiry: "11/28" });
  });
  it("UPI, GST, PAN, an e-mail that is none of them", () => {
    expect(only("gpay: ravi@okhdfcbank\nravi@gmail.com")).toMatchObject({ kind: "upi", fields: { upi: "ravi@okhdfcbank" } });
    expect(only("Legal Name: DREAM WORKS\nGSTIN: 27AAPFU0939F1ZV\nAddress: 1 Main Road\nMumbai 400001")).toMatchObject({ kind: "gst", fields: { gstin: "27AAPFU0939F1ZV", name: "DREAM WORKS", address: "1 Main Road, Mumbai 400001" } });
    expect(only("PAN No: abcde1234f")).toMatchObject({ kind: "pan", fields: { pan: "ABCDE1234F" } });
  });
  it("an address with its PIN code is no secret PIN", () => {
    const r = readDetails("Address: 2-1-5, Gandhi Nagar\nKakinada\nPin code: 533003\nPhone: +91 98480 12345");
    expect(r.leftOut).toEqual([]);
    expect(r.drafts).toMatchObject([{ kind: "address", fields: { address: "2-1-5, Gandhi Nagar, Kakinada", pin: "533003", phone: "9848012345" } }]);
    expect(only("Ravi Kumar\n2-1-5 Gandhi Nagar\nKakinada 533003")).toMatchObject({ kind: "address", fields: { pin: "533003" } });
  });
  it("nothing in it gives nothing", () => { expect(readDetails("Hello, call me at 5")).toEqual({ drafts: [], leftOut: [] }); expect(readDetails("")).toEqual({ drafts: [], leftOut: [] }); });
  it("a long mess does not hang", () => { const t = Date.now(); readDetails("1234 5678 ".repeat(3000)); readDetails("a@".repeat(5000)); readDetails("Name ".repeat(3000)); expect(Date.now() - t).toBeLessThan(1500); });
});

describe("never kept", () => {
  it.each(["CVV: 123", "cvc 999", "ATM PIN 4821", "UPI pin: 482113", "mpin 1234", "PIN: 4821", "pin number", "OTP is 448213", "Net banking password: abc", "one time password 1"])("%s", (s) => expect(neverKept(s)).toBeTruthy());
  it.each(["Pin code 533003", "PIN: 533003", "Pincode - 533 003", "Pinnacle Towers", "Spinning mill", "Shopping 1234", "Optical house"])("%s is fine", (s) => expect(neverKept(s)).toBeNull());
  it("is refused when typed by hand, under any row", () => {
    const base: DetailDraft = { kind: "other", title: "Locker", fields: {}, extras: [{ label: "ATM pin", value: "4821" }] };
    expect(checkDetail(base)).toMatchObject({ problem: expect.stringContaining("never kept") });
    expect(checkDetail({ ...base, extras: [{ label: "Pin", value: "4821" }] })).toHaveProperty("problem");
    expect(checkDetail({ ...base, title: "Card cvv 123", extras: [{ label: "a", value: "b" }] })).toHaveProperty("problem");
    expect(checkDetail({ ...base, extras: [{ label: "Number", value: "12" }] })).toHaveProperty("ok");
  });
});

describe("checked", () => {
  it("numbers that check themselves", () => {
    expect(isCardNumber("4111111111111111")).toBe(true); expect(isCardNumber("4111111111111112")).toBe(false);
    expect(isGstin("27AAPFU0939F1ZV")).toBe(true); expect(isGstin("27AAPFU0939F1ZW")).toBe(false);
    expect(cardBrand("6521111111111111")).toBe("RuPay"); expect(bankOfIfsc("ICIC0000001")).toBe("ICICI Bank"); expect(asPhone("+91 98480-12345")).toBe("9848012345");
  });
  it("cleans, names, and says what is wrong and where", () => {
    expect(checkDetail({ kind: "bank", title: "", fields: { number: "1234 5678 9012", ifsc: "hdfc 0001234" }, extras: [] })).toEqual({ ok: { kind: "bank", title: "HDFC Bank 9012", fields: { number: "123456789012", ifsc: "HDFC0001234" }, extras: [] } });
    expect(checkDetail({ kind: "bank", title: "", fields: { number: "123456789012", ifsc: "HDFC1001234" }, extras: [] })).toMatchObject({ at: "ifsc" });
    expect(checkDetail({ kind: "card", title: "", fields: { number: "4111 1111 1111 1112" }, extras: [] })).toMatchObject({ at: "number" });
    expect(checkDetail({ kind: "card", title: "", fields: { number: "4111-1111-1111-1111", expiry: "8/2029" }, extras: [] })).toMatchObject({ ok: { fields: { expiry: "08/29" } } });
    expect(checkDetail({ kind: "other", title: "x", fields: {}, extras: [] })).toHaveProperty("problem");
  });
});

describe("shown and copied", () => {
  const bank: Detail = { id: "1", owner: "company", kind: "bank", title: "Main", fields: { name: "Dream Works", number: "123456789012", ifsc: "HDFC0001234" }, extras: [], photos: [] };
  const card: Detail = { id: "2", owner: "u", kind: "card", title: "My card", fields: { number: "4111111111111111", expiry: "08/29" }, extras: [], photos: [] };
  it("masks, spaces for the eye, copies the bare number", () => {
    const row = detailRows(bank)[1];
    expect(row).toMatchObject({ value: "123456789012", shown: "1234 5678 9012" }); expect(masked(row)).toBe("•••• 9012");
    expect(detailLine(bank)).toBe("•••• 9012 · HDFC0001234");
    expect(wholeText(bank)).toBe("Account holder: Dream Works\nAccount number: 123456789012\nIFSC: HDFC0001234");
  });
  it("a card's number is never in the text to send", () => { expect(wholeText(card)).toBe("Valid till: 08/29"); });
  it("a QR to be paid", () => {
    expect(upiLink("a.b@okaxis", "Dream Works", 500)).toBe("upi://pay?pa=a.b@okaxis&pn=Dream%20Works&am=500.00&cu=INR");
    expect(readUpiLink("upi://pay?pa=a.b@okaxis&pn=Dream%20Works&mc=0")).toMatchObject({ fields: { upi: "a.b@okaxis", name: "Dream Works" } });
    expect(readUpiLink("https://evil.example/pay?pa=a@b")).toBeNull();
  });
  it("found by words, the most used first", () => {
    expect(findDetails([bank, card], "hdfc 9012")).toEqual([bank]); expect(findDetails([bank, card], "card")).toEqual([card]); expect(findDetails([bank, card], "zz")).toEqual([]);
    // Of a masked number only what everybody sees: else it could be found out digit by digit.
    for (const [d, hidden, seen] of [[bank, ["1234567", "56789", "789012"], "HDFC0001234"], [card, ["41111", "4111111111111111"], "1111"]] as const) { for (const q of hidden) expect(findDetails([d], q)).toEqual([]); expect(findDetails([d], seen)).toEqual([d]); }
    expect(byUse([bank, card], { "2": 3 })).toEqual([card, bank]);
    expect(usualTitle({ kind: "upi", fields: { upi: "a@b" } })).toBe("UPI a@b");
    expect(toDetail("1", "u", { kind: "nope" })).toBeNull(); expect(toDetail("1", "u", { kind: "pan", fields: { pan: 5 } })).toMatchObject({ fields: {}, title: "PAN" });
  });
});

describe("the seal", () => {
  const b64 = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i * 7 % 256)));
  it("opens in its own place with its own key, nowhere else, and shows nothing", async () => {
    const key = await toKey(b64), s = await seal(key, "company", "d1", { n: "123456789012" });
    expect(JSON.stringify(s)).not.toContain("1234567");
    expect(await unseal(key, "company", "d1", s)).toEqual({ n: "123456789012" });
    expect(await unseal(key, "company", "d2", s)).toBeNull(); expect(await unseal(key, "u1", "d1", s)).toBeNull();
    expect(await unseal(await toKey(btoa("x".repeat(32))), "company", "d1", s)).toBeNull();
    expect((await seal(key, "company", "d1", 1)).iv).not.toBe((await seal(key, "company", "d1", 1)).iv);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
    await expect(toKey(btoa("short"))).rejects.toThrow();
  });
});

describe("read out of a photo", () => {
  const w = (text: string, x0: number, y0: number, wide = 60, tall = 20) => ({ text, x0, y0, x1: x0 + wide, y1: y0 + tall });
  it("words far apart on one line are one row, also in a photo that leans", () => {
    expect(rowsOf([w("5277", 500, 3), w("A/c", 0, 0), w("No", 70, 1), w("IFSC", 0, 40)])).toEqual(["A/c No 5277", "IFSC"]);
    expect(rowsOf([w("A/c", 0, 0), w("5277", 500, 50), w("IFSC", 0, 40), w("UBIN", 500, 90)], 0.1)).toEqual(["A/c 5277", "IFSC UBIN"]);
  });
  it("puts labels right and never a number", () => { expect(mendRow("[Alc No. 1951O5")).toBe("A/c No. 1951O5"); expect(mendRow("IFSC Gode SBIN O 001234")).toBe("IFSC Code SBIN0001234"); });
  it("readings that differ are marked, a card's check digit needs no second one", () => {
    const bank = (n: string) => [`A/c No: ${n}`, "IFSC: UBIN0204056"];
    const r = readPicture([bank("195145475277"), bank("195145475277"), bank("195145475217")]);
    expect(r.drafts[0].fields.number).toBe("195145475277"); expect(r.unsure).toEqual(["bank.number"]);
    const c = readPicture([["4111 1111 1111 1111", "VALID THRU 08/29"], ["4111 1111 1111 1711", "VALID THRU 08/29"]]);
    expect(c.drafts.find((d) => d.kind === "card")!.fields.number.replace(/\s/g, "")).toBe("4111111111111111"); expect(c.unsure).not.toContain("card.number");
  });
  it("finds where a CVV stands, and covers no other number", () => {
    expect(secretBoxes([w("CVV", 0, 0, 40), w("123", 60, 0, 40), w("4111", 0, 200), w("08/29", 300, 0)]).map((b) => b.text)).toEqual(["123"]);
    expect(secretBoxes([w("Branch", 0, 0), w("533", 70, 0)])).toEqual([]);
  });
  it("cleaning turns light letters on a dark card into dark on white", () => {
    const g = new Uint8Array(40 * 40).fill(40); for (let y = 18; y < 22; y++) for (let x = 5; x < 35; x++) g[y * 40 + x] = 230;
    const out = cleanGray(g, 40, 40, true);
    expect(out[20 * 40 + 20]).toBeLessThan(60); expect(out[2 * 40 + 2]).toBeGreaterThan(200);
  });
});

describe("asked of Nidhi", () => {
  it("opens the screen for a detail, not for a question about the book", () => {
    for (const t of ["bank details kavali", "naa UPI ID", "card number chupinchu", "my details"]) expect(asksDetails(t), t).toBe(true);
    for (const t of ["bank lo entha undi", "petrol 500 cash", "card bill 1200", "details of this month"]) expect(asksDetails(t), t).toBe(false);
  });
});
