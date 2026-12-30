import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));

import QRCode from "qrcode";
import * as memory from "./memoryFirestore";
import { fitText } from "@/utils/idCardArt";
import { code128Bars, code128Symbols } from "@/utils/code128";
import {
  canonicalEmployeeId, employeeIdNumber, employeeIdSeriesFor, formatEmployeeId, nextEmployeeId, parseEmployeeId,
} from "@/utils/employeeId";
import {
  buildPublicIdCard, cardDocId, cardPath, cardPhone, cardScanUrl, cardProblems, cardStatus, indiaToday, isCardValid, newCardCode, parseCardId, prefillCard,
  type CardFields,
} from "@/utils/publicIdCard";
import {
  endIdCard, IdTakenError, moveIdCard, publishIdCard, readPublicIdCard, removeIdCard, syncIdCardStatus, watchCardOf,
} from "@/services/publicIdCard";
import { syncPublicBadge } from "@/services/publicBadge";
import { setEmployeeId } from "@/services/employment";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";

/** Made-up people and codes only: this repository is public. */
const CODE = "ABCDEFGHJK";
const OTHER = "MNPQRSTUVW";
const user = (over: Partial<AppUser> = {}) => ({
  uid: "u1", name: "Asha Devi", role: "tech_member", employeeId: "DTS-TECH-901", isActive: true, phone: "+919000000001",
  email: "asha@company.test", salary: 24000, avatar: "https://cdn.test/avatar.jpg", ...over,
} as unknown as AppUser);

const profile = (over: Partial<EmployeeProfile> = {}) => ({
  department: "tech", designation: "AI Software Engineer", joiningDate: "2026-01-10", photoUrl: "https://cdn.test/photo.jpg", stage: "confirmed",
  workLocation: "Kakinada, Andhra Pradesh", emergencyContact: { name: "Ravi", relation: "Brother", phone: "90000 00002" },
  pan: "ABCDE1234F", aadhaar: "111122223333", currentAddress: "Flat 4, MG Road", ctcMonthly: 24000, personalEmail: "asha@home.test", dob: "1996-08-02",
  ...over,
} as Partial<EmployeeProfile>);

const fields = (over: Partial<CardFields> = {}): CardFields => ({ ...prefillCard(user(), profile()), code: CODE, ...over });

describe("employee ID series", () => {
  it("reads the three series, and the ways people type them", () => {
    expect(parseEmployeeId("DTS-035")).toEqual({ series: "", number: 35 });
    expect(parseEmployeeId("DTS-TECH-001")).toEqual({ series: "TECH", number: 1 });
    expect(parseEmployeeId(" dts bd 2 ")).toEqual({ series: "BD", number: 2 });
    expect(canonicalEmployeeId("DTS-BD-OO1")).toBe("DTS-BD-001");
    expect(canonicalEmployeeId("DTS- TECH-002")).toBe("DTS-TECH-002");
    for (const bad of ["", null, "DTS", "DTS-000", "DTS-HR-001", "EMP-014", "DTS-TECH-", "DTS-TECH-001x", "DTS-4F2K9"]) expect(parseEmployeeId(bad)).toBeNull();
  });

  it("counts each series by itself", () => {
    const team = ["DTS-041", "DTS-TECH-019", "DTS-BD-007", "dts-tech-21", null, "nonsense"];
    expect(nextEmployeeId(team, "TECH")).toBe("DTS-TECH-022");
    expect(nextEmployeeId(team, "BD")).toBe("DTS-BD-008");
    expect(nextEmployeeId(team)).toBe("DTS-042");
  });

  it("never offers a number of the company's list of 30 Dec 2026, even before the records hold them", () => {
    expect(nextEmployeeId(["DTS-TECH-002"], "TECH")).toBe("DTS-TECH-013");
    expect(nextEmployeeId([], "BD")).toBe("DTS-BD-004");
  });

  it("takes the series from the department that hires", () => {
    expect(employeeIdSeriesFor("tech")).toBe("TECH");
    expect(employeeIdSeriesFor("sales")).toBe("BD");
    expect(employeeIdNumber("DTS-TECH-014")).toBe(14);
    expect(formatEmployeeId(4, "BD")).toBe("DTS-BD-004");
  });
});

describe("the codes on the card", () => {
  it("says the live address in capitals, in the smallest QR that keeps level Q", () => {
    const url = cardScanUrl({ employeeId: "DTS-TECH-901", code: CODE });
    expect(url).toBe("HTTPS://DREAMTEAMOS.VERCEL.APP/ID/DTS-TECH-901-ABCDEFGHJK");
    const qr = QRCode.create(url, { errorCorrectionLevel: "Q" });
    expect(qr.version).toBe(4);
    expect(qr.modules.size).toBe(33);
  });

  it("has no address without a whole ID and a whole code", () => {
    expect(cardPath({ employeeId: "dts tech 901", code: "abcdefghjk" })).toBe("/id/DTS-TECH-901-ABCDEFGHJK");
    for (const [employeeId, code] of [["DTS-TECH-901", ""], ["DTS-TECH-901", "ABCDEFGHJ"], ["DTS-TECH-901", "ABCDEFGHJ0"], ["", CODE]]) {
      expect(cardDocId({ employeeId, code })).toBe("");
      expect(cardPath({ employeeId, code })).toBe("");
      expect(cardScanUrl({ employeeId, code })).toBe("");
    }
  });

  it("takes an address apart, and nothing that is not one", () => {
    expect(parseCardId("dts-bd-901-abcdefghjk")).toEqual({ employeeId: "DTS-BD-901", code: CODE });
    expect(parseCardId("DTS-035-ABCDEFGHJK")).toEqual({ employeeId: "DTS-035", code: CODE });
    for (const bad of ["", "DTS-TECH-901", "DTS-TECH-901-", "DTS-TECH-901-ABCDEFGHJ", "DTS-TECH-901-ABCDEFGHJKM", "DTS-TECH-901-ABCDEFGHJ1", "DTS-TECH-901-ABCDEFGHIO",
      "DTS-TECH-000-ABCDEFGHJK", "DTS-HR-901-ABCDEFGHJK", "X/DTS-TECH-901-ABCDEFGHJK"]) expect(parseCardId(bad)).toBeNull();
  });

  it("makes codes nobody can guess, from the allowed letters only", () => {
    const codes = Array.from({ length: 400 }, newCardCode);
    expect(new Set(codes).size).toBe(400);
    for (const code of codes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{10}$/);
    expect(new Set(codes.join("")).size).toBe(31);
  });

  it("has a barcode in Code 128 B with the right check symbol", () => {
    // The worked example of the standard: "PJJ123C" has the check value 54 in set A; in set B the same letters start at 104.
    expect(code128Symbols("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });

  it("is 11 modules a letter plus start, check and stop, and starts and ends with a bar", () => {
    const { bars, width } = code128Bars("DTS-TECH-901");
    expect(width).toBe(11 * 14 + 13);
    expect(bars[0]).toEqual([0, 2]);
    const [at, w] = bars[bars.length - 1];
    expect(at + w).toBe(width);
    expect(bars).toHaveLength(3 * 14 + 4);
  });

  it("refuses what it cannot write", () => {
    expect(() => code128Symbols("é")).toThrow();
    expect(() => code128Symbols("")).toThrow();
  });
});

describe("what the public card holds", () => {
  it("is the printed fields and the validity, nothing else", () => {
    const card = buildPublicIdCard({ ...fields(), salary: 24000 } as never, user(), profile());
    expect(Object.keys(card).sort()).toEqual([
      "active", "city", "emergencyPhone", "employeeId", "joiningDate", "lastWorkingDay", "name", "phone", "photoUrl", "role", "uid",
    ]);
    const text = JSON.stringify(card);
    for (const secret of [CODE, "24000", "ABCDE1234F", "111122223333", "MG Road", "asha@", "1996-08-02", "Ravi"]) expect(text).not.toContain(secret);
  });

  it("starts from the records", () => {
    expect(fields()).toEqual({
      employeeId: "DTS-TECH-901", name: "Asha Devi", role: "AI Software Engineer", photoUrl: "https://cdn.test/photo.jpg",
      joiningDate: "2026-01-10", phone: "9000000001", emergencyPhone: "9000000002", city: "Kakinada", code: CODE,
    });
    expect(prefillCard({ uid: "x" })).toEqual({ code: expect.stringMatching(/^[A-HJKMNP-Z2-9]{10}$/), employeeId: "", name: "", role: "", photoUrl: "", joiningDate: "", phone: "", emergencyPhone: "", city: "" });
  });

  it("says which printed field is missing or wrong", () => {
    expect(cardProblems(fields())).toEqual({});
    const bad = cardProblems(fields({ employeeId: "17", name: " ", photoUrl: "", joiningDate: "2026-02-31", phone: "123", emergencyPhone: "", city: "x".repeat(41) }));
    expect(Object.keys(bad).sort()).toEqual(["city", "emergencyPhone", "employeeId", "joiningDate", "name", "phone", "photoUrl"]);
    for (const code of ["", "ABCDEFGHJ", "ABCDEFGHJ0", "ABCDE FGHJ"]) expect(cardProblems(fields({ code })).code).toBeTruthy();
    expect(cardProblems(fields({ code: " abcdefghjk " }))).toEqual({});
    expect(cardProblems(fields({ photoUrl: "javascript:alert(1)" })).photoUrl).toBeTruthy();
  });

  it("prints ten digits", () => {
    expect(cardPhone("+91 90000 00001")).toBe("9000000001");
    expect(cardPhone("09000000001")).toBe("9000000001");
    expect(cardPhone("12")).toBe("");
  });
});

describe("validity", () => {
  it("ends with the login, the exit, or the last working day", () => {
    expect(cardStatus(user(), profile())).toEqual({ active: true, lastWorkingDay: null });
    expect(cardStatus(user({ isActive: false }), profile()).active).toBe(false);
    expect(cardStatus(user(), profile({ stage: "exited" })).active).toBe(false);
    expect(cardStatus(user({ externalCreator: true }), profile()).active).toBe(false);
    expect(cardStatus(user({ employeeId: "" }), profile()).active).toBe(false);
    const leaving = cardStatus(user(), profile({ stage: "notice_period", separation: { status: "acknowledged", lastWorkingDay: "2026-06-30" } as never }));
    expect(leaving).toEqual({ active: true, lastWorkingDay: "2026-06-30" });
    expect(isCardValid(leaving, "2026-06-30")).toBe(true);
    expect(isCardValid(leaving, "2026-07-01")).toBe(false);
    expect(cardStatus(user(), profile({ separation: { status: "withdrawn", lastWorkingDay: "2026-06-30" } as never })).lastWorkingDay).toBeNull();
  });

  it("uses the India day", () => {
    expect(indiaToday(new Date("2026-06-30T19:00:00Z"))).toBe("2026-07-01");
  });
});

describe("long names", () => {
  const width = (t: string) => t.length * 56;
  const box = { max: 57.5, oneLineMin: 40, twoLineMax: 38, min: 20, w: 552 };
  it("keeps a short one large on one line", () => expect(fitText("Asha Devi", width, box)).toEqual({ lines: ["Asha Devi"], size: 57.5 }));
  it("sets a long one on two lines that fit", () => {
    const { lines, size } = fitText("Venkata Lakshmi Naga Satyanarayana", width, box);
    expect(lines).toHaveLength(2);
    expect(lines.join(" ")).toBe("Venkata Lakshmi Naga Satyanarayana");
    for (const line of lines) expect((width(line) * size) / 100).toBeLessThanOrEqual(552);
  });
  it("fills the first line before it starts the second", () => {
    const back = { max: 30.6, oneLineMin: 25, twoLineMax: 28, min: 14, w: 330 };
    expect(fitText("Venkata Lakshmi Naga Satyanarayana", width, back).lines).toEqual(["Venkata Lakshmi Naga", "Satyanarayana"]);
  });
});

describe("publishing", () => {
  const cards = () => Object.fromEntries(memory.__all("public_id_cards").map((d) => [d.id, d as Record<string, unknown>]));
  const at = (employeeId: string, code = CODE) => memory.__read(`public_id_cards/${employeeId}-${code}`);
  beforeEach(() => {
    memory.__reset();
    memory.__seed("users/u1", user() as never);
    memory.__seed("employee_profiles/u1", profile() as never);
  });

  it("writes the card under the ID and the code, and only the whole address reads it", async () => {
    const card = await publishIdCard(fields(), user());
    expect(card.code).toBe(CODE);
    expect((await readPublicIdCard("DTS-TECH-901-ABCDEFGHJK"))).toMatchObject({ name: "Asha Devi", code: CODE });
    expect(await readPublicIdCard("DTS-TECH-901")).toBeNull();
    expect(JSON.stringify(at("DTS-TECH-901"))).not.toContain(CODE);
    await removeIdCard("u1");
    expect(cards()).toEqual({});
  });

  it("refuses a number that is on another record or another card, whatever its code", async () => {
    memory.__seed("users/u2", { name: "Ravi", employeeId: "DTS-TECH-902" });
    await expect(publishIdCard(fields({ employeeId: "DTS-TECH-902" }), user())).rejects.toThrow(IdTakenError);
    memory.__seed(`public_id_cards/DTS-TECH-903-${OTHER}`, { uid: "u3", name: "Mina", employeeId: "DTS-TECH-903" });
    await expect(publishIdCard(fields({ employeeId: "DTS-TECH-903" }), user())).rejects.toThrow(/Mina/);
    expect(memory.__read("users/u1")?.employeeId).toBe("DTS-TECH-901");
  });

  it("lets the two linked logins of one person share a number", async () => {
    memory.__seed("users/lead", { name: "Asha Lead", employeeId: "DTS-TECH-901", personalUid: "u1" });
    await publishIdCard(fields(), user());
    expect(at("DTS-TECH-901")?.uid).toBe("u1");
  });

  it("a corrected number moves the card and the record together", async () => {
    await publishIdCard(fields(), user());
    await publishIdCard(fields({ employeeId: "dts tech 904" }), user());
    expect(Object.keys(cards())).toEqual(["DTS-TECH-904-ABCDEFGHJK"]);
    expect(memory.__read("users/u1")?.employeeId).toBe("DTS-TECH-904");
  });

  it("a new code closes the old address", async () => {
    await publishIdCard(fields(), user());
    await publishIdCard(fields({ code: OTHER.toLowerCase() }), user());
    expect(Object.keys(cards())).toEqual([`DTS-TECH-901-${OTHER}`]);
  });

  it("publishes nothing without a whole code, or when the records cannot be read", async () => {
    await expect(publishIdCard(fields({ code: "ABC" }), user())).rejects.toThrow();
    memory.__failReads("employee_profiles/u1");
    await expect(publishIdCard(fields(), user())).rejects.toThrow();
    expect(cards()).toEqual({});
  });

  it("takes the status from the records, not from the dialog that was open before", async () => {
    memory.__seed("employee_profiles/u1", profile({ stage: "exited" }) as never);
    await publishIdCard(fields(), user());
    expect(at("DTS-TECH-901")?.active).toBe(false);
  });

  it("a number changed on the record takes the card with it, the code too", async () => {
    await publishIdCard(fields(), user());
    expect(await setEmployeeId("u1", "DTS-TECH-905")).toBe(true);
    expect(Object.keys(cards())).toEqual(["DTS-TECH-905-ABCDEFGHJK"]);
    expect(at("DTS-TECH-905")).toMatchObject({ uid: "u1", employeeId: "DTS-TECH-905", name: "Asha Devi" });
    expect(await moveIdCard("nobody", "DTS-TECH-906")).toBe(true);
    expect(at("DTS-TECH-906")).toBeUndefined();
  });

  it("a cleared number ends the card, and a new one brings it back at the same code", async () => {
    await publishIdCard(fields(), user());
    await setEmployeeId("u1", "");
    expect(at("DTS-TECH-901")?.active).toBe(false);
    await setEmployeeId("u1", "DTS-TECH-906");
    expect(Object.keys(cards())).toEqual(["DTS-TECH-906-ABCDEFGHJK"]);
    expect(at("DTS-TECH-906")?.active).toBe(true);
  });

  it("a number that is on somebody else's card ends this one and says so", async () => {
    await publishIdCard(fields(), user());
    memory.__seed(`public_id_cards/DTS-TECH-907-${OTHER}`, { uid: "u7", name: "Mina", employeeId: "DTS-TECH-907", active: true });
    expect(await setEmployeeId("u1", "DTS-TECH-907")).toBe(false);
    expect(at("DTS-TECH-901")?.active).toBe(false);
    expect(at("DTS-TECH-907", OTHER)).toMatchObject({ uid: "u7", active: true });
    // Every later save syncs the status again: the ended card must not come back with it.
    expect(await syncPublicBadge("u1")).toBe(true);
    expect(at("DTS-TECH-901")?.active).toBe(false);
    // Once they have a number of their own the card moves to it and counts again.
    expect(await setEmployeeId("u1", "DTS-TECH-908")).toBe(true);
    expect(at("DTS-TECH-908")?.active).toBe(true);
  });

  it("switching the login off ends the card, through the save every screen already makes", async () => {
    await publishIdCard(fields(), user());
    memory.__seed("users/u1", user({ isActive: false }) as never);
    expect(await syncPublicBadge("u1")).toBe(true);
    expect(at("DTS-TECH-901")?.active).toBe(false);
    expect(memory.__read("public_badges/u1")?.active).toBe(false);
    memory.__seed("users/u1", user() as never);
    await syncPublicBadge("u1");
    expect(at("DTS-TECH-901")?.active).toBe(true);
  });

  it("ends every card of the person, also when the number on the record is another or gone", async () => {
    await publishIdCard(fields(), user());
    memory.__seed(`public_id_cards/DTS-TECH-950-${OTHER}`, { uid: "u1", employeeId: "DTS-TECH-950", active: true, lastWorkingDay: null });
    for (const employeeId of ["", "DTS-TECH-999"]) {
      memory.__seed("users/u1", user({ isActive: false, employeeId }) as never);
      await syncPublicBadge("u1");
      expect(Object.values(cards()).map((c) => c.active)).toEqual([false, false]);
      for (const id of Object.keys(cards())) memory.__seed(`public_id_cards/${id}`, { ...cards()[id], active: true });
    }
    expect(await endIdCard("u1")).toBe(true);
    expect(Object.values(cards()).map((c) => c.active)).toEqual([false, false]);
  });

  it("an outside creator's card ends", async () => {
    await publishIdCard(fields(), user());
    memory.__seed("users/u1", user({ externalCreator: true }) as never);
    await syncPublicBadge("u1");
    expect(at("DTS-TECH-901")?.active).toBe(false);
  });

  it("deleting the person ends the card and keeps the last working day", async () => {
    memory.__seed("employee_profiles/u1", profile({ separation: { status: "acknowledged", lastWorkingDay: "2026-06-30" } as never }) as never);
    await publishIdCard(fields(), user());
    await endIdCard("u1");
    expect(at("DTS-TECH-901")).toMatchObject({ active: false, lastWorkingDay: "2026-06-30" });
  });

  it("says so when a card could not be ended, without the code in the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await publishIdCard(fields(), user());
    memory.__refuseWrites("public_id_cards");
    expect(await endIdCard("u1")).toBe(false);
    expect(await syncIdCardStatus(user({ isActive: false }))).toBe(false);
    memory.__seed("users/u1", user({ isActive: false }) as never);
    expect(await syncPublicBadge("u1")).toBe(false);
    expect(memory.__read("public_badges/u1")?.active).toBe(false);
    expect(JSON.stringify(log.mock.calls.map((c) => c.map(String)))).not.toContain(CODE);
    log.mockRestore();
  });

  it("never makes a card for somebody who has none, and never touches another person's", async () => {
    await syncIdCardStatus(user({ isActive: false }));
    expect(cards()).toEqual({});
    memory.__seed(`public_id_cards/DTS-TECH-901-${CODE}`, { uid: "u9", employeeId: "DTS-TECH-901", active: true });
    await syncIdCardStatus(user({ isActive: false }));
    await endIdCard("u1");
    expect(at("DTS-TECH-901")?.active).toBe(true);
  });

  it("shows a person their valid card, or none", async () => {
    const seen: unknown[] = [];
    const stop = watchCardOf("u1", (c) => seen.push(c && [c.employeeId, c.code]));
    await publishIdCard(fields(), user());
    stop();
    expect(seen[0]).toBeNull();
    expect(seen[seen.length - 1]).toEqual(["DTS-TECH-901", CODE]);
  });
});

describe("an HR record that could not be read", () => {
  const card = () => memory.__read(`public_id_cards/DTS-TECH-901-${CODE}`);
  const over = { active: false, lastWorkingDay: "2026-06-30" };
  beforeEach(() => {
    memory.__reset();
    memory.__seed("users/u1", user() as never);
    memory.__seed(`public_id_cards/DTS-TECH-901-${CODE}`, { uid: "u1", employeeId: "DTS-TECH-901", ...over });
    memory.__seed("public_badges/u1", { name: "Asha Devi", ...over });
    memory.__failReads("employee_profiles/u1");
  });

  it("never makes a person who left valid again, and never clears their last day", async () => {
    expect(await syncPublicBadge("u1")).toBe(false);
    expect(card()).toMatchObject(over);
    expect(memory.__read("public_badges/u1")).toMatchObject({ name: "Asha Devi", ...over });
  });

  it("still ends both when the login itself says so", async () => {
    for (const ended of [{ isActive: false }, { externalCreator: true }]) {
      memory.__seed("users/u1", user(ended) as never);
      memory.__seed(`public_id_cards/DTS-TECH-901-${CODE}`, { uid: "u1", employeeId: "DTS-TECH-901", active: true, lastWorkingDay: "2026-06-30" });
      memory.__seed("public_badges/u1", { name: "Asha Devi", active: true, lastWorkingDay: "2026-06-30" });
      expect(await syncPublicBadge("u1")).toBe(true);
      expect(card()).toMatchObject(over);
      expect(memory.__read("public_badges/u1")).toMatchObject({ name: "Asha Devi", ...over });
    }
  });

  it("a record that does not exist is another matter: the badge is made from the login", async () => {
    memory.__reset();
    memory.__seed("users/u1", user() as never);
    expect(await syncPublicBadge("u1")).toBe(true);
    expect(memory.__read("public_badges/u1")).toMatchObject({ active: true, lastWorkingDay: null });
  });
});
