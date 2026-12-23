import { describe, expect, it } from "vitest";
import { askedToSave, figuresIn, numbersOf, saidDrafts, saidSaved, strangeFigures } from "@/utils/nidhiWords";
import type { Draft } from "@/utils/nidhiDrafts";

const names: Record<string, string> = { cash: "Cash", dts: "DTS" };
const nameOf = (id: string) => names[id] ?? "";
const draft = (more: Partial<Draft> = {}): Draft => ({ kind: "expense", amount: 350, date: "2026-12-23", category: "Food & refreshments", description: "Tea", accountId: "cash", guessed: {}, ...more });

describe("what the app says in her name", () => {
  it("one expense: what, how much, from where, and the question", () => {
    for (let turn = 0; turn < 6; turn++) {
      const said = saidDrafts([draft()], null, nameOf, turn);
      expect(said).toMatch(/Tea/); expect(said).toMatch(/₹350/); expect(said).toMatch(/Cash nunchi/); expect(askedToSave(said)).toBe(true);
    }
    expect(saidDrafts([draft()], null, nameOf, 0)).not.toBe(saidDrafts([draft()], null, nameOf, 1));
  });
  it("asks only for what is missing", () => {
    expect(saidDrafts([draft({ amount: null, description: "Petrol" })], "amount", nameOf, 0)).toBe("Petrol ki entha ayyindi?");
    expect(saidDrafts([draft(), draft({ amount: null, description: "Petrol" })], "amount", nameOf, 0)).toBe("Petrol ki entha ayyindi?");
    expect(saidDrafts([draft({ kind: "income", amount: null })], "amount", nameOf, 0)).toMatch(/Entha/);
    expect(saidDrafts([draft({ accountId: "" })], "account", nameOf, 0)).toBe("Ye account nunchi?");
    expect(saidDrafts([draft({ kind: "transfer", toId: "" })], "to", nameOf, 0)).toMatch(/Ye account ki/);
  });
  it("several: how many, and what they come to, spent and received apart", () => {
    const said = saidDrafts([draft(), draft({ amount: 0.1 }), draft({ amount: 0.2 }), draft({ kind: "income", amount: 5000 })], null, nameOf, 0);
    expect(said).toMatch(/4 entries/); expect(said).toMatch(/kharchu ₹350\.3/); expect(said).toMatch(/vachindi ₹5,000/);
  });
  it("the same payment twice, and a sale that came by itself, are asked about", () => {
    expect(saidDrafts([draft({ twin: { key: "x", auto: false } })], null, nameOf, 0)).toMatch(/already undi/);
    expect(saidDrafts([draft({ kind: "income", twin: { key: "x", auto: true } })], null, nameOf, 0)).toMatch(/sale nunchi already/);
  });
  it("a transfer names both ends; income says who it came from", () => {
    expect(saidDrafts([draft({ kind: "transfer", accountId: "dts", toId: "cash", amount: 5000 })], null, nameOf, 0)).toBe("DTS nunchi Cash ki ₹5,000. Save cheyyana?");
    expect(saidDrafts([draft({ kind: "income", party: "Ramesh", accountId: "dts" })], null, nameOf, 0)).toMatch(/Ramesh nunchi ₹350/);
  });
  it("after saving: that it is saved and no figure (the balance is on the screen), never a letter of Telugu script", () => {
    const line = { kind: "expense" as const, amount: 350, what: "Tea", category: "Food & refreshments", account: "Cash" };
    expect(saidSaved([line], 0)).toBe("Save ayyindi.");
    expect(saidSaved([line, line, line], 0)).toBe("Moodu save ayyayi.");
    for (const lines of [[line], [line, line], [{ ...line, kind: "income" as const }], Array(12).fill(line)]) for (let turn = 0; turn < 4; turn++) expect(saidSaved(lines, turn)).not.toMatch(/[\d₹\u{0C00}-\u{0C7F}]/u);
  });
});

describe("did she ask to save?", () => {
  it.each(["సేవ్ చేయనా?", "క్యాష్ నుండి మూడు వందల యాభై, టీ కి పెట్టాను. సేవ్ చేసేయనా?", "సేవ్ చేయమంటారా?", "Save cheyyana?", "కరెక్టేనా?", "ఓకే నా?", "add cheyyana"])("yes: %s", (s) => expect(askedToSave(s)).toBe(true));
  it.each(["పెట్రోల్ కి ఎంత ఇచ్చారు?", "సేవ్ అయ్యింది.", "Save chesanu", "ఈ నెల ఎక్కువ ఖర్చు యాడ్స్ మీదే."])("no: %s", (s) => expect(askedToSave(s)).toBe(false));
});

describe("figures", () => {
  it("reads amounts, not days, counts or shares", () => {
    expect(figuresIn("Ee nela ₹84,200 ayyindi, 12 entries, 23 Dec varaku, 40% ads")).toEqual([84200]);
    expect(figuresIn("dadapu 2.1 lakhs, inka Rs 350, 5 velu")).toEqual([210000, 350, 5000]);
  });
  it("numbers of a tool's answer, at any depth", () => {
    expect(numbersOf({ total: "₹2,12,345 (…)", accounts: { Cash: "₹11,800", DTS: 7 } })).toEqual(expect.arrayContaining([212345, 11800, 7]));
  });
  it("a figure nobody gave is found; a rounded one and a difference are fine", () => {
    const known = numbersOf({ spent: "₹84,200", received: "₹2,12,345" });
    expect(strangeFigures("₹84,200 kharchu", known)).toEqual([]);
    expect(strangeFigures("dadapu 2.1 lakhs vachayi", known)).toEqual([]);
    expect(strangeFigures("₹1,28,145 migilindi", known)).toEqual([]);
    expect(strangeFigures("Cash lo ₹45,000 undi", known)).toEqual([45000]);
    expect(strangeFigures("bagundi!", known)).toEqual([]);
  });
});
