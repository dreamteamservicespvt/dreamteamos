import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead } from "@/types";

vi.mock("@/services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/notifications", () => ({ sendNotification: vi.fn() }));
vi.mock("@/services/activityLog", () => ({ logActivity: vi.fn() }));

const fs = await import("./memoryFirestore") as unknown as Record<string, (...a: never[]) => unknown>;
const {
  NO_CAMPAIGN, addNote, campaignChoices, campaignName, filterNotConverted, notConvertedRows, notConvertedText, readPastedLeads, statusFromNote,
} = await import("@/utils/notConverted");
const { addNotConverted, setLeadCampaign } = await import("@/services/notConverted");

const at = (iso: string) => ({ seconds: Math.floor(Date.parse(iso) / 1000) });
const lead = (phone: string, o: Partial<Lead> = {}): Lead =>
  ({ id: `l${phone}`, assignedTo: "u1", phone: `+91${phone}`, displayName: "", status: "not_answered", notes: "", saleDone: false, saleItems: [], createdAt: at("2026-12-20T10:00:00"), lastUpdated: at("2026-12-22T10:00:00"), ...o } as unknown as Lead);

describe("who is on the list", () => {
  const leads = [
    lead("9000000001", { displayName: "Ravi", notes: "asked price", campaigns: ["Sankranti 2027"], createdAt: at("2026-12-30T10:00:00") }),
    lead("9000000002", { status: "call_later" }),
    lead("9000000003", { status: "not_interested", campaigns: ["New Year 2027", "Sankranti 2027"] }),
    lead("9000000004", { status: "answered" }),
    lead("9000000005", { status: "not_called" }),
    lead("9000000006", { frozen: true }),
    lead("9000000007", { campaigns: ["Sankranti 2027"], notes: "later", saleDone: true, saleItems: [{ category: "wishes" }] as never }),
    lead("9000000008", { status: "answered", campaigns: ["Ugadi 2027"] }),
  ];
  const rows = notConvertedRows(leads);
  it("did not buy, is hers, newest first; a campaign keeps an answered lead on it", () => {
    expect(rows.map((r) => r.phone.slice(-1))).toEqual(["1", "2", "3", "8"]);
  });
  it("a number that buys on another of her leads leaves too, and its history stays on the lead", () => {
    const sold = lead("9000000001", { id: "x", saleDone: true, saleItems: [{ category: "wishes" }] as never });
    expect(notConvertedRows([...leads, sold]).map((r) => r.phone.slice(-1))).toEqual(["2", "3", "8"]);
    expect(leads[6]).toMatchObject({ campaigns: ["Sankranti 2027"], notes: "later" });
  });
  it("filters by campaign, by none, and by words or digits", () => {
    expect(filterNotConverted(rows, "Sankranti 2027", "")).toHaveLength(2);
    expect(filterNotConverted(rows, "New Year 2027", "")).toHaveLength(1);
    expect(filterNotConverted(rows, NO_CAMPAIGN, "")).toHaveLength(1);
    expect(filterNotConverted(rows, "all", "price")).toHaveLength(1);
    expect(filterNotConverted(rows, "all", "9000000003")).toHaveLength(1);
  });
  it("copies with a heading per campaign", () => {
    expect(notConvertedText(filterNotConverted(rows, "Sankranti 2027", ""), "Sankranti 2027"))
      .toBe("Sankranti 2027 (2)\n1. Ravi - +919000000001 - asked price\n2. +919000000003 - Not interested");
    expect(notConvertedText(rows, "all").split("\n").filter((l) => /\(\d+\)$/.test(l))).toEqual(["Sankranti 2027 (2)", "Ugadi 2027 (1)", "No campaign (1)"]);
  });
  it("one name per campaign", () => {
    expect(campaignName("sankranthi  2027")).toBe("Sankranti 2027");
    expect(campaignName("Sankranti 2027")).toBe("Sankranti 2027");
    expect(campaignName("Happy New Year 2027")).toBe("New Year 2027");
    expect(campaignName("Shop opening offer")).toBe("Shop opening offer");
    expect(campaignName("Summer Sale 2027")).toBe("Summer Sale 2027");
    const choices = campaignChoices(leads, Date.parse("2027-01-02T12:00:00"));
    expect(choices.filter((c) => c === "Sankranti 2027")).toHaveLength(1);
  });
});

describe("a pasted list", () => {
  it("reads number, name and what happened, however the number is written", () => {
    const { leads, bad, repeated } = readPastedLeads([
      "9876543210, Ravi Tiles, asked price, no reply", "+91 98765 43211, , call later", "91-98765-43212\tSita\tnot interested", "9876543213", "1. 09876543214, Gopi",
      "", "98765 4321, short", "0884 2345678, office", "number, name, what happened", "9876543210, , second note", "98765432101, too long", "9876543215 - Kiran Stores",
    ].join("\r\n"));
    expect(leads.map(({ phone, name, note }) => [phone, name, note])).toEqual([
      ["919876543210", "Ravi Tiles", "asked price, no reply\nsecond note"], ["919876543211", "", "call later"], ["919876543212", "Sita", "not interested"],
      ["919876543213", "", ""], ["919876543214", "Gopi", ""], ["919876543215", "Kiran Stores", ""],
    ]);
    expect(bad).toEqual(["98765 4321, short", "0884 2345678, office", "number, name, what happened", "98765432101, too long"]);
    expect(repeated).toBe(1);
  });
  it("takes the status from the note only when the note says it", () => {
    expect(["Not interested", "didn't lift", "no answer", "phone switched off", "call later", "will tell tomorrow", "asked price", "", "no reply"].map(statusFromNote))
      .toEqual(["not_interested", "not_answered", "not_answered", "not_answered", "call_later", "call_later", null, null, "not_answered"]);
  });
  it("adds a note under the old one and never cuts what was written", () => {
    expect(addNote("old", "new")).toBe("old\nnew");
    expect(addNote("Call Later please", "call later")).toBe("Call Later please");
    expect(addNote("x".repeat(995), "a new note")).toBe("x".repeat(995));
  });
});

describe("adding a pasted list", () => {
  const { doc, setDoc, getDoc, getDocs, collection, __reset } = fs as never as {
    doc: (db: unknown, c: string, id: string) => unknown; setDoc: (r: unknown, d: unknown) => Promise<void>; getDoc: (r: unknown) => Promise<{ data: () => Record<string, unknown>; exists: () => boolean }>;
    getDocs: (q: unknown) => Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>; collection: (db: unknown, c: string) => unknown; __reset?: () => void;
  };
  const put = (c: string, id: string, d: unknown) => setDoc(doc({}, c, id), d);
  beforeEach(() => { __reset?.(); });

  it("keeps the lock rules: sold is skipped, a colleague keeps hers, her own is updated, a free one is added", async () => {
    const mine = [
      lead("9100000001", { saleDone: true, saleItems: [{ category: "wishes" }] as never }),
      lead("9100000002", { status: "answered", notes: "old note", campaigns: ["New Year 2027"] }),
      lead("9100000003", { status: "call_later" }),
    ];
    for (const l of mine) await put("leads", l.id, l);
    await put("users", "u2", { name: "Sunitha", isActive: true });
    await put("leads", "c4", { ...lead("9100000004"), id: "c4", assignedTo: "u2" });
    await put("leads", "c5", { ...lead("9100000005"), id: "c5", assignedTo: "u2", saleDone: true, saleItems: [{ category: "wishes" }] });
    const { leads: pasted } = readPastedLeads("9100000001\n9100000002,,not interested\n9100000003,,not interested\n9100000004\n9100000005\n9100000006, New Shop, did not lift\n9100000007, , asked price");
    const told: number[] = [];
    const out = await addNotConverted({ uid: "u1", name: "Jyothika" }, pasted, "Sankranti 2027", mine, (n) => told.push(n));
    expect(out.map((r) => [r.lead.phone.slice(-1), r.outcome, r.who])).toEqual([
      ["1", "sold", undefined], ["2", "updated", undefined], ["3", "updated", undefined], ["4", "taken", "Sunitha"], ["5", "sold", "Sunitha"], ["6", "added", undefined], ["7", "added", undefined],
    ]);
    expect(told).toEqual([5, 7]);

    const two = (await getDoc(doc({}, "leads", mine[1].id))).data();
    expect(two).toMatchObject({ campaigns: ["New Year 2027", "Sankranti 2027"], notes: "old note\nnot interested", status: "not_interested", lastUpdated: mine[1].lastUpdated });
    expect((await getDoc(doc({}, "leads", mine[2].id))).data().status).toBe("call_later");
    expect((await getDoc(doc({}, "leads", mine[0].id))).data().campaigns).toBeUndefined();
    expect((await getDoc(doc({}, "leads", "c4"))).data()).toMatchObject({ assignedTo: "u2" });

    const all = (await getDocs(collection({}, "leads"))).docs.map((d) => ({ ...d.data(), id: d.id } as unknown as Lead));
    const six = all.find((l) => l.phone === "+919100000006")!;
    expect(six).toMatchObject({ assignedTo: "u1", displayName: "New Shop", notes: "did not lift", status: "not_answered", campaigns: ["Sankranti 2027"], isCustomEntry: true });
    expect(all.find((l) => l.phone === "+919100000007")).toMatchObject({ status: "answered", notes: "asked price" });
    expect((await getDoc(doc({}, "numberLocks", "919100000006"))).data()).toMatchObject({ ownerId: "u1", ownerLeadId: six.id });
    expect(all.filter((l) => l.phone === "+919100000004")).toHaveLength(1);
  });

  it("changing the campaign replaces only that one and is not a contact", async () => {
    const l = lead("9100000009", { campaigns: ["New Year 2027", "Sankranti 2027"] });
    await put("leads", l.id, l);
    await setLeadCampaign(l, "Sankranti 2027", "Ugadi 2027");
    expect((await getDoc(doc({}, "leads", l.id))).data()).toMatchObject({ campaigns: ["New Year 2027", "Ugadi 2027"], lastUpdated: l.lastUpdated });
    await setLeadCampaign(l, "Sankranti 2027", "");
    expect((await getDoc(doc({}, "leads", l.id))).data().campaigns).toEqual(["New Year 2027"]);
  });
});
