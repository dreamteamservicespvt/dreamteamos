/** The second list of the WhatsApp page and the photo of the enquiry book (2026-12-28). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Lead } from "@/types";
import { buildWaChats, waWhyNot } from "@/utils/waChats";
import { bookPhone, readBookRows, waLeadPeople } from "@/utils/waLeads";
import { isWaStop, waLeadName } from "@/utils/waOffers";

const lock = vi.hoisted(() => ({ fetchNumberLock: vi.fn(), claimNumber: vi.fn() }));
vi.mock("@/services/numberLock", () => lock);
import { addBookRows } from "@/services/enquiryBook";

const lead = (phone: string, more: object = {}) => ({ phone, displayName: "Ravi", createdAt: { seconds: 1 }, ...more }) as unknown as Lead;

describe("leads", () => {
  it("are hers, unsold, once each, newest first, and not a client", () => {
    const people = waLeadPeople([
      lead("+919000000001"), lead("9000000002", { createdAt: { seconds: 9 }, displayName: "C4" }), lead("+919000000001", { displayName: "Again" }),
      lead("+919000000003", { frozen: true }), lead("+919000000004", { saleDone: true }), lead("+919000000005"), lead("12"),
    ], new Set(["919000000005"]));
    expect(people).toEqual([{ phone: "919000000002", name: "" }, { phone: "919000000001", name: "Ravi" }]);
  });
  it("have a name only when it is one", () => {
    expect(["C1", "c 12", "9000000001", ""].map((displayName) => waLeadName({ displayName }))).toEqual(["", "", "", ""]);
    expect(waLeadName({ realName: "CK Sweets", displayName: "C1" })).toBe("CK Sweets");
    expect(waLeadName({ displayName: "రవి" })).toBe("రవి");
  });
  it("stand in their own list; a client stays a client; a stopped one gets nothing", () => {
    const chats = buildWaChats({ clients: [{ phone: "1", name: "A" }], leads: [{ phone: "1", name: "A" }, { phone: "2", name: "B" }], stopped: ["2", "77"], sent: [], replies: [], seen: {} });
    expect(chats.map((c) => [c.phone, c.lead, waWhyNot(c, "x")])).toEqual([["1", false, null], ["2", true, "No more offers"]]);
  });
  it("say stop only with the whole answer", () => {
    expect(["STOP", "stop.", "Please stop", "No more offers"].every(isWaStop)).toBe(true);
    expect(["bus stop", "don't stop", "stop by at 5", ""].some(isWaStop)).toBe(false);
  });
});

describe("the page of the book", () => {
  it("takes only a whole Indian mobile number", () => {
    expect(["90000 00001", "09000000001", "+91 90000-00001", "919000000001"].map(bookPhone)).toEqual(Array(4).fill("919000000001"));
    expect(["900000001", "90000000012", "9000?00001", "90000x0001", "0884 2345678", "1234567890", ""].map(bookPhone)).toEqual(Array(7).fill(null));
  });
  it("keeps a bad number to be corrected, a repeated one once, and survives a bad answer", () => {
    const rows = readBookRows(JSON.stringify({ rows: [{ name: " Ravi  K ", phone: "90000 00001", sure: true }, { phone: "9000000001" }, { name: "Sai", phone: "90000?0002", sure: true }, { phone: "9000000003", sure: false }, { phone: "-" }, { phone: "08842345678" }, null] }));
    expect(rows.map((r) => [r.name, r.phone, r.sure])).toEqual([["Ravi K", "9000000001", true], ["Sai", "90000?0002", false], ["", "9000000003", false], ["", "8842345678", false]]);
    expect(["", "sorry", "{}", "null", "[1]"].map(readBookRows)).toEqual([[], [], [], [], []]);
  });
});

describe("adding", () => {
  beforeEach(() => { lock.fetchNumberLock.mockReset().mockResolvedValue(null); lock.claimNumber.mockReset().mockResolvedValue({ kind: "created" }); });
  const row = (phone: string) => ({ id: phone, name: "Ravi", phone, sure: true });
  const add = (phones: string[], mine: string[] = []) => addBookRows({ uid: "k", name: "Kusuma" }, phones.map(row), new Set(mine), () => undefined);
  it("never takes a number a colleague has", async () => {
    lock.fetchNumberLock.mockResolvedValue({ ownerId: "s", ownerName: "Sai Durga" });
    expect(await add(["9000000001"])).toMatchObject([{ outcome: "taken", who: "Sai Durga" }]);
    expect(lock.claimNumber).not.toHaveBeenCalled();
  });
  it("adds the new ones, leaves hers, and one failure does not stop the rest", async () => {
    lock.claimNumber.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await add(["9000000001", "9000000002", "9000000003", "123"], ["919000000003"])).map((r) => r.outcome)).toEqual(["failed", "added", "yours", "failed"]);
    expect(lock.claimNumber).toHaveBeenLastCalledWith({ user: { uid: "k", name: "Kusuma" }, phone: "+919000000002", displayName: "Ravi" });
  });
});
