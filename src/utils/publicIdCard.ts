/**
 * The new ID card (2026-12-30): what it says, and when it stops being valid.
 *
 * Any phone camera that reads the QR on its back opens `/ID/{EMPLOYEE_ID}-{CODE}`, and that page shows this
 * one document, `public_id_cards/{EMPLOYEE_ID}-{CODE}`, which anybody may read without a login. The owner decided
 * that everything printed on the card is shown, the phone numbers too, and nothing that is not printed
 * may ever get in. The list of fields is therefore written once, here, and tested.
 *
 * The code is what keeps strangers out: IDs run 001, 002 …, so without it anybody could walk through
 * them and read the phone numbers. It stands only in the address: never in a stored field, a log or a page title.
 */
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";
import { getRoleLabel } from "@/utils/roleHelpers";
import { canonicalEmployeeId } from "@/utils/employeeId";
// From its own file, not utils/idCard: this module is on every member's first screen (Sidebar → useMyDesignation →
// services/hr → publicBadge → services/publicIdCard → here), and utils/idCard carries the card builder and date-fns parse.
import { ID_VERIFY_ORIGIN } from "@/utils/idCardOrigin";
import { normalizePhone } from "@/utils/phone";

/** Everything printed on the card. All of it is typed or checked by an admin before it goes out. */
export interface CardFields {
  employeeId: string;
  name: string;
  role: string;
  photoUrl: string;
  /** yyyy-MM-dd */
  joiningDate: string;
  phone: string;
  emergencyPhone: string;
  city: string;
  /** The random part of the address in the QR (`CARD_CODE`). The document's id holds it, no field does. */
  code: string;
}

/** The public document: the printed fields, whose they are, and whether the card still counts. */
export interface StoredIdCard extends Omit<CardFields, "code"> {
  uid: string;
  active: boolean;
  /** yyyy-MM-dd; the card stops being valid after this day even if nobody opens the app. */
  lastWorkingDay: string | null;
  updatedAt?: unknown;
}

/** A card as the app holds it: the document and the code out of its id. */
export type PublicIdCard = StoredIdCard & Pick<CardFields, "code">;

/** The longest each text may be. `docs/firestore-rules.md` refuses the same lengths. */
export const CARD_LIMITS = { name: 60, role: 60, photoUrl: 500, city: 40 } as const;

/** No 0 O 1 I L: the code is also typed by hand from a printed card. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 10;
const CODE = `[${CODE_LETTERS}]{${CODE_LENGTH}}`;
const CARD_CODE = new RegExp(`^${CODE}$`);
const ADDRESS = new RegExp(`^(DTS-(?:(?:TECH|BD)-)?\\d{3,5})-(${CODE})$`);

/** A new code from the browser's own secure random numbers (31^10, about 50 bits). */
export function newCardCode(): string {
  let out = "";
  while (out.length < CODE_LENGTH) {
    // 248 = 8 × 31: a byte above that is thrown away, or the first letters would come more often.
    for (const n of crypto.getRandomValues(new Uint8Array(16))) {
      if (n < 248 && out.length < CODE_LENGTH) out += CODE_LETTERS[n % CODE_LETTERS.length];
    }
  }
  return out;
}

const cleanCode = (raw: string) => raw.trim().toUpperCase();

/** The document's id and the last part of the address. "" when the ID or the code is not a whole one. */
export function cardDocId(card: Pick<CardFields, "employeeId" | "code">): string {
  const id = canonicalEmployeeId(card.employeeId);
  const code = cleanCode(card.code);
  return id && CARD_CODE.test(code) ? `${id}-${code}` : "";
}

/** Takes an address or a document id apart, in any letter case. Null for anything else, an ID without its code too. */
export function parseCardId(raw: string): { employeeId: string; code: string } | null {
  const match = ADDRESS.exec(raw.trim().toUpperCase());
  return match && canonicalEmployeeId(match[1]) === match[1] ? { employeeId: match[1], code: match[2] } : null;
}

export type CardOwner = Partial<AppUser> & { uid: string };

/** Ten digits as the card prints them: "+91 98765 43210" → "9876543210". "" when it is not a phone number. */
export function cardPhone(raw: string | null | undefined): string {
  const digits = normalizePhone((raw || "").trim()).replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return local.length === 10 ? local : "";
}

/** What the records already know, as the starting point of the admin's form. */
export function prefillCard(user: CardOwner, profile?: Partial<EmployeeProfile> | null): CardFields {
  return {
    employeeId: canonicalEmployeeId(user.employeeId) ?? "",
    name: (user.name || "").trim(),
    role: (profile?.designation || "").trim() || (user.role ? getRoleLabel(user.role) : ""),
    photoUrl: profile?.photoUrl || user.avatar || "",
    joiningDate: (profile?.joiningDate || "").slice(0, 10),
    phone: cardPhone(user.phone),
    emergencyPhone: cardPhone(profile?.emergencyContact?.phone),
    // "Kakinada, Andhra Pradesh" → the city alone, which is what the card has room for.
    city: (profile?.workLocation || "").split(",")[0].trim(),
    code: newCardCode(),
  };
}

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())
  && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** What still stops the card, by field, in the words shown under the box. Empty = ready. */
export function cardProblems(card: CardFields): Partial<Record<keyof CardFields, string>> {
  const out: Partial<Record<keyof CardFields, string>> = {};
  if (!canonicalEmployeeId(card.employeeId)) out.employeeId = "Use an ID like DTS-TECH-001 or DTS-BD-001.";
  for (const [key, label] of [["name", "name"], ["role", "role"], ["city", "city"]] as const) {
    const text = card[key].trim();
    if (!text) out[key] = `Enter the ${label}.`;
    else if (text.length > CARD_LIMITS[key]) out[key] = `At most ${CARD_LIMITS[key]} letters.`;
  }
  if (!/^https:\/\//.test(card.photoUrl)) out.photoUrl = "Add a photo.";
  else if (card.photoUrl.length > CARD_LIMITS.photoUrl) out.photoUrl = "Upload the photo again.";
  if (!isDay(card.joiningDate)) out.joiningDate = "Choose the join date.";
  if (!cardPhone(card.phone)) out.phone = "Enter a 10 digit number.";
  if (!cardPhone(card.emergencyPhone)) out.emergencyPhone = "Enter a 10 digit number.";
  if (!CARD_CODE.test(cleanCode(card.code))) out.code = "Use 10 letters and numbers, without 0, O, 1, I and L.";
  return out;
}

/** Switched off, or not one of the employees: true whatever the HR record says. */
export const loginEnded = (user: Partial<AppUser>) => user.isActive === false || !!user.externalCreator;

/** Whether the person still works here, from the same two records the old badge reads. A card without a number is none. */
export function cardStatus(
  user: CardOwner,
  profile?: Partial<EmployeeProfile> | null,
): Pick<PublicIdCard, "active" | "lastWorkingDay"> {
  const separation = profile?.separation?.status === "withdrawn" ? null : profile?.separation;
  return {
    active: !loginEnded(user) && profile?.stage !== "exited" && !!canonicalEmployeeId(user.employeeId),
    lastWorkingDay: separation?.lastWorkingDay || null,
  };
}

/**
 * The document to publish. Built field by field from the form, so nothing else that hangs on the
 * user or the HR record can travel along.
 */
export function buildPublicIdCard(
  fields: CardFields,
  user: CardOwner,
  profile?: Partial<EmployeeProfile> | null,
): StoredIdCard {
  const employeeId = canonicalEmployeeId(fields.employeeId) ?? "";
  return {
    uid: user.uid,
    employeeId,
    name: fields.name.trim().replace(/\s+/g, " "),
    role: fields.role.trim().replace(/\s+/g, " "),
    photoUrl: fields.photoUrl,
    joiningDate: fields.joiningDate,
    phone: cardPhone(fields.phone),
    emergencyPhone: cardPhone(fields.emergencyPhone),
    city: fields.city.trim().replace(/\s+/g, " "),
    ...cardStatus({ ...user, employeeId }, profile),
  };
}

/** Valid today? The last working day itself still counts. `today` is the India day, yyyy-MM-dd. */
export function isCardValid(card: Pick<PublicIdCard, "active" | "lastWorkingDay">, today: string): boolean {
  return card.active === true && (!card.lastWorkingDay || today <= card.lastWorkingDay);
}

/** Today in India, whatever clock the phone that scans is set to. */
export function indiaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Where a card opens. "" while it has no whole ID and code. */
export function cardPath(card: Pick<CardFields, "employeeId" | "code">): string {
  const id = cardDocId(card);
  return id && `/id/${id}`;
}

/**
 * What the QR on the back says. All capitals on purpose: a QR stores capitals in far less room, which
 * keeps its squares large enough to read at 1 cm. Never change it: it is printed on people's cards.
 */
export function cardScanUrl(card: Pick<CardFields, "employeeId" | "code">): string {
  const path = cardPath(card);
  return path && `${ID_VERIFY_ORIGIN}${path}`.toUpperCase();
}
