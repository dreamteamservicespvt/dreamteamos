/**
 * Reading and writing `public_id_cards/{EMPLOYEE_ID}`, the document behind the new ID card.
 *
 * Its existence is the switch: a person whose card is published sees the new card in their
 * profile, everybody else keeps the old one. Only admins write it (see `docs/firestore-rules.md`).
 */
import {
  collection, deleteDoc, doc, getDoc, getDocFromServer, getDocs, onSnapshot, query, runTransaction, serverTimestamp, updateDoc, where,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import type { EmployeeProfile } from "@/types/hr";
import { canonicalEmployeeId } from "@/utils/employeeId";
import { buildPublicIdCard, cardStatus, type CardFields, type CardOwner, type PublicIdCard } from "@/utils/publicIdCard";

export const PUBLIC_ID_CARDS = "public_id_cards";

/** The ID is already on somebody else's card or record. The message is shown as it is. */
export class IdTakenError extends Error {}

/** For the public page. Asks the server, not this phone's kept copy: the question is "valid today?". */
export async function readPublicIdCard(employeeId: string): Promise<PublicIdCard | null> {
  const snap = await getDocFromServer(doc(db, PUBLIC_ID_CARDS, employeeId));
  return snap.exists() ? (snap.data() as PublicIdCard) : null;
}

/**
 * This person's published card, live, or null. A card under their number that belongs to somebody
 * else is not theirs, so the uid is checked too. A refused read counts as "no new card".
 */
export function watchCardOf(
  user: { uid: string; employeeId?: string | null },
  cb: (card: PublicIdCard | null) => void,
): () => void {
  const id = canonicalEmployeeId(user.employeeId);
  if (!id) { cb(null); return () => {}; }
  return onSnapshot(
    doc(db, PUBLIC_ID_CARDS, id),
    (snap) => {
      const card = snap.exists() ? (snap.data() as PublicIdCard) : null;
      cb(card?.uid === user.uid ? card : null);
    },
    () => cb(null),
  );
}

/**
 * Publish or update a person's card.
 *
 * One number, one person: refused when the number is on another record or another card. When the
 * admin corrects the number, the card under the old one goes away in the same step, and the record
 * takes the new number, so the profile, the payslip and the barcode never disagree.
 */
export async function publishIdCard(
  fields: CardFields,
  user: CardOwner,
  profile?: Partial<EmployeeProfile> | null,
): Promise<PublicIdCard> {
  const card = buildPublicIdCard(fields, user, profile);
  const [holders, mine] = await Promise.all([
    getDocs(query(collection(db, "users"), where("employeeId", "==", card.employeeId))),
    getDocs(query(collection(db, PUBLIC_ID_CARDS), where("uid", "==", user.uid))),
  ]);
  // One person may have two linked logins (a team leader's own account); they share one number.
  const other = holders.docs.find((d) => d.id !== user.uid
    && ![d.data().personalUid, d.data().leadUid].includes(user.uid) && ![user.personalUid, user.leadUid].includes(d.id));
  if (other) throw new IdTakenError(`${card.employeeId} already belongs to ${other.data().name || "another person"}.`);

  const target = doc(db, PUBLIC_ID_CARDS, card.employeeId);
  await runTransaction(db, async (tx) => {
    const there = await tx.get(target);
    if (there.exists() && there.data().uid !== user.uid) {
      throw new IdTakenError(`${card.employeeId} is already on ${there.data().name || "another person"}'s card.`);
    }
    tx.set(target, { ...card, updatedAt: serverTimestamp() });
    if ((user.employeeId || "") !== card.employeeId) {
      tx.update(doc(db, "users", user.uid), { employeeId: card.employeeId, updatedAt: serverTimestamp() });
    }
    for (const d of mine.docs) if (d.id !== card.employeeId) tx.delete(d.ref);
  });
  return card;
}

/** Take the public card away: the profile shows the old card again and a scan finds nothing. */
export async function removeIdCard(employeeId: string): Promise<void> {
  await deleteDoc(doc(db, PUBLIC_ID_CARDS, employeeId));
}

/**
 * Follow the records: a switched-off login, an exit, a last working day.
 *
 * Called from `syncPublicBadge`, which every one of those saves already goes through. Only admins
 * may write the card, so a member's own save reaches this too and is simply refused. It must never
 * take down the save that triggered it.
 */
export async function syncIdCardStatus(user: CardOwner, profile?: Partial<EmployeeProfile> | null): Promise<void> {
  const id = canonicalEmployeeId(user.employeeId);
  if (!id) return;
  try {
    const ref = doc(db, PUBLIC_ID_CARDS, id);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data().uid !== user.uid) return;
    const now = cardStatus(user, profile);
    if (snap.data().active === now.active && (snap.data().lastWorkingDay ?? null) === now.lastWorkingDay) return;
    await updateDoc(ref, { ...now, updatedAt: serverTimestamp() });
  } catch (err) {
    console.error("[publicIdCard] could not update the status", user.uid, err);
  }
}

/** The person's record is being deleted: their card stays, saying it is no longer valid. */
export async function endIdCard(user: CardOwner): Promise<void> {
  const id = canonicalEmployeeId(user.employeeId);
  if (!id) return;
  try {
    const ref = doc(db, PUBLIC_ID_CARDS, id);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data().uid === user.uid) await updateDoc(ref, { active: false, updatedAt: serverTimestamp() });
  } catch (err) {
    console.error("[publicIdCard] could not end the card", user.uid, err);
  }
}

/**
 * The person's number was changed outside the card form (Payroll, their record). The card moves
 * with it, or the profile would show the old card while the public page still shows the new one.
 */
export async function moveIdCard(uid: string, employeeId: string): Promise<void> {
  const mine = await getDocs(query(collection(db, PUBLIC_ID_CARDS), where("uid", "==", uid)));
  const id = canonicalEmployeeId(employeeId);
  const stale = mine.docs.filter((d) => d.id !== id);
  if (stale.length === 0) return;
  await runTransaction(db, async (tx) => {
    const target = id ? doc(db, PUBLIC_ID_CARDS, id) : null;
    const there = target ? await tx.get(target) : null;
    if (target && there && !there.exists()) {
      tx.set(target, { ...stale[0].data(), employeeId: id, updatedAt: serverTimestamp() });
    }
    for (const d of stale) tx.delete(d.ref);
  });
}
