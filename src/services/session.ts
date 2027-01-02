/**
 * Leaving a login on this device: the one clean-up behind Log out and "Open my account" (2026-12-23; was inside the
 * Sidebar). Runs while still signed in, because the reads and deletes need the person's own access.
 */
import { addDoc, collection, doc, getDocs, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { clearWorkUnlocks } from "@/utils/workUnlock";

/** Closes the person's open `sessions` rows and takes this device's push registration away from them. */
export async function endSessionOnThisDevice(uid: string): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, "sessions"), where("userId", "==", uid), where("logoutAt", "==", null)));
    const now = Date.now();
    await Promise.all(snap.docs.map((row) => {
      const loginAt = row.data().loginAt;
      return updateDoc(doc(db, "sessions", row.id), {
        logoutAt: serverTimestamp(),
        duration: loginAt?.seconds ? Math.round((now / 1000 - loginAt.seconds) / 60) : 0,
      });
    }));
  } catch (e) {
    console.error("Failed to update session on logout:", e);
  }
  // The push registration goes BEFORE sign-out: removing this device's `fcmTokens` rows is a read + delete that needs
  // the member still signed in. After sign-out it was refused (once the rules are published) and swallowed, so a shared
  // Android phone kept the departed person's row — and their sales, chat, call and SMM pushes (2026-10-18 rules audit).
  // Fetched here, not imported at the top: services/fcm carries firebase/messaging, and this file is on the
  // first paint (the sidebar's Logout). A failed fetch is swallowed like a failed cleanup always was.
  await import("@/services/fcm").then(({ deleteFCMToken }) => deleteFCMToken(uid)).catch(() => {});
}

/** The bookkeeping row of a new sign-in. Never awaited by a screen: a missing row is not worth blocking anybody for. */
export async function startSession(uid: string): Promise<void> {
  await addDoc(collection(db, "sessions"), { userId: uid, loginAt: serverTimestamp(), logoutAt: null, duration: 0 }).catch(() => undefined);
}

/**
 * Access codes proven on this device are forgotten with the session. They are remembered per person, but a shared
 * phone should not carry one member's unlocked jobs into the next login.
 */
export const forgetWorkUnlocks = clearWorkUnlocks;
