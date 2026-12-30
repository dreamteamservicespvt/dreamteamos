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
  buildPublicIdCard, cardPhone, cardScanUrl, cardProblems, cardStatus, indiaToday, isCardValid, prefillCard, type CardFields,
} from "@/utils/publicIdCard";
import {
  endIdCard, IdTakenError, moveIdCard, publishIdCard, readPublicIdCard, removeIdCard, syncIdCardStatus,
} from "@/services/publicIdCard";
import { syncPublicBadge } from "@/services/publicBadge";
import { setEmployeeId } from "@/services/employment";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";

/** Made-up people only: this repository is public. */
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

const fields = (over: Partial<CardFields> = {}): CardFields => ({ ...prefillCard(user(), profile()), ...over });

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
    expect(cardScanUrl("DTS-TECH-901")).toBe("HTTPS://DREAMTEAMOS.VERCEL.APP/ID/DTS-TECH-901");
    const qr = QRCode.create(cardScanUrl("DTS-TECH-901"), { errorCorrectionLevel: "Q" });
    expect(qr.version).toBe(3);
    expect(qr.modules.size).toBe(29);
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
    for (const secret of ["24000", "ABCDE1234F", "111122223333", "MG Road", "asha@", "1996-08-02", "Ravi"]) expect(text).not.toContain(secret);
  });

  it("starts from the records", () => {
    expect(fields()).toEqual({
      employeeId: "DTS-TECH-901", name: "Asha Devi", role: "AI Software Engineer", photoUrl: "https://cdn.test/photo.jpg",
      joiningDate: "2026-01-10", phone: "9000000001", emergencyPhone: "9000000002", city: "Kakinada",
    });
    expect(prefillCard({ uid: "x" })).toEqual({ employeeId: "", name: "", role: "", photoUrl: "", joiningDate: "", phone: "", emergencyPhone: "", city: "" });
  });

  it("says which printed field is missing or wrong", () => {
    expect(cardProblems(fields())).toEqual({});
    const bad = cardProblems(fields({ employeeId: "17", name: " ", photoUrl: "", joiningDate: "2026-02-31", phone: "123", emergencyPhone: "", city: "x".repeat(41) }));
    expect(Object.keys(bad).sort()).toEqual(["city", "emergencyPhone", "employeeId", "joiningDate", "name", "phone", "photoUrl"]);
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
  const at = (id: string) => memory.__read(`public_id_cards/${id}`);
  beforeEach(() => {
    memory.__reset();
    memory.__seed("users/u1", user() as never);
    memory.__seed("employee_profiles/u1", profile() as never);
  });

  it("writes the card under the ID, and the page reads it", async () => {
    await publishIdCard(fields(), user(), profile() as never);
    expect((await readPublicIdCard("DTS-TECH-901"))?.name).toBe("Asha Devi");
    expect(await readPublicIdCard("DTS-TECH-902")).toBeNull();
    await removeIdCard("DTS-TECH-901");
    expect(at("DTS-TECH-901")).toBeUndefined();
  });

  it("refuses a number that is on another record or another card", async () => {
    memory.__seed("users/u2", { name: "Ravi", employeeId: "DTS-TECH-902" });
    await expect(publishIdCard(fields({ employeeId: "DTS-TECH-902" }), user(), null)).rejects.toThrow(IdTakenError);
    memory.__seed("public_id_cards/DTS-TECH-903", { uid: "u3", name: "Mina" });
    await expect(publishIdCard(fields({ employeeId: "DTS-TECH-903" }), user(), null)).rejects.toThrow(/Mina/);
    expect(memory.__read("users/u1")?.employeeId).toBe("DTS-TECH-901");
  });

  it("lets the two linked logins of one person share a number", async () => {
    memory.__seed("users/lead", { name: "Asha Lead", employeeId: "DTS-TECH-901", personalUid: "u1" });
    await publishIdCard(fields(), user(), null);
    expect(at("DTS-TECH-901")?.uid).toBe("u1");
  });

  it("a corrected number moves the card and the record together", async () => {
    await publishIdCard(fields(), user(), null);
    await publishIdCard(fields({ employeeId: "dts tech 904" }), user(), null);
    expect(at("DTS-TECH-901")).toBeUndefined();
    expect(at("DTS-TECH-904")?.name).toBe("Asha Devi");
    expect(memory.__read("users/u1")?.employeeId).toBe("DTS-TECH-904");
  });

  it("a number changed on the record takes the card with it", async () => {
    await publishIdCard(fields(), user(), null);
    await setEmployeeId("u1", "DTS-TECH-905");
    expect(at("DTS-TECH-901")).toBeUndefined();
    expect(at("DTS-TECH-905")).toMatchObject({ uid: "u1", employeeId: "DTS-TECH-905", name: "Asha Devi" });
    await moveIdCard("nobody", "DTS-TECH-906");
    expect(at("DTS-TECH-906")).toBeUndefined();
  });

  it("switching the login off ends the card, through the save every screen already makes", async () => {
    await publishIdCard(fields(), user(), null);
    memory.__seed("users/u1", user({ isActive: false }) as never);
    await syncPublicBadge("u1");
    expect(at("DTS-TECH-901")?.active).toBe(false);
    expect(memory.__read("public_badges/u1")?.active).toBe(false);
    memory.__seed("users/u1", user() as never);
    await syncPublicBadge("u1");
    expect(at("DTS-TECH-901")?.active).toBe(true);
  });

  it("deleting the person ends the card and keeps the last working day", async () => {
    await publishIdCard(fields(), user(), profile({ separation: { status: "acknowledged", lastWorkingDay: "2026-06-30" } as never }) as never);
    await endIdCard(user());
    expect(at("DTS-TECH-901")).toMatchObject({ active: false, lastWorkingDay: "2026-06-30" });
  });

  it("never makes a card for somebody who has none, and never touches another person's", async () => {
    await syncIdCardStatus(user({ isActive: false }));
    expect(at("DTS-TECH-901")).toBeUndefined();
    memory.__seed("public_id_cards/DTS-TECH-901", { uid: "u9", active: true });
    await syncIdCardStatus(user({ isActive: false }));
    expect(at("DTS-TECH-901")?.active).toBe(true);
  });
});
