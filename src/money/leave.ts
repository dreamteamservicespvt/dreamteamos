import { signOut } from "firebase/auth";
import { clearIndexedDbPersistence, terminate, waitForPendingWrites } from "firebase/firestore";
import { auth, db } from "@/services/firebase";
import type { Question } from "@/components/money/screen";
import { keepLock } from "@/money/lock";
import { unlistPhone } from "@/money/push";
import { closePhotos, forgetDetailKeys } from "@/services/moneyDetails";
import { anyWaiting, forgetNidhi, sendKept, talkOf } from "@/services/nidhi/kept";

const within = <T,>(job: Promise<T>, ms: number): Promise<T | null> => Promise.race([job.catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), ms))]);

/** Told to Nidhi, and saved by nobody yet: how many. */
function unsaved(uid: string): number {
  try { const { drafts } = JSON.parse(talkOf(uid) ?? "{}") as { drafts?: unknown }; return Array.isArray(drafts) ? drafts.length : 0; } catch { return 0; }
}

/**
 * Signing out of this phone. What was typed without internet, or recorded, is still only here, so it goes up first, or the person says it may go. Then
 * the phone stops ringing, forgets the lock, the copy of the book it kept and today's words with Nidhi, and starts again from the sign-in.
 */
export async function leave(uid: string, ask: (q: Question) => Promise<boolean>, onGoing?: () => void): Promise<void> {
  const up = await within(Promise.all([waitForPendingWrites(db), sendKept()]).then(async () => !(await anyWaiting(uid))), 4000);
  const waits = unsaved(uid), one = waits === 1;
  const yes = await ask(!up
    ? { title: "Some entries are only on this phone", text: `There was no internet to send them. Sign out now and they are lost. With internet they go up by themselves in a moment.${waits > 0 ? ` Nidhi has ${one ? "one more" : `${waits} more`} that nobody saved.` : ""}`, action: "Sign out" }
    : waits > 0 ? { title: one ? "An entry is not saved yet" : `${waits} entries are not saved yet`, text: `You told Nidhi, and nobody tapped Save. Sign out now and ${one ? "it is" : "they are"} lost.`, action: "Sign out" }
      : { title: "Sign out?", text: "This phone stops ringing, and asks for the DTS login the next time.", action: "Sign out", calm: true });
  if (!yes) return;
  onGoing?.();
  await within(unlistPhone(uid), 2500);
  keepLock(uid, null);
  await within(forgetNidhi(uid), 1500);
  closePhotos();
  await within(forgetDetailKeys(), 1500);
  await signOut(auth).catch(() => undefined);
  await within(terminate(db).then(() => clearIndexedDbPersistence(db)), 2500);
  location.replace("/money");
}
