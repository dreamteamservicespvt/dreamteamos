/**
 * 2026-12-19 — Social Media's five piles (Ongoing / Paused / Expired / Off / Old clients) and the client's word
 * (note, going on, Off). Pure rules: `utils/smmLifecycle`, `utils/smmClientWord`.
 */
import { describe, expect, it } from "vitest";
import { clientKeyOf, isLeavingAfterThisMonth, latestClientNote, lifecycleOf, oldClientMonths } from "@/utils/smmLifecycle";
import { clientWordPatch, clientWordProblem, isMarkedOff, SMM_CLIENT_NOTES_LIMIT } from "@/utils/smmClientWord";
import type { SmmCampaign } from "@/types/smm";
import { month } from "./smmMonthFixtures";

// month(): 15 Oct → 15 Nov 2026 (15 Nov is the renewal day).
const m = (over: Record<string, unknown> = {}) => month(over) as unknown as SmmCampaign;
const RUNNING = "2026-10-25";
const ENDED = "2026-11-20";
const actor = { uid: "sita", name: "Sita" };

describe("which pile a month is in", () => {
  it("a running month is Ongoing — and so is one that has not started yet", () => {
    expect(lifecycleOf(m(), RUNNING)).toBe("ongoing");
    expect(lifecycleOf(m(), "2026-10-01")).toBe("ongoing");
  });

  it("a month paused today is Paused; before its first paused day it is still Ongoing", () => {
    const pause = { from: "2026-10-26", until: "2026-11-02", reasonKind: "client_asked", endBefore: "2026-11-15", at: 1, byUid: "sita", byName: "Sita" };
    expect(lifecycleOf(m({ pause }), "2026-10-27")).toBe("paused");
    expect(lifecycleOf(m({ pause }), "2026-10-25")).toBe("ongoing");
  });

  it("a month past its last day with no decision is Expired", () => {
    expect(lifecycleOf(m(), ENDED)).toBe("expired");
  });

  it("not renewing: a running month stays Ongoing until its last day, then it is Off — even before the board files it", () => {
    const lost = { renewal: { state: "lost" } };
    expect(lifecycleOf(m(lost), RUNNING)).toBe("ongoing");
    expect(isLeavingAfterThisMonth(m(lost), RUNNING)).toBe(true);
    expect(lifecycleOf(m(lost), ENDED)).toBe("off");
    expect(lifecycleOf(m({ status: "lapsed", ...lost }), ENDED)).toBe("off");
  });

  it("renewed or finished months are Old; removed and deleted months are in no pile", () => {
    expect(lifecycleOf(m({ status: "renewed" }), ENDED)).toBe("old");
    expect(lifecycleOf(m({ status: "completed" }), ENDED)).toBe("old");
    expect(lifecycleOf(m({ renewal: { state: "none", nextCampaignId: "m2" } }), ENDED)).toBe("old");
    expect(lifecycleOf(m({ status: "removed" }), RUNNING)).toBeNull();
    expect(lifecycleOf(m({ status: "deleted" }), RUNNING)).toBeNull();
  });

  it("an old client's last month recorded after it ended, with nothing after it, is Expired (a renewal still to make)", () => {
    expect(lifecycleOf(m({ history: true }), ENDED)).toBe("expired");
  });
});

describe("Off and Old clients — one month per client, only when nothing of theirs is alive", () => {
  const done = (id: string, start: string, over: Record<string, unknown> = {}) =>
    m({ id, clientPhoneId: "c1", status: "completed", cycle: { month: start.slice(0, 7), startDate: start, endDate: start }, ...over });

  it("shows the client once, with their newest month", () => {
    const { old } = oldClientMonths([done("a", "2026-06-01"), done("b", "2026-08-01"), done("c", "2026-07-01")], ENDED);
    expect(old.map((c) => c.id)).toEqual(["b"]);
  });

  it("a client with a running month is not an old client, however many finished months they have", () => {
    const running = m({ id: "now", clientPhoneId: "c1" });
    const { old, off } = oldClientMonths([done("a", "2026-06-01"), running], RUNNING);
    expect(old).toEqual([]);
    expect(off).toEqual([]);
  });

  it("the newest month decides: filed lapsed → Off, otherwise Old", () => {
    const lapsed = m({ id: "l", clientPhoneId: "c2", status: "lapsed", renewal: { state: "lost" } });
    const finished = m({ id: "f", clientPhoneId: "c3", status: "renewed" });
    const r = oldClientMonths([lapsed, finished], ENDED);
    expect(r.off.map((c) => c.id)).toEqual(["l"]);
    expect(r.old.map((c) => c.id)).toEqual(["f"]);
  });

  it("an expired month keeps its client out of Old", () => {
    const expired = m({ id: "x", clientPhoneId: "c1" });
    expect(oldClientMonths([done("a", "2026-06-01"), expired], ENDED).old).toEqual([]);
  });

  it("keys a client by the number every month carries, else the number, else the month", () => {
    expect(clientKeyOf({ id: "i", clientPhoneId: "p", clientPhone: "+91 98" })).toBe("p");
    expect(clientKeyOf({ id: "i", clientPhoneId: "", clientPhone: "+91 98" })).toBe("9198");
    expect(clientKeyOf({ id: "i", clientPhoneId: "", clientPhone: "" })).toBe("i");
  });
});

describe("the client's word", () => {
  const AT = 1_800_000_000_000;

  it("Off needs the client's words; a note needs some; going on needs an Off to take back", () => {
    expect(clientWordProblem(m(), "off", "")).not.toBe("");
    expect(clientWordProblem(m(), "off", "shop closed")).toBe("");
    expect(clientWordProblem(m(), "note", " ")).not.toBe("");
    expect(clientWordProblem(m(), "going_on", "")).not.toBe("");
    expect(clientWordProblem(m({ renewal: { state: "lost" } }), "going_on", "")).toBe("");
    expect(clientWordProblem(m({ status: "lapsed" }), "going_on", "")).toBe("");
  });

  it("a renewed month cannot be marked Off — the client is going on", () => {
    expect(clientWordProblem(m({ renewal: { state: "none", nextCampaignId: "m2" } }), "off", "no")).not.toBe("");
    expect(clientWordProblem(m({ status: "renewed" }), "off", "no thanks")).not.toBe("");
  });

  it("Off on a running month records the decision and keeps it running; on an ended month it files it", () => {
    const running = clientWordPatch(m(), "off", " budget is tight ", actor, RUNNING, AT, "TS");
    expect(running.renewal).toMatchObject({ state: "lost", note: "budget is tight", byName: "Sita" });
    expect(running.status).toBeUndefined();
    expect(running.clientNotes?.[0]).toMatchObject({ kind: "off", text: "budget is tight", byUid: "sita", at: AT });
    const ended = clientWordPatch(m(), "off", "not interested", actor, ENDED, AT, "TS");
    expect(ended.status).toBe("lapsed");
  });

  it("Going on clears the decision and brings a filed month back to life (then Expired, to be renewed)", () => {
    const filed = m({ status: "lapsed", renewal: { state: "lost", note: "x" } });
    const patch = clientWordPatch(filed, "going_on", "changed their mind", actor, ENDED, AT, "TS");
    expect(patch.renewal?.state).toBe("none");
    expect(patch.status).toBe("active");
    expect(lifecycleOf({ ...filed, ...patch } as SmmCampaign, ENDED)).toBe("expired");
  });

  it("a plain note changes nothing but the record, and the record keeps only the newest", () => {
    const many = Array.from({ length: SMM_CLIENT_NOTES_LIMIT }, (_, i) => ({ kind: "note" as const, text: `n${i}`, at: i, byUid: "u", byName: "U" }));
    const patch = clientWordPatch(m({ clientNotes: many }), "note", "latest", actor, RUNNING, AT, "TS");
    expect(patch.renewal).toBeUndefined();
    expect(patch.status).toBeUndefined();
    expect(patch.clientNotes).toHaveLength(SMM_CLIENT_NOTES_LIMIT);
    expect(patch.clientNotes!.at(-1)!.text).toBe("latest");
    expect(patch.clientNotes![0].text).toBe("n1");
  });

  it("the card's line is the newest note, else the Off reason", () => {
    expect(latestClientNote(m({ clientNotes: [{ kind: "note", text: "a", at: 1, byUid: "u", byName: "U" }, { kind: "note", text: "b", at: 2, byUid: "u", byName: "U" }] }))).toBe("b");
    expect(latestClientNote(m({ renewal: { state: "lost", note: "too costly" } }))).toBe("too costly");
    expect(latestClientNote(m())).toBe("");
    expect(isMarkedOff(m({ status: "lapsed" }))).toBe(true);
    expect(isMarkedOff(m())).toBe(false);
  });
});
