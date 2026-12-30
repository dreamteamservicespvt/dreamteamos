/**
 * Delete a member's record: the one way the three team pages do it.
 *
 * Their printed cards still exist, the old one (`public_badges`) and the new one (`public_id_cards`), and a
 * scan must say that they are no longer valid. Both are ended FIRST: once the person is gone from the list
 * nobody could try again. If one of them cannot be ended nothing is deleted, and as the person is still here
 * their cards follow the records again.
 */
import { deleteDoc, doc, getDocFromServer, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import { PUBLIC_BADGES, syncPublicBadge } from "@/services/publicBadge";
import { endIdCard } from "@/services/publicIdCard";

/** Somebody who never had the old card gets none now. */
async function endOldCard(uid: string): Promise<boolean> {
  try {
    const ref = doc(db, PUBLIC_BADGES, uid);
    const badge = await getDocFromServer(ref);
    if (badge.exists() && badge.data().active !== false) await updateDoc(ref, { active: false, updatedAt: serverTimestamp() });
    return true;
  } catch (err) {
    console.error("[memberDelete] could not end the old card", (err as { code?: string })?.code || "unknown");
    return false;
  }
}

/** False: a card could not be ended, so nobody was deleted. Throws when the record itself could not be deleted. */
export async function deleteMemberRecord(uid: string): Promise<boolean> {
  const ended = await Promise.all([endIdCard(uid), endOldCard(uid)]);
  if (ended.includes(false)) {
    await syncPublicBadge(uid);
    return false;
  }
  try {
    await deleteDoc(doc(db, "users", uid));
  } catch (err) {
    await syncPublicBadge(uid);
    throw err;
  }
  return true;
}
