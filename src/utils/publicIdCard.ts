/**
 * The new ID card (2026-12-30): what it says, and when it stops being valid.
 *
 * Any phone camera that reads the QR on its back opens `/ID/{EMPLOYEE_ID}`, and that page shows this
 * one document, `public_id_cards/{EMPLOYEE_ID}`, which anybody may read without a login. The owner decided that
 * everything printed on the card is shown, the phone numbers too, and nothing that is not printed
 * may ever get in. The list of fields is therefore written once, here, and tested.
 */
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";
import { getRoleLabel } from "@/utils/roleHelpers";
import { canonicalEmployeeId } from "@/utils/employeeId";
import { ID_VERIFY_ORIGIN } from "@/utils/idCard";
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
}

/** The public document: the printed fields, whose they are, and whether the card still counts. */
export interface PublicIdCard extends CardFields {
  uid: string;
  active: boolean;
  /** yyyy-MM-dd; the card stops being valid after this day even if nobody opens the app. */
  lastWorkingDay: string | null;
  updatedAt?: unknown;
}

/** The longest each text may be. `docs/firestore-rules.md` refuses the same lengths. */
export const CARD_LIMITS = { name: 60, role: 60, photoUrl: 500, city: 40 } as const;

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
  return out;
}

/** Whether the person still works here, from the same two records the old badge reads. */
export function cardStatus(
  user: CardOwner,
  profile?: Partial<EmployeeProfile> | null,
): Pick<PublicIdCard, "active" | "lastWorkingDay"> {
  const separation = profile?.separation?.status === "withdrawn" ? null : profile?.separation;
  return {
    active: user.isActive !== false && !user.externalCreator && profile?.stage !== "exited",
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
): PublicIdCard {
  return {
    uid: user.uid,
    employeeId: canonicalEmployeeId(fields.employeeId) ?? "",
    name: fields.name.trim().replace(/\s+/g, " "),
    role: fields.role.trim().replace(/\s+/g, " "),
    photoUrl: fields.photoUrl,
    joiningDate: fields.joiningDate,
    phone: cardPhone(fields.phone),
    emergencyPhone: cardPhone(fields.emergencyPhone),
    city: fields.city.trim().replace(/\s+/g, " "),
    ...cardStatus(user, profile),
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

/** Where a card opens. */
export const cardPath = (employeeId: string) => `/id/${employeeId}`;

/**
 * What the QR on the back says. All capitals on purpose: a QR stores capitals in far less room, which
 * keeps its squares large enough to read at 1 cm. Never change it: it is printed on people's cards.
 */
export const cardScanUrl = (employeeId: string) => `${ID_VERIFY_ORIGIN}${cardPath(employeeId)}`.toUpperCase();
