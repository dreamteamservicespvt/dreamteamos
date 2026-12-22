import { signOut } from "firebase/auth";
import { clearIndexedDbPersistence, terminate, waitForPendingWrites } from "firebase/firestore";
import { auth, db } from "@/services/firebase";
import type { Question } from "@/components/money/screen";
import { keepLock } from "@/money/lock";
import { unlistPhone } from "@/money/push";

const within = <T,>(job: Promise<T>, ms: number): Promise<T | null> => Promise.race([job.catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), ms))]);

/**
 * Signing out of this phone. What was typed without internet is still only here, so it goes up first, or the person says it may go. Then the
 * phone stops ringing, forgets the lock and the copy of the book it kept, and starts again from the sign-in.
 */
export async function leave(uid: string, ask: (q: Question) => Promise<boolean>): Promise<void> {
  const up = await within(waitForPendingWrites(db).then(() => true), 2500);
  const yes = await ask(up
    ? { title: "Sign out?", text: "This phone stops ringing, and asks for the DTS login the next time.", action: "Sign out", calm: true }
    : { title: "Some entries are only on this phone", text: "There was no internet to send them. Sign out now and they are lost. With internet they go up by themselves in a moment.", action: "Sign out" });
  if (!yes) return;
  await within(unlistPhone(uid), 2500);
  keepLock(uid, null);
  await signOut(auth).catch(() => undefined);
  await within(terminate(db).then(() => clearIndexedDbPersistence(db)), 2500);
  location.replace("/money");
}
