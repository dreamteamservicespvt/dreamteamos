/**
 * One person, two logins: a Team Lead login linked to their personal account (owner, 2026-12-23).
 *
 * The server does all three (`api/staff-account`, actions `link` / `unlink` / `switch`), because switching signs a
 * person into another account without a password. The browser never says WHICH account: the server reads the link from
 * Firebase Auth, which no browser can write, and answers with a one-time sign-in for that one account.
 */
import { signInWithCustomToken } from "firebase/auth";
import { auth } from "@/services/firebase";
import { endSessionOnThisDevice, forgetWorkUnlocks, startSession } from "@/services/session";
import { isNative } from "@/utils/platform";

async function ask(body: Record<string, string>): Promise<{ token?: string; uid?: string }> {
  const idToken = await auth?.currentUser?.getIdToken();
  if (!idToken) throw new Error("Please sign in again.");
  const res = await fetch(`${isNative() ? "https://dreamteamos.vercel.app" : ""}/api/staff-account`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(body),
  });
  const answer = (await res.json().catch(() => ({}))) as { token?: string; uid?: string; error?: string };
  if (!res.ok) throw new Error(answer.error || "Could not reach the server. Please try again.");
  return answer;
}

/** Tech Admin: this Team Lead login and this personal account belong to one person. */
export const linkAccounts = (leadUid: string, memberUid: string) => ask({ action: "link", leadUid, memberUid });

/** Tech Admin: take the link away. Attendance already recorded stays where it is. */
export const unlinkAccounts = (leadUid: string) => ask({ action: "unlink", leadUid });

/**
 * Sign this device into the person's other account, without a password, and open it from the start.
 *
 * The sign-in is asked for first: if the server refuses, the person is still signed in where they were. A full page
 * load at the end, so nothing the first account had read or cached is shown to the second.
 */
export async function openLinkedAccount(currentUid: string): Promise<void> {
  const { token, uid } = await ask({ action: "switch" });
  if (!token || !uid) throw new Error("Could not open the other account. Please try again.");
  await endSessionOnThisDevice(currentUid);
  await signInWithCustomToken(auth, token);
  forgetWorkUnlocks();
  // A slow write must not hold the person on the old page.
  await Promise.race([startSession(uid), new Promise((r) => setTimeout(r, 1500))]);
  window.location.assign("/");
}
