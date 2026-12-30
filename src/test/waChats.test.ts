import { describe, expect, it } from "vitest";
import { buildWaChats, filterWaChats, sortWaChats, waBold, waCanType, waDay, waHasGot, waListTime, waOfferOrder, waPlain, waSentWhen, waWhyNot } from "@/utils/waChats";

const at = (d: number, h = 10) => new Date(2026, 11, d, h).getTime();
const sent = (phone: string, atMs: number, status: any = "read", template = "dts_a") => ({ phone, name: "Sale name", template, text: "Hi", status, error: null, atMs });
const reply = (phone: string, atMs: number, id = `r${atMs}`) => ({ id, phone, name: "Reply name", text: "I'm interested", atMs });
const A = "919876543210", B = "919000000001", C = "919000000002";
const clients = [{ phone: A, name: "Asha Tiffins" }, { phone: B, name: "Bala Silvers" }, { phone: C, name: "Chitra" }];

describe("the chat list", () => {
  it("puts the newest message first and keeps the others in the book's order", () => {
    const chats = buildWaChats({ clients, sent: [sent(C, at(26))], replies: [], seen: {} });
    expect(chats.map((c) => c.phone)).toEqual([C, A, B]);
    expect(chats[1].last).toBeNull();
  });
  it("joins both sides in order of time and counts only what she has not seen", () => {
    const o = { clients, sent: [sent(A, at(25))], replies: [reply(A, at(26, 12)), reply(A, at(26, 9))] };
    const [a] = buildWaChats({ ...o, seen: {} });
    expect(a.messages.map((m) => m.out)).toEqual([true, false, false]);
    expect(a.last?.atMs).toBe(at(26, 12));
    expect([a.unread, a.replied, a.name]).toEqual([2, true, "Asha Tiffins"]);
    expect(buildWaChats({ ...o, seen: { [A]: at(26, 10) } })[0].unread).toBe(1);
  });
  it("keeps an answer whose sale is no longer in the book", () => {
    const chats = buildWaChats({ clients: [], sent: [], replies: [reply(A, at(26))], seen: {} });
    expect(chats[0].name).toBe("Reply name");
  });
  it("filters and searches together", () => {
    const chats = buildWaChats({ clients, sent: [], replies: [reply(A, at(26)), reply(B, at(25))], seen: { [B]: at(26) } });
    expect(filterWaChats(chats, "unread", "").map((c) => c.phone)).toEqual([A]);
    expect(filterWaChats(chats, "replied", "").map((c) => c.phone)).toEqual([A, B]);
    expect(filterWaChats(chats, "replied", "silver").map((c) => c.phone)).toEqual([B]);
    expect(filterWaChats(chats, "all", "90000 00002").map((c) => c.phone)).toEqual([C]);
  });
  it("lets her type for 24 hours after the client's last answer", () => {
    const [a, b] = buildWaChats({ clients, sent: [sent(B, at(20))], replies: [reply(A, at(25)), reply(A, at(24))], seen: {} });
    expect([waCanType(a, at(26, 9)), waCanType(a, at(26, 10)), waCanType(b, at(20))]).toEqual([true, false, false]);
  });
  it("lets a refused message be sent again, any other not", () => {
    const [a] = buildWaChats({ clients, sent: [sent(A, at(26), "failed"), sent(A, at(26), "queued", "dts_b")], replies: [], seen: {} });
    expect([waHasGot(a, "dts_a"), waHasGot(a, "dts_b"), waHasGot(a, "dts_c")]).toEqual([false, true, false]);
  });
  it("puts an offer in the customer book's order, not the last message's, and who already got it last", () => {
    const chats = buildWaChats({ clients, sent: [sent(A, at(26)), sent(C, at(28), "read", "dts_b")], replies: [], seen: {} });
    expect(chats.map((c) => c.phone)).toEqual([C, A, B]);
    expect(waOfferOrder(chats, [A, B, C], "dts_a").map((c) => c.phone)).toEqual([B, C, A]);
    expect(waOfferOrder(chats, [C, B], "dts_x").map((c) => c.phone)).toEqual([C, B]);
  });
  it("says when the client got it, so yesterday's hundred stand out from today's", () => {
    const [a] = buildWaChats({ clients, sent: [sent(A, at(26, 18))], replies: [], seen: {} });
    expect([at(26, 20), at(27, 9), at(29, 9)].map((now) => waSentWhen(a, "dts_a", now))).toEqual(["Already sent today", "Already sent yesterday", "Already sent on 26/12/2026"]);
  });
  it("counts the older New Year message as the new one, so nobody gets the offer twice", () => {
    const [a] = buildWaChats({ clients, sent: [sent(A, at(29), "read", "dts_new_year_2027")], replies: [], seen: {} });
    expect([waHasGot(a, "dts_new_year_offer_2027"), waWhyNot(a, "dts_new_year_offer_2027")]).toEqual([true, expect.stringMatching(/^Already sent /)]);
    expect([waHasGot(a, "dts_new_year_video_offer_2027"), waHasGot(a, "dts_new_year_2027_video_offer")]).toEqual([true, true]);
  });
});

describe("words of the page", () => {
  it("says the day as WhatsApp does", () => {
    const now = at(26, 0);
    expect([waDay(at(26, 0), now), waDay(at(25, 23), now), waDay(at(22), now), waDay(at(7), now)]).toEqual(["Today", "Yesterday", "Tuesday", "07/12/2026"]);
    expect(waListTime(at(26, 14), at(26, 15))).toBe("2:00 pm");
    expect(waListTime(at(25), now)).toBe("Yesterday");
  });
  it("makes *these words* bold and leaves a lone star alone", () => {
    expect(waBold("Get *50% off* now")).toEqual([{ text: "Get ", bold: false }, { text: "50% off", bold: true }, { text: " now", bold: false }]);
    expect(waPlain("Get *50% off*\n\nnow")).toBe("Get 50% off now");
    expect(waBold("2 * 3 * 4")).toEqual([{ text: "2 * 3 * 4", bold: false }]);
  });
});

describe("the owner's test phone", () => {
  const sent = [{ phone: "919121055512", name: "T", template: "dts_x", text: "Hi", status: "sent", error: null, atMs: 1 }, { phone: "919000000001", name: "C", template: "dts_x", text: "Hi", status: "sent", error: null, atMs: 1 }];
  const chats = buildWaChats({ tests: ["919121055512"], clients: [{ phone: "919121055512", name: "T" }, { phone: "919000000001", name: "C" }], sent: sent as never, replies: [], seen: {} });
  it("may get the same message again; a client may not", () => {
    expect(waWhyNot(chats.find((c) => c.phone === "919121055512")!, "dts_x")).toBeNull();
    expect(waWhyNot(chats.find((c) => c.phone === "919000000001")!, "dts_x")).toMatch(/^Already sent on /);
  });
});

describe("old to new, new to old", () => {
  it("follows the day they bought, whatever was written lately; strangers to the list come last", () => {
    const chats = buildWaChats({ clients, sent: [sent(C, at(26))], replies: [], seen: {} });
    expect(sortWaChats(chats, [A, B, C], "chats").map((c) => c.phone)).toEqual([C, A, B]);
    expect(sortWaChats(chats, [A, B, C], "old").map((c) => c.phone)).toEqual([A, B, C]);
    expect(sortWaChats(chats, [B, A], "new").map((c) => c.phone)).toEqual([B, A, C]);
  });
});

describe("numbers she copied", () => {
  it("cannot be ticked again for that message and stand below the others; another message is free", () => {
    const chats = buildWaChats({ clients, sent: [], replies: [], seen: {} }).map((c) => (c.phone === A ? { ...c, copied: { dts_a: Date.now() } } : c));
    expect(waWhyNot(chats[0], "dts_a")).toBe("Already copied today");
    expect(waWhyNot(chats[0], "dts_b")).toBeNull();
    expect(waOfferOrder(chats, [A, B, C], "dts_a").map((c) => c.phone)).toEqual([B, C, A]);
  });
});
