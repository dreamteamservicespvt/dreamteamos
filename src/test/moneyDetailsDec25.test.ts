import { describe, expect, it } from "vitest";
import {
  asPhone, bankOfIfsc, byUse, cardBrand, checkDetail, DETAIL_FIELDS, DETAIL_KINDS, detailLine, detailRows, findDetails, isCardNumber, isGstin, isIdentity, MAIN_FIELD, masked, neverKept, readDetails, readUpiLink, spokenSearch, withoutSecrets, toDetail, upiLink, usualTitle, wholeText,
  type Detail, type DetailDraft,
} from "@/utils/moneyDetails";
import { seal, toKey, unseal } from "@/utils/moneySeal";
import { isAadhaar, passportCheck } from "@/utils/papers";
import { cvvMayShow, gathered, isSettled, mendRow, readPicture, secretsIn } from "@/utils/pictureDetails";
import type { ReadLine } from "@/utils/textInPicture";
import { asksDetails } from "@/utils/nidhiAtHand";

// Made-up numbers: 4111… and 5555… are the card companies' own test numbers.
const secretPatches = (lines: ReadLine[]) => secretsIn(lines).patches;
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
  it("the first line alone is whose account it is, to be checked; a greeting, a bank or a photo's top line is not", () => {
    const rest = "\nState Bank of India\nA/c No 38123456789\nIFSC SBIN0001234";
    const r = readDetails(`Dream Team Services${rest}`);
    expect([r.drafts[0].fields.name, r.unsure]).toEqual(["Dream Team Services", ["bank.name"]]);
    for (const first of ["Hi sir", "Please pay here", "HDFC Bank", "My account details", "Kakinada", "Company: Dream Works 2 Ltd"]) {
      const no = readDetails(first + rest);
      expect([first, no.drafts[0].fields.name, no.unsure]).toEqual([first, undefined, undefined]);
    }
    const said = readDetails(`Dream Team Services${rest}\nName: Ravi Kumar`);
    expect([said.drafts[0].fields.name, said.unsure]).toEqual(["Ravi Kumar", undefined]);
    expect(readDetails(`Dream Team Services${rest}`, []).drafts[0].fields.name).toBeUndefined();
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
  it.each(["CVV: 123", "cvc 999", "ATM PIN 4821", "UPI pin: 482113", "mpin 1234", "PIN: 4821", "pin number", "OTP is 448213", "Net banking password: abc", "one time password 1", "cvv123", "CVV2:123", "OTP123456", "pin4821", "password123", "Passwords: abc"])("%s", (s) => expect(neverKept(s)).toBeTruthy());
  it.each(["Pin code 533003", "PIN: 533003", "PIN533003", "Pincode - 533 003", "Pinnacle Towers", "Spinning mill", "Shopping 1234", "Optical house"])("%s is fine", (s) => expect(neverKept(s)).toBeNull());
  it("goes with its value, also when that stands alone on the next line; the rest of the line stays", () => {
    const left = (text: string) => { const r = withoutSecrets(text); return [r.lines.map((l) => l.trim()).filter(Boolean).join("|"), r.leftOut.join()]; };
    expect(left("HDFC Bank\nCVV\n123\nRavi")).toEqual(["HDFC Bank|Ravi", "CVV"]);
    expect(left("ATM PIN\n\n4821\nRavi")).toEqual(["Ravi", "PIN"]);
    expect(left("Password\nabc@123\nRavi Kumar")).toEqual(["Ravi Kumar", "password"]);
    expect(left("Kakinada\nPIN\n533003")[0]).toContain("533003"); // an address
    expect(left("Exp 08/29 CVV 123")).toEqual(["Exp 08/29", "CVV"]);
    // Its value before the word (2026-12-26).
    expect(left("482113 is your OTP")).toEqual(["", "OTP"]);
    expect(left("482 113 is your OTP for a payment of Rs 5000. Valid for 10 minutes")).toEqual(["", "OTP"]);
    expect(left("SBI: 482113 is your OTP")).toEqual(["SBI:", "OTP"]);
    expect(left("4821 is your ATM PIN")).toEqual(["", "PIN"]);
    expect(left("4821 is my PIN")).toEqual(["", "PIN"]);
    expect(left("123 is the CVV")).toEqual(["", "CVV"]);
    expect(left("Exp 08/29 123 CVV")).toEqual(["Exp 08/29", "CVV"]);
    expect(left("4111 1111 1111 1111 123 CVV")).toEqual(["4111 1111 1111 1111", "CVV"]);
    expect(left("123 CVV 4821 ATM PIN")).toEqual(["", "CVV"]);
    expect(left("Secret@12 is my password")).toEqual(["", "password"]);
    expect(left("CVV (3 digits)\n123\nRavi")).toEqual(["Ravi", "CVV"]);
    // A lone number in front may be something else: then the next line is looked at, too.
    expect(left("Card ending 1111 CVV\n123")).toEqual(["Card ending", "CVV"]);
    expect(left("1) Password\nabc@123")).toEqual(["", "password"]);
    expect(left("482113 is your OTP\n533003")).toEqual(["533003", "OTP"]);
    // Nineteen digits that happen to add up are a card and its CVV; a card misread by one digit is one, too.
    for (const n of [102, 110, 128, 136, 144, 151, 169, 177, 185, 193, 123]) expect(left(`4111 1111 1111 1111 ${n} CVV`)).toEqual(["4111 1111 1111 1111", "CVV"]);
    expect(left("4111 1111 1111 1112 123 CVV")).toEqual(["4111 1111 1111 1112", "CVV"]);
    expect(left("3782 822463 10005 1234 CVV")).toEqual(["3782 822463 10005", "CVV"]);
    // A password before its word, whatever follows.
    for (const s of ["abc@123 password for net banking", "abc@123 password", "abc@123 password: net banking"]) expect(left(s)).toEqual(["", "password"]);
    expect(left("net banking abc@123 password")).toEqual(["net banking", "password"]);
    expect(left("Password for net banking\nabc@123")).toEqual(["", "password"]);
    expect(left("ravi@ybl password: abc@123")).toEqual(["ravi@ybl", "password"]);
    expect(left("Password hello\nSBIN0001234")).toEqual(["SBIN0001234", "password"]);
    // What is no secret stays.
    expect(left("4111 1111 1111 1111 CVV\n123")).toEqual(["4111 1111 1111 1111", "CVV"]);
    expect(left("A/c 123456789012 ATM PIN 4821")).toEqual(["A/c 123456789012", "PIN"]);
    expect(left("Kakinada 533003 ATM PIN 4821")).toEqual(["Kakinada 533003", "PIN"]);
    expect(left("Call 98480 12345 OTP")[0]).toBe("Call 98480 12345");
    expect(left("PIN: 533003")).toEqual(["PIN: 533003", ""]);
    expect(left("HDFC net banking password\nabc123\nRavi")).toEqual(["HDFC net banking|Ravi", "password"]);
    const r = readDetails("4111 1111 1111 1111\nExp 08/29\nCVV\n123\nATM PIN\n4821");
    expect(r.drafts[0]).toMatchObject({ kind: "card", fields: { number: "4111111111111111", expiry: "08/29" } });
    expect(JSON.stringify(r.drafts)).not.toMatch(/\b123\b|4821/);
    expect(r.leftOut).toEqual(["CVV", "PIN"]);
  });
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
  // A line as the reader gives it: where it stands, and how sure it was of each letter.
  const at = (text: string, x: number, y: number, sure = 0.98, tall = 10): ReadLine => ({ text, cx: x + text.length * tall / 2, cy: y, ux: 1, uy: 0, half: text.length * tall / 2, tall, sure, least: sure, at: [...text].map((_, i) => (i + 0.5) / text.length), each: [...text].map(() => sure) });
  const passbook = (number = 0.98) => [at("Union Bank of India", 0, 20), at("Name", 0, 80), at("RAVI KUMAR VARMA", 300, 80), at("Account No", 0, 120), at("195145475277", 300, 120, number), at("IFSC", 0, 160), at("UBIN0204056", 300, 160)];
  it("a passbook: label and value far apart, all of it certain, so it is kept without a question", () => {
    const r = readPicture(passbook()), [f] = gathered([r]);
    expect(f.draft).toMatchObject({ kind: "bank", fields: { number: "195145475277", ifsc: "UBIN0204056", name: "RAVI KUMAR VARMA" } });
    expect(f.unsure).toEqual([]); expect(isSettled(f)).toBe(true);
  });
  it("a number that was not read well is pointed at, and never kept by itself", () => {
    const [f] = gathered([readPicture(passbook(0.62))]);
    expect(f.unsure).toContain("bank.number"); expect(isSettled(f)).toBe(false);
  });
  it("a number too blurred to read is left empty: better nothing than a guess", () => {
    const [f] = gathered([readPicture(passbook(0.4))]);
    expect(f.draft.fields.number).toBeUndefined(); expect(isSettled(f)).toBe(false);
  });
  it("a second photo makes certain what the first left open, and nothing is there twice", () => {
    const all = gathered([readPicture(passbook(0.62)), readPicture(passbook(0.62))]);
    expect(all).toHaveLength(1); expect(all[0].shots).toEqual([0, 1]); expect(all[0].unsure).toEqual([]); expect(isSettled(all[0])).toBe(true);
  });
  it("two different accounts stay two", () => {
    const two = passbook(); two[4] = at("195145479999", 300, 120);
    expect(gathered([readPicture(passbook()), readPicture(two)])).toHaveLength(2);
  });
  it("the number of one person and the IFSC of another are never one account", () => {
    const page = (...rows: [string, string][]) => readPicture([at("Union Bank of India", 0, 20), ...rows.flatMap(([l, v], i) => [at(l, 0, 80 + i * 40), at(v, 300, 80 + i * 40)])]);
    const number: [string, string] = ["Account No", "195145475277"], code: [string, string] = ["IFSC", "UBIN0204056"];
    expect(gathered([page(["Name", "RAVI KUMAR"], number), page(["Name", "ANIL VARMA"], code)])).toHaveLength(2);
    const [same] = gathered([page(["Name", "RAVI KUMAR"], number), page(["Name", "RAVI KUMAR VARMA"], code)]);
    expect(same.draft.fields).toMatchObject({ number: "195145475277", ifsc: "UBIN0204056" }); expect(same.unsure).toEqual([]);
    const all = gathered([page(number), page(code)]);
    expect(all).toHaveLength(1); expect(all[0].unsure).toContain("bank.ifsc"); expect(isSettled(all[0])).toBe(false);
  });
  it("the back of a card goes with its front, and its CVV is covered", () => {
    const front = [at("HDFC BANK", 0, 20), at("4111 1111 1111 1111", 0, 120, 0.98, 14), at("VALID THRU 08/29", 0, 160), at("RAVI KUMAR", 0, 200)], back = [at("AUTHORISED SIGNATURE", 0, 20), at("123", 500, 60)];
    const all = gathered([readPicture(front), readPicture(back)]);
    expect(all).toHaveLength(1); expect(all[0].draft.fields.number).toBe("4111111111111111"); expect(all[0].shots).toEqual([0, 1]);
    expect(secretPatches(back)).toHaveLength(1); expect(secretPatches(front)).toHaveLength(0);
    expect(JSON.stringify(all)).not.toMatch(/\b123\b/);
  });
  it("a card's side with the CVV, where none was found, is looked at by a person first", () => {
    const front = [at("HDFC BANK", 0, 20), at("4111 1111 1111 1111", 0, 120, 0.98, 14), at("VALID THRU 08/29", 0, 160)], back = [at("AUTHORISED SIGNATURE", 0, 20)], pan = [at("INCOME TAX DEPARTMENT", 0, 20), at("ABCPE1234F", 0, 80)];
    const shot = (lines: ReadLine[], failed = false) => ({ ...readPicture(failed ? [] : lines), failed, covered: secretsIn(lines).sure, missed: secretsIn(lines).missed });
    const open = (...shots: ReturnType<typeof shot>[]) => gathered(shots).map((f) => cvvMayShow(f, shots));
    expect(open(shot(front))).toEqual([false]);
    expect(open(shot(front), shot([...back, at("123", 500, 60)]))).toEqual([false]);
    expect(open(shot(front), shot(back))).toEqual([true]); // nothing covered on its back
    expect(open(shot(front), shot([at("Customer care", 0, 20)]))).toEqual([true]); // nothing on it says what it is
    expect(open(shot(front), shot(back, true))).toEqual([true]); // not read at all
    expect(open(shot([...front, ...back]))).toEqual([true]); // all on one side
    expect(open(shot(passbook()), shot(passbook(), true))).toEqual([true]);
    expect(open(shot(front), shot(pan), shot(back)).some(Boolean)).toBe(true); // wherever the stray back went
    expect(open(shot(passbook()), shot([at("Page 2", 0, 20)]))).toEqual([false]);
  });
  it("an American Express has four digits on its front, and they are covered", () => {
    const amex = [at("AMERICAN EXPRESS", 0, 20), at("3782 822463 10005", 0, 120, 0.98, 14), at("1234", 500, 60)];
    expect(secretPatches(amex)).toHaveLength(1); expect(secretsIn(amex)).toMatchObject({ sure: true, missed: false });
    // Its number read in three pieces: the first four are not the code.
    expect(secretsIn([amex[0], at("3782", 0, 120), at("822463", 200, 120), at("10005", 400, 120)])).toMatchObject({ patches: [], missed: true });
    expect(secretPatches([at("195145475277", 0, 0), at("0533", 400, 0)])).toEqual([]);
  });
  it("an American Express without its code found asks somebody to look, whatever else was covered", () => {
    const front = [at("AMERICAN EXPRESS", 0, 20), at("3782 822463 10005", 0, 120, 0.98, 14)];
    expect(secretsIn(front).missed).toBe(true);
    expect(secretsIn([at("3782 822463 10006", 0, 120)]).missed).toBe(true); // one digit misread, no name on it
    expect(secretsIn([...front, at("2019", 300, 200)])).toMatchObject({ sure: false, missed: true }); // member since
    expect(secretsIn([...front, at("1234", 500, 60)])).toMatchObject({ sure: true, missed: false }); // above the number, to the right
    // Any other four are covered, and somebody looks: a code that begins like a card, a piece of a number, under it, left of it, two of them, no number read.
    for (const more of [[at("3456", 500, 60)], [at("1800", 500, 60)], [at("1234", 500, 200)], [at("1234", -400, 60)], [at("1234", 500, 60), at("5678", 500, 200)]])
      expect(secretsIn([...front, ...more])).toMatchObject({ sure: false, missed: true, patches: more.map(() => expect.anything()) });
    expect(secretsIn([front[0], at("1234", 500, 60)])).toMatchObject({ sure: false, missed: true });
    expect(secretsIn([...front, at("CID 3456", 500, 200)])).toMatchObject({ sure: true, missed: false }); // its word beside it
  });
  it("another lone number on a card's back is covered, but not taken for the CVV", () => {
    const back = [at("AUTHORISED SIGNATURE", 0, 20)];
    expect(secretsIn([...back, at("533", 0, 900)])).toMatchObject({ sure: false, missed: true });
    expect(secretsIn([...back, at("1800 209", 0, 60)])).toMatchObject({ sure: false, missed: true });
    expect(secretsIn([...back, at("533", 0, 900)]).patches).toHaveLength(1);
    expect(secretsIn([...back, at("1111 123", 0, 60)])).toMatchObject({ sure: true, missed: false });
    expect(secretsIn([...back, at("CVV 123", 0, 900)])).toMatchObject({ sure: true, missed: false });
    // A card of today has number and CVV on its back, without any word beside it.
    const today = [at("4111 1111 1111 1111", 0, 120, 0.98, 14), at("VALID THRU 08/29", 0, 160), at("If found please return to HDFC Bank", 0, 300)];
    expect(secretsIn([today[0], at("123", 500, 130), ...today.slice(1)])).toMatchObject({ sure: true, missed: false });
    expect(secretsIn(today)).toMatchObject({ patches: [], missed: true });
    // Said to be found = covered, always.
    const unsigned = secretsIn([at("NOT VALID UNLESS SIGNED", 0, 20), at("123", 500, 60)]);
    expect(unsigned.sure).toBe(true); expect(unsigned.patches).toHaveLength(1);
  });
  it("what is kept already is filled up and not kept twice; what a person wrote stays", () => {
    const had = { id: "a", owner: "company", photos: ["p"], kind: "bank" as const, title: "Shop account", extras: [], fields: { number: "195145475277", ifsc: "UBIN0204056", name: "Ravi" } };
    const [f] = gathered([readPicture(passbook())], [had]);
    expect(f.had?.id).toBe("a"); expect(f.draft.title).toBe("Shop account"); expect(f.draft.fields.name).toBe("Ravi"); expect(f.draft.fields.bank).toMatch(/Union Bank/);
  });
  it("puts labels right and never a number", () => { expect(mendRow("IFSC Gode SBIN O 001234")).toBe("IFSC Code SBIN0001234"); });
  it("a branch code or a lone year is not taken for a CVV", () => { expect(secretPatches([at("Branch 533", 0, 0), at("533", 400, 0)])).toEqual([]); });
});

describe("the papers", () => {
  const aadhaar = (d: string) => ["Government of India", "Ravi Kumar Varma", "DOB: 25/08/1990", "MALE", d];
  it("Aadhaar: only a number whose check digit is right", () => {
    expect(isAadhaar("234567890124")).toBe(true); expect(isAadhaar("234567890123")).toBe(false); expect(isAadhaar("123456789012")).toBe(false);
    expect(readDetails(aadhaar("2345 6789 0124").join("\n")).drafts[0]).toMatchObject({ kind: "aadhaar", fields: { number: "234567890124", dob: "25/08/1990", gender: "Male" } });
  });
  it("passport: the check digits of its two coded lines", () => { expect(passportCheck("L898902C3")).toBe("6"); expect(passportCheck("L898902C<")).toBe("3"); expect(passportCheck("690806")).toBe("1"); });
  it("identity papers are only one's own unless they say otherwise", () => { for (const k of ["pan", "aadhaar", "passport", "licence", "voter"] as const) expect(isIdentity(k), k).toBe(true); expect(isIdentity("bank")).toBe(false); });
  it("the customer ID never goes out with the rest", () => {
    const text = wholeText({ kind: "bank", title: "x", extras: [], fields: { number: "195145475277", ifsc: "UBIN0204056", cif: "84039097252" } });
    expect(text).toContain("195145475277"); expect(text).not.toContain("84039097252");
  });
  it("every kind has its look and its fields", () => { for (const k of DETAIL_KINDS) { expect(DETAIL_FIELDS[k.key], k.key).toBeDefined(); expect(MAIN_FIELD[k.key], k.key).toBeDefined(); } });
});

describe("asked for by voice", () => {
  const all = [
    { kind: "bank" as const, title: "State Bank of India 5277", extras: [], fields: { bank: "State Bank of India", number: "195145475277", ifsc: "SBIN0001234" } },
    { kind: "card" as const, title: "HDFC Bank debit card 1111", extras: [], fields: { bank: "HDFC Bank", number: "4111111111111111", type: "Debit (ATM)" } },
    { kind: "pan" as const, title: "PAN Ravi", extras: [], fields: { pan: "ABCPV1234F", name: "Ravi" } },
  ];
  it("the words around it fall away, and one is left", () => {
    for (const [said, want] of [["my SBI account number", 0], ["show my ATM card", 1], ["naa PAN number kavali", 2], ["HDFC debit card", 1]] as const)
      expect(findDetails(all, spokenSearch(said)).map((d) => all.indexOf(d)), said).toEqual([want]);
  });
  it("only filler words look for nothing", () => { expect(spokenSearch("show my details")).toBe(""); });
});

describe("asked of Nidhi", () => {
  it("opens the screen for a detail, not for a question about the book", () => {
    for (const t of ["bank details kavali", "naa UPI ID", "card number chupinchu", "my details"]) expect(asksDetails(t), t).toBe(true);
    for (const t of ["bank lo entha undi", "petrol 500 cash", "card bill 1200", "details of this month"]) expect(asksDetails(t), t).toBe(false);
  });
});
