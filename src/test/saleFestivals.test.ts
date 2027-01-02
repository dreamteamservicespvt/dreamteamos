import { describe, expect, it } from "vitest";
import { boughtFestival, festivalCampaigns, festivalOptions, festivalsIn, nextFestival, packageListPrice, saleFestivals, saleListText } from "@/utils/saleFestivals";
import { FESTIVAL_CALENDAR, WISHES_FESTIVALS } from "@/utils/festivals";
import type { Lead, SaleDetail } from "@/types";

const at = (iso: string) => ({ seconds: Math.floor(Date.parse(iso) / 1000) });
const sale = (o: Record<string, unknown> & { festival?: string; businessName?: string }): SaleDetail => {
  const { festival, businessName, ...rest } = o;
  return { category: "wishes", packageKey: "15 Seconds + Poster", amount: 499, verificationStatus: "verified", submittedAt: at("2026-12-28T10:00:00"), requirement: { festival: festival ?? "", businessName: businessName ?? "" }, ...rest } as unknown as SaleDetail;
};
const lead = (phone: string, items: SaleDetail[], o: Partial<Lead> = {}): Lead =>
  ({ id: phone, phone: `+91${phone}`, displayName: "", status: "answered", saleDone: items.length > 0, saleItems: items, createdAt: at("2026-12-20T10:00:00"), lastUpdated: null, ...o } as unknown as Lead);
const keys = (t: string) => festivalsIn(t).map((f) => f.key);
const NOW = Date.parse("2027-01-02T12:00:00");

describe("one festival, every spelling", () => {
  it.each([
    ["new-year", ["New Year", "Happy New Year", "NEW YEAR 2027", "newyear", "Happy New Year wishes", "New Year's Eve", "new yr"]],
    ["sankranti", ["Sankranthi", "Sankranti", "Makar Sankranti", "sankrathi", "SANKRANTHI 2027", "Sakranti", "Makarsankranthi", "Pongal", "Sankaranthi"]],
    ["dasara", ["Dasara", "Dussehra", "Dusshera", "dasera", "Dussehra / Vijayadashami", "Vijaya Dasami"]],
    ["diwali", ["Diwali", "Deepavali", "Dipawali".replace("Dipa", "Deepa"), "Diwali / Lakshmi Puja"]],
    ["ganesh", ["Ganesh Chaturthi", "Vinayaka Chavithi", "Vinayaka Chaviti"]],
    ["ramzan", ["Eid ul-Fitr", "Ramzan", "Ramadan", "Ramjan"]],
    ["bakrid", ["Bakrid", "Eid ul-Adha (Bakrid)"]],
    ["rama-navami", ["Sri Rama Navami", "Ram Navami"]],
    ["ugadi", ["Ugadi", "Telugu New Year"]],
    ["christmas", ["Christmas", "X-mas", "Christmas Eve", "Merry Christmas"]],
  ])("%s", (key, texts) => { for (const t of texts) expect(keys(t), t).toEqual([key]); });

  it("both festivals of one video, and nothing for no festival", () => {
    expect(keys("Christmas & New Year")).toEqual(["new-year", "christmas"]);
    expect(keys("New Year and Sankranthi")).toEqual(["new-year", "sankranti"]);
    expect(keys("")).toEqual([]);
    expect(festivalsIn(undefined)).toEqual([]);
  });
  it("another people's new year is not 1 January, and an unlisted occasion keeps its words", () => {
    expect(keys("Parsi New Year (Navroz)")).not.toContain("new-year");
    expect(festivalsIn("birthday wishes")).toEqual([{ key: "birthday", label: "Birthday" }]);
    expect(keys("Happy Birthday")).toEqual(["birthday"]);
    expect(festivalsIn("సంక్రాంతి")).toHaveLength(1);
  });
  it("no listed festival is mistaken for two, or for another one", () => {
    for (const name of [...WISHES_FESTIVALS, ...FESTIVAL_CALENDAR.map((f) => f.name)]) expect(festivalsIn(name), name).toHaveLength(1);
    const same = new Map<string, string[]>();
    for (const name of WISHES_FESTIVALS) for (const k of keys(name)) same.set(k, [...(same.get(k) ?? []), name]);
    expect([...same.values()].filter((v) => v.length > 1)).toEqual([["Dasara", "Dussehra"]]);
  });
});

describe("the festival filter", () => {
  it("counts her sales by festival; a wishes sale without one is 'No festival', a promotional one is in no group", () => {
    const leads = [
      lead("9000000001", [sale({ festival: "New Year" }), sale({ festival: "Sankranthi" })]),
      lead("9000000002", [sale({ festival: "Happy New Year" })]),
      lead("9000000003", [sale({}), sale({ category: "promotional" })]),
      lead("9000000004", [sale({ category: "bulk_ads", bulkAdType: "wishes" })]),
    ];
    const options = festivalOptions(leads);
    expect(options[0]).toEqual({ key: "new-year", label: "New Year", count: 2 });
    expect(options.find((o) => o.key === "sankranti")?.count).toBe(1);
    expect(options[options.length - 1].key).toBe("none");
    expect(saleFestivals(sale({ category: "promotional" }))).toEqual([]);
  });
});

describe("already bought", () => {
  const leads = [
    lead("9000000001", [sale({ festival: "Sankranthi" })]),
    lead("9000000002", [sale({ festival: "Makar Sankranti", submittedAt: at("2026-01-08T10:00:00") })]),
    lead("9000000003", [sale({ festival: "Sankranti", verificationStatus: "rejected" })]),
    lead("9000000004", [sale({ festival: "New Year" })]),
  ];
  it("counts this season only: last year's Sankranti and a rejected sale are not this year's", () => {
    expect([...boughtFestival(leads, "sankranti", NOW)]).toEqual(["919000000001"]);
  });
  it("the festivals around today, with the right year", () => {
    expect(nextFestival(NOW)?.key).toBe("sankranti");
    const names = festivalCampaigns(NOW).map((f) => f.campaign);
    expect(names.slice(0, 1)).toEqual(["Christmas 2026"]);
    expect(names).toEqual(expect.arrayContaining(["New Year 2027", "Sankranti 2027", "Ugadi 2027"]));
    expect(names).not.toContain("New Year 2026");
  });
});

describe("the package price on the list", () => {
  it("is the price list's, whatever the client paid", () => {
    expect(packageListPrice(sale({ amount: 300 }))).toBe(499);
    expect(packageListPrice(sale({ packageKey: "30 Seconds + Poster", amount: 800 }))).toBe(999);
    expect(packageListPrice(sale({ packageKey: "45 Seconds + Poster" }))).toBe(1499);
    expect(packageListPrice(sale({ packageKey: "20 Seconds" }))).toBe(499);
    // The names of older sales.
    expect(["15 Seconds", "30 Seconds", "45 Seconds", "60 Seconds"].map((packageKey) => packageListPrice(sale({ packageKey })))).toEqual([499, 999, 1499, 1999]);
    expect(packageListPrice(sale({ packageKey: "Something old" }))).toBeNull();
    expect(packageListPrice(sale({ category: "bulk_ads", bulkAdType: "wishes", packageKey: "30 Seconds + Poster", amount: 9000 }))).toBe(999);
    expect(packageListPrice(sale({ packageKey: "custom", amount: 999 }))).toBeNull();
  });
});

describe("Copy list", () => {
  it("is exactly the owner's format: by package, one client once per package, the newest first", () => {
    const leads = [
      lead("9000000001", [sale({ businessName: "Ravi  Tiles", submittedAt: at("2026-12-20T10:00:00") }), sale({ submittedAt: at("2026-12-29T10:00:00") }), sale({ packageKey: "30 Seconds + Poster", amount: 700 })]),
      lead("9000000002", [sale({ submittedAt: at("2026-12-25T10:00:00") })], { displayName: "C12" }),
      lead("9000000003", [sale({ packageKey: "custom", amount: 650 })], { realName: "Sita" }),
      lead("9000000004", [sale({})], { frozen: true }),
      lead("9000000005", [sale({ verificationStatus: "rejected" })]),
    ];
    const rows = leads.flatMap((l) => (l.saleItems ?? []).map((item) => ({ lead: l, item })));
    expect(saleListText(rows)).toEqual({
      text: ["499 (2)", "1. Ravi Tiles - +919000000001", "2. +919000000002", "999 (1)", "1. Ravi Tiles - +919000000001", "Other (1)", "1. Sita - +919000000003"].join("\n"),
      clients: 3, leftOut: 2,
    });
    expect(saleListText([])).toEqual({ text: "", clients: 0, leftOut: 0 });
  });
});
