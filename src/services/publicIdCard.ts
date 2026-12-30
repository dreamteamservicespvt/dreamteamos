/**
 * Reading and writing `public_id_cards/{EMPLOYEE_ID}-{CODE}`, the document behind the new ID card.
 *
 * Its existence is the switch: a person whose card is published sees the new card in their
 * profile, everybody else keeps the old one. Only admins write it (see `docs/firestore-rules.md`).
 *
 * ── Always found by the person, never by their number (2026-12-30) ──
 * The number on the record can change or be cleared, and a card looked up by it would then stay
 * valid for somebody who left. Every card carries its person's uid, so that is what is asked for.
 *
 * The document's id holds the secret code, so an error is logged by its kind only.
 */
import {
  collection, deleteDoc, doc, getDocFromServer, getDocs, getDocsFromServer, onSnapshot, query, runTransaction,
  serverTimestamp, updateDoc, where, type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import type { EmployeeProfile } from "@/types/hr";
import { canonicalEmployeeId } from "@/utils/employeeId";
import {
  buildPublicIdCard, cardDocId, cardStatus, parseCardId, type CardFields, type CardOwner, type PublicIdCard, type StoredIdCard,
} from "@/utils/publicIdCard";

export const PUBLIC_ID_CARDS = "public_id_cards";

/** The ID is already on somebody else's card or record. The message is shown as it is. */
export class IdTakenError extends Error {}

const asCard = (id: string, data: unknown): PublicIdCard => ({ ...(data as StoredIdCard), code: parseCardId(id)?.code ?? "" });

/** From the server: an answer from this phone's kept copy could miss a card and report success. */
const cardsOf = async (uid: string): Promise<QueryDocumentSnapshot[]> =>
  (await getDocsFromServer(query(collection(db, PUBLIC_ID_CARDS), where("uid", "==", uid)))).docs;

function failed(what: string, err: unknown): false {
  console.error(`[publicIdCard] ${what}`, (err as { code?: string } | null)?.code ?? "failed");
  return false;
}

/** What an admin is told when the record was saved and the public card was not. */
export const CARD_NOT_UPDATED = {
  title: "The public ID card was not updated",
  description: "A scan may still show the old status. Check your internet connection, then open the person's ID card and save it again.",
  variant: "destructive",
} as const;

/** For the public page. Asks the server, not this phone's kept copy: the question is "valid today?". */
export async function readPublicIdCard(id: string): Promise<PublicIdCard | null> {
  const snap = await getDocFromServer(doc(db, PUBLIC_ID_CARDS, id));
  return snap.exists() ? asCard(snap.id, snap.data()) : null;
}

/** This person's published card, live, or null. A refused read counts as "no new card". */
export function watchCardOf(uid: string, cb: (card: PublicIdCard | null) => void): () => void {
  return onSnapshot(
    query(collection(db, PUBLIC_ID_CARDS), where("uid", "==", uid)),
    (snap) => {
      const cards = snap.docs.map((d) => asCard(d.id, d.data()));
      cb(cards.find((c) => c.active) ?? cards[0] ?? null);
    },
    () => cb(null),
  );
}

/**
 * Publish or update a person's card.
 *
 * One number, one person: refused when the number is on another record or another card. One card per
 * person: with a new number or a new code the old document goes away in the same step, and the record
 * takes the new number, so the profile, the payslip and the barcode never disagree.
 *
 * Whether the card is valid comes from the records as they are now, not as the open dialog had them. When
 * they cannot be read nothing is published: a guess could make a person who left valid again.
 */
export async function publishIdCard(
  fields: CardFields,
  user: CardOwner,
): Promise<PublicIdCard> {
  const [login, record] = await Promise.all([
    getDocFromServer(doc(db, "users", user.uid)), getDocFromServer(doc(db, "employee_profiles", user.uid)),
  ]);
  const card = buildPublicIdCard(fields, { ...user, ...login.data() }, record.data());
  const id = cardDocId(fields);
  if (!id) throw new Error("the ID or the code is not complete");
  const [holders, sameNumber, mine] = await Promise.all([
    getDocs(query(collection(db, "users"), where("employeeId", "==", card.employeeId))),
    getDocs(query(collection(db, PUBLIC_ID_CARDS), where("employeeId", "==", card.employeeId))),
    cardsOf(user.uid),
  ]);
  // One person may have two linked logins (a team leader's own account); they share one number.
  const other = holders.docs.find((d) => d.id !== user.uid
    && ![d.data().personalUid, d.data().leadUid].includes(user.uid) && ![user.personalUid, user.leadUid].includes(d.id));
  if (other) throw new IdTakenError(`${card.employeeId} already belongs to ${other.data().name || "another person"}.`);
  const taken = sameNumber.docs.find((d) => d.data().uid !== user.uid);
  if (taken) throw new IdTakenError(`${card.employeeId} is already on ${taken.data().name || "another person"}'s card.`);

  const target = doc(db, PUBLIC_ID_CARDS, id);
  await runTransaction(db, async (tx) => {
    const there = await tx.get(target);
    if (there.exists() && there.data().uid !== user.uid) {
      throw new IdTakenError(`${card.employeeId} is already on ${there.data().name || "another person"}'s card.`);
    }
    tx.set(target, { ...card, updatedAt: serverTimestamp() });
    if ((user.employeeId || "") !== card.employeeId) {
      tx.update(doc(db, "users", user.uid), { employeeId: card.employeeId, updatedAt: serverTimestamp() });
    }
    for (const d of mine) if (d.id !== id) tx.delete(d.ref);
  });
  return asCard(id, card);
}

/** Take the public card away: the profile shows the old card again and a scan finds nothing. */
export async function removeIdCard(uid: string): Promise<void> {
  await Promise.all((await cardsOf(uid)).map((d) => deleteDoc(d.ref)));
}

/**
 * Follow the records: a switched-off login, an exit, a last working day.
 *
 * Called from `syncPublicBadge`, which every one of those saves already goes through. It never takes
 * down the save that triggered it, but answers false when a card may still show the old status, so
 * that an admin is told. (Only admins may write the card; a member's own save is refused here, silently.)
 */
export async function syncIdCardStatus(user: CardOwner, profile?: Partial<EmployeeProfile> | null): Promise<boolean> {
  try {
    const now = cardStatus(user, profile);
    const id = canonicalEmployeeId(user.employeeId || "");
    await Promise.all((await cardsOf(user.uid)).map((d) => {
      const card = d.data();
      // A card with another number than the person's never comes back to life: it ended because the new
      // number stood on somebody else's card, and only a card that moves (moveIdCard) is right again.
      const active = now.active && (card.employeeId === id || card.active === true);
      if (card.active === active && (card.lastWorkingDay ?? null) === now.lastWorkingDay) return undefined;
      return updateDoc(d.ref, { active, lastWorkingDay: now.lastWorkingDay, updatedAt: serverTimestamp() });
    }));
    return true;
  } catch (err) {
    return failed("could not update the status", err);
  }
}

/** The person is gone, or their HR record cannot be read now: no longer valid, everything else stays. False = not done. */
export async function endIdCard(uid: string): Promise<boolean> {
  try {
    const open = (await cardsOf(uid)).filter((d) => d.data().active !== false);
    await Promise.all(open.map((d) => updateDoc(d.ref, { active: false, updatedAt: serverTimestamp() })));
    return true;
  } catch (err) {
    return failed("could not end the card", err);
  }
}

/**
 * The person's number was changed outside the card form (Payroll, their record). The card moves with
 * it and keeps its code. A number that is no ID of ours, or one that is on somebody else's card, ends it.
 */
export async function moveIdCard(uid: string, employeeId: string): Promise<boolean> {
  try {
    const mine = await cardsOf(uid);
    const id = canonicalEmployeeId(employeeId);
    const stale = mine.filter((d) => d.data().employeeId !== id);
    if (stale.length === 0) return true;
    if (!id) return await endIdCard(uid);
    const same = await getDocsFromServer(query(collection(db, PUBLIC_ID_CARDS), where("employeeId", "==", id)));
    if (same.docs.some((d) => d.data().uid !== uid)) {
      await endIdCard(uid);
      return false;
    }
    await runTransaction(db, async (tx) => {
      if (stale.length === mine.length) {
        const from = stale.find((d) => d.data().active) ?? stale[0];
        const to = cardDocId({ employeeId: id, code: parseCardId(from.id)?.code ?? "" });
        tx.set(doc(db, PUBLIC_ID_CARDS, to), { ...from.data(), employeeId: id, updatedAt: serverTimestamp() });
      }
      for (const d of stale) tx.delete(d.ref);
    });
    return true;
  } catch (err) {
    return failed("the card did not follow the new number", err);
  }
}
