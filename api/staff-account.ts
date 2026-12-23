/**
 * Creating a staff login — on the server (2026-10-18).
 *
 * ── Why ───────────────────────────────────────────────────────────────────────────────────────────
 * The admins' "add member" screens (main admin Team Management, tech / sales admin My Team) used to create the Firebase
 * account from the browser (`services/secondaryAuth`, a second app instance). That only works while Firebase's PUBLIC
 * email sign-up is switched on — and with it on, anybody holding the public web key can register an account of their own
 * through the Auth REST API, which the Firestore rules then treat as staff (`isStaff()` = signed in and not a chat
 * guest; the 2026-10-18 rules audit, G1). With accounts created here, public sign-up can be switched OFF
 * (Firebase console → Authentication → Settings → User actions → untick "Enable create (sign-up)"); the hiring link
 * (`api/onboarding`) already creates accounts on the server.
 *
 * POST `{ email, password, role }` with the admin's Firebase ID token. Who may create whom — as the screens allow:
 *   main_admin → every role except main_admin · tech_admin → tech_member / tech_team_leader · sales_admin → sales_member.
 * The caller must be an active staff member. Answers `{ uid }`, or `{ error, code }` with Firebase's client error codes
 * (`auth/email-already-in-use`, `auth/weak-password`, `auth/invalid-email`) so the screens' messages keep working.
 * Only the login is made here; the screens still write `users/{uid}` and the stored password, as before.
 *
 * ── One person, two logins (owner, 2026-12-23) ────────────────────────────────────────────────────
 * A Team Lead login linked to the same person's personal account. `{ action }` instead of a new account:
 *   `link` `{ leadUid, memberUid }` / `unlink` `{ leadUid }` — a tech admin, both logins in their own team.
 *   `switch` — a linked person; answers a one-time sign-in for their OTHER login, and only that one.
 * The link that signs somebody in lives in Firebase Auth (the `dtsLink` claim on both logins), which no browser can
 * write; `users.personalUid` / `leadUid` are its copy for the screens and are never trusted here.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import admin from "firebase-admin";

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "{}");
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}

const ALLOWED_ORIGINS = ["https://localhost", "https://dreamteamos.vercel.app"];

/** The roles each admin may create (the screens' own rule). */
export const CAN_CREATE: Record<string, string[]> = {
  main_admin: ["tech_admin", "sales_admin", "accounts_admin", "tech_team_leader", "tech_member", "sales_member"],
  tech_admin: ["tech_member", "tech_team_leader"],
  sales_admin: ["sales_member"],
};

/** Firebase Admin's error codes → the client SDK's, which the screens already read. */
function clientCode(code: string): string {
  if (code === "auth/email-already-exists") return "auth/email-already-in-use";
  if (code === "auth/invalid-password") return "auth/weak-password";
  return code || "auth/internal-error";
}

type Answer = { status: number; body: Record<string, unknown> };
const refuse = (status: number, error: string, code = "permission-denied"): Answer => ({ status, body: { error, code } });

const LINK_CLAIM = "dtsLink";

/** Sets (or with null removes) the link on a login, keeping any other claim. A login that is gone has nothing to clear. */
async function setLink(uid: string, other: string | null): Promise<void> {
  try {
    const { [LINK_CLAIM]: _old, ...rest } = (await admin.auth().getUser(uid)).customClaims ?? {};
    await admin.auth().setCustomUserClaims(uid, other ? { ...rest, [LINK_CLAIM]: other } : rest);
  } catch (err) {
    if (other || (err as { code?: string }).code !== "auth/user-not-found") throw err;
  }
}

const linkOf = async (uid: string): Promise<string> => String((await admin.auth().getUser(uid)).customClaims?.[LINK_CLAIM] ?? "");

/** link / unlink / switch. `null` = not one of these. */
async function linkedAccounts(action: string, callerUid: string, body: Record<string, unknown>): Promise<Answer | null> {
  if (!["link", "unlink", "switch"].includes(action)) return null;
  const db = admin.firestore();
  const read = async (uid: string) => (uid ? (await db.collection("users").doc(uid).get()).data() : undefined);
  const caller = await read(callerUid);
  if (!caller || caller.isActive === false) return refuse(403, "Your account is not active.");

  if (action === "switch") {
    const target = await linkOf(callerUid);
    // Both logins must still point at each other, be active, and be one lead and one member of one team.
    const other = target && (await linkOf(target).catch(() => "")) === callerUid ? await read(target) : undefined;
    const roles = [caller.role, other?.role].sort().join();
    if (!other || other.isActive === false || roles !== "tech_member,tech_team_leader" || !caller.createdBy || other.createdBy !== caller.createdBy) {
      return refuse(403, "This login is not linked to another account. Ask the Tech Admin.");
    }
    return { status: 200, body: { uid: target, token: await admin.auth().createCustomToken(target) } };
  }

  if (caller.role !== "tech_admin") return refuse(403, "Only the Tech Admin can link accounts.");
  const leadUid = String(body.leadUid ?? "");
  const lead = await read(leadUid);
  if (!lead || lead.role !== "tech_team_leader" || lead.createdBy !== callerUid) return refuse(404, "This Team Lead is not in your team.", "not-found");

  if (action === "unlink") {
    const memberUid = String(lead.personalUid ?? "") || (await linkOf(leadUid).catch(() => ""));
    const member = await read(memberUid);
    // The sign-in goes first: if anything fails after it, the worst case is a button that says "not linked".
    await setLink(leadUid, null);
    if (memberUid && member?.createdBy === callerUid) await setLink(memberUid, null);
    const batch = db.batch();
    batch.update(db.collection("users").doc(leadUid), { personalUid: null });
    if (member && member.leadUid === leadUid) batch.update(db.collection("users").doc(memberUid), { leadUid: null });
    await batch.commit();
    return { status: 200, body: { ok: true } };
  }

  const memberUid = String(body.memberUid ?? "");
  const member = await read(memberUid);
  if (!member || member.role !== "tech_member" || member.createdBy !== callerUid || member.externalCreator) {
    return refuse(404, "This member is not in your team.", "not-found");
  }
  if (lead.isActive === false || member.isActive === false) return refuse(409, "Both accounts must be active.", "failed-precondition");
  // A link to a Team Lead login that was deleted, or that points elsewhere, holds nobody.
  const memberBusy = !!member.leadUid && member.leadUid !== leadUid && (await read(String(member.leadUid)))?.personalUid === memberUid;
  if (memberBusy || (lead.personalUid && lead.personalUid !== memberUid)) {
    return refuse(409, "One of these accounts is already linked. Unlink it first.", "failed-precondition");
  }
  await setLink(leadUid, memberUid);
  await setLink(memberUid, leadUid);
  const batch = db.batch();
  batch.update(db.collection("users").doc(leadUid), { personalUid: memberUid });
  batch.update(db.collection("users").doc(memberUid), { leadUid });
  await batch.commit();
  return { status: 200, body: { ok: true } };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const origin = String(req.headers.origin || "");
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const token = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
  if (!token) return res.status(401).json({ error: "Sign in again to add a member.", code: "auth/requires-recent-login" });
  let callerUid: string;
  try {
    callerUid = (await admin.auth().verifyIdToken(token)).uid;
  } catch {
    return res.status(401).json({ error: "Sign in again to add a member.", code: "auth/requires-recent-login" });
  }

  const body = (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body ?? {}) as Record<string, unknown>;
  if (body.action) {
    try {
      const answer = await linkedAccounts(String(body.action), callerUid, body) ?? refuse(400, "Unknown request.", "invalid-argument");
      return res.status(answer.status).json(answer.body);
    } catch (err) {
      console.error("[staff-account] linked accounts failed:", err);
      return res.status(500).json({ error: "Could not finish it. Please try again.", code: "internal" });
    }
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const role = String(body.role ?? "");

  try {
    const caller = await admin.firestore().collection("users").doc(callerUid).get();
    const callerRole = String(caller.data()?.role ?? "");
    if (!caller.exists || caller.data()?.isActive === false || !(CAN_CREATE[callerRole] ?? []).includes(role)) {
      return res.status(403).json({ error: "You cannot add this kind of account.", code: "permission-denied" });
    }
  } catch (err) {
    console.error("[staff-account] caller check failed:", err);
    return res.status(500).json({ error: "Could not check your account — please try again.", code: "internal" });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Please enter a valid email address.", code: "auth/invalid-email" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters.", code: "auth/weak-password" });

  try {
    const user = await admin.auth().createUser({ email, password });
    return res.status(200).json({ uid: user.uid });
  } catch (err) {
    const code = clientCode(String((err as { code?: unknown }).code ?? ""));
    const status = code === "auth/email-already-in-use" ? 409 : code === "auth/weak-password" || code === "auth/invalid-email" ? 400 : 500;
    if (status === 500) console.error("[staff-account] createUser failed:", err);
    return res.status(status).json({ error: status === 409 ? "Email already in use." : status === 400 ? "That email or password is not accepted." : "Could not create the account.", code });
  }
}
