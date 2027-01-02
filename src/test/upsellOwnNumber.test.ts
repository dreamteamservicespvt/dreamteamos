import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Selling a second thing to your own client.
 *
 * The reported failure: a member sold a client a Google listing in the morning, opened My Clients
 * in the afternoon to add a Wishes video, and was told "Gova Rajulapati sold to this client
 * recently — the number is frozen" — naming them to themselves. The freeze exists so nobody else
 * can take a client off the person who just sold to them; it was never meant to stop that person
 * adding another sale, which is the ordinary thing this business does all day and which My Leads
 * has always allowed.
 */

const lock = vi.fn();
const claim = vi.fn();
/** Is the lock's lead still one My Leads shows? Yes unless a test says otherwise. */
const working = vi.fn();

vi.mock("@/services/numberLock", () => ({
  fetchNumberLock: (...a: unknown[]) => lock(...a),
  claimNumber: (...a: unknown[]) => claim(...a),
  isWorkingLeadOf: (...a: unknown[]) => working(...a),
}));

const { startUpsell } = await import("@/services/upsell");

const me = { uid: "sales1", name: "Gova" };

beforeEach(() => { lock.mockReset(); claim.mockReset(); working.mockReset(); working.mockResolvedValue(true); });

describe("upselling a number the member already owns", () => {
  it("opens their existing lead even though their own sale froze it", async () => {
    lock.mockResolvedValue({
      ownerId: "sales1",
      ownerLeadId: "lead-1",
      saleFrozen: true,
      saleFrozenUntil: { seconds: Math.floor(Date.now() / 1000) + 86400 },
      saleById: "sales1",
      saleByName: "Gova",
    });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(result.ok).toBe(true);
    expect(result.leadId).toBe("lead-1");
  });

  /** The ordinary path must not write. Claiming a number that is already yours changes nothing. */
  it("does not touch the number lock when it is already theirs", async () => {
    lock.mockResolvedValue({ ownerId: "sales1", ownerLeadId: "lead-1" });

    await startUpsell({ user: me, phone: "+919949736381" });

    expect(claim).not.toHaveBeenCalled();
  });

  it("claims the number when it is not theirs yet", async () => {
    lock.mockResolvedValue(null);
    claim.mockResolvedValue({ kind: "created", leadId: "lead-new" });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(claim).toHaveBeenCalled();
    expect(result.leadId).toBe("lead-new");
  });

  /** Somebody else's freeze still holds — that is the protection working. */
  it("still refuses a number another member has just sold to", async () => {
    lock.mockResolvedValue({ ownerId: "sales2", ownerLeadId: "lead-2" });
    claim.mockResolvedValue({
      kind: "sale_frozen",
      saleByName: "Priya",
      until: new Date("2026-08-14T00:00:00"),
    });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("Priya");
  });

  it("refuses politely when there is no phone number to sell to", async () => {
    const result = await startUpsell({ user: me, phone: "" });
    expect(result.ok).toBe(false);
    expect(lock).not.toHaveBeenCalled();
  });

  /**
   * A lock that says the number is theirs but names no lead cannot be opened, and inventing one
   * would leave a duplicate for the number-lock machinery to reconcile later.
   */
  it("falls through to a claim when the lock names no lead", async () => {
    lock.mockResolvedValue({ ownerId: "sales1", ownerLeadId: null });
    claim.mockResolvedValue({ kind: "already_yours" });
    lock.mockResolvedValueOnce({ ownerId: "sales1", ownerLeadId: null });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(claim).toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });
});

/**
 * A sale from My Clients must land on a lead My Leads shows (2027-01-02, owner). The lock can keep
 * naming a lead that was closed (a duplicate resolved against it, a takeover): the sale was saved
 * there and was nowhere to be seen in My Leads.
 */
describe("the lock names a lead My Leads no longer shows", () => {
  it("does not open a closed lead; the claim says who has the number", async () => {
    lock.mockResolvedValue({ ownerId: "sales1", ownerLeadId: "lead-closed" });
    working.mockResolvedValue(false);
    claim.mockResolvedValue({ kind: "held_elsewhere", ownerName: "Priya" });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(working).toHaveBeenCalledWith("lead-closed", "sales1");
    expect(claim).toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Priya");
  });

  it("a deleted lead: the claim makes a fresh one in My Leads and the sale goes there", async () => {
    lock.mockResolvedValue({ ownerId: "sales1", ownerLeadId: "lead-gone" });
    working.mockResolvedValue(false);
    claim.mockResolvedValue({ kind: "created", leadId: "lead-fresh" });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(result.ok).toBe(true);
    expect(result.leadId).toBe("lead-fresh");
  });

  it("never hands back a lead that is with another member", async () => {
    lock.mockResolvedValue({ ownerId: "sales1", ownerLeadId: "lead-moved" });
    working.mockResolvedValue(false);
    claim.mockResolvedValue({ kind: "already_yours" });

    const result = await startUpsell({ user: me, phone: "+919949736381" });

    expect(result.ok).toBe(false);
    expect(result.leadId).toBeUndefined();
  });
});
