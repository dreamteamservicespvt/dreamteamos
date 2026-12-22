/**
 * The money book's server (2026-12-22): who is told when money moves, and the two daily notices of the DTS Money app.
 *
 * The book itself is written by the browser (`services/moneyBook`, `services/moneyAccounts`); this only tells people about it.
 *
 *   POST {action:"tell", event}  an admin's device says what was just added, changed or deleted (`utils/moneyNews.MoneyEvent`): a row in the
 *                                bell of each of the four admins, and a push to every phone that has the app. Told once, however often it is sent.
 *   POST {action:"test"}         "Send a test" in the app's settings: a push to the caller's own phones.
 *   GET                          the daily crons (`vercel.json`). About 09:30: a month nobody has checked against the bank, and the usual bills
 *                                not added yet. About 20:30: the day in one line. Only for people who have the app on a phone. Without
 *                                `CRON_SECRET` it is open, like `api/devos`: each notice runs in its own hours only, once a day.
 *
 * Rows are ordinary `notifications` with `app: "money"`, so they show in DTS-OS's bell too. Their id starts with a number that falls as time
 * passes, so the app reads one person's newest rows without an index. Phones are in `money_devices/{token}`, apart from DTS-OS's `fcmTokens`:
 * the two apps have different addresses, and neither may be rung with the other's news.
 *
 * Node ESM on Vercel: every relative import here, and in what it reads, ends in `.js` (CLAUDE.md §28). Check after editing:
 *   npx esbuild api/money.ts --bundle --platform=node --format=esm --external:firebase-admin --external:@vercel/node --log-level=error --outfile=/dev/null
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import admin from "firebase-admin";
import { addDays, istDay, istHour } from "../src/devos/core/days.js";
import { cronAuthProblem } from "../src/utils/cronAuth.js";
import { accountFigures, buildLedger, isCounted, ledgerTotals, toMoneyAccount, toTransfer, totalBalance, type MoneyAccount } from "../src/utils/moneyAccounts.js";
import { MONEY_APP_HOST, MONEY_ROLES, isMoneyRole } from "../src/utils/moneyApp.js";
import { toMoneyEntry, type MoneyKind } from "../src/utils/moneyBook.js";
import { checksDue } from "../src/utils/moneyCheck.js";
import { billNews, checkNews, eveningNews, eventNews, moneyLink, readMoneyEvent, wantsNews, type MoneyNews, type MoneyNotify } from "../src/utils/moneyNews.js";
import { billsDue, billsFrom } from "../src/utils/moneyRepeat.js";
import type { CommissionSettlement, Lead } from "../src/types/index.js";
import type { PayrollLine } from "../src/types/payroll.js";

export const config = { maxDuration: 60 };

// Vercel runs in UTC; the rules shared with the browser read a payment's time as the day it is HERE.
process.env.TZ = "Asia/Kolkata";

const ALLOWED = [new RegExp(`^https://${MONEY_APP_HOST.replace(/\./g, "\\.")}$`), /^https:\/\/dreamteamos\.vercel\.app$/, /^https:\/\/dreamteamos-[a-z0-9-]+\.vercel\.app$/, /^https:\/\/localhost$/, /^http:\/\/localhost(:\d+)?$/];

function cors(req: VercelRequest, res: VercelResponse) {
  const origin = String(req.headers.origin ?? "");
  if (!ALLOWED.some((re) => re.test(origin))) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function database(): admin.firestore.Firestore {
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "{}")) });
  return admin.firestore();
}

interface Person { uid: string; name: string; role: string; notify?: MoneyNotify; phones: string[] }

const personOf = (uid: string, u: admin.firestore.DocumentData): Person => ({
  uid, name: String(u.name || "").trim().slice(0, 40) || "Team member", role: String(u.role ?? ""), notify: u.moneyNotify, phones: [],
});

/** The four admins who keep the book, each with the phones the app is on. */
async function bookKeepers(db: admin.firestore.Firestore): Promise<Person[]> {
  const snap = await db.collection("users").where("role", "in", [...MONEY_ROLES]).get();
  const people = snap.docs.filter((d) => d.data().isActive !== false).map((d) => personOf(d.id, d.data()));
  await Promise.all(people.map(async (p) => { p.phones = await phonesOf(db, p.uid); }));
  return people;
}
const phonesOf = async (db: admin.firestore.Firestore, uid: string): Promise<string[]> =>
  (await db.collection("money_devices").where("userId", "==", uid).get()).docs.map((d) => d.id);

const LAST_MS = 9_999_999_999_999;
/** Read by id, one person's rows come newest first. The same event always has the same id. */
const rowId = (at: number, what: string, uid: string): string => `mny_${LAST_MS - Math.floor(at)}_${what.replace(/[^A-Za-z0-9_-]/g, "_")}_${uid}`;

interface Told {
  person: Person;
  news: MoneyNews;
  id: string;
  /** The entry it is about, to open it. */
  key?: string;
  /** Opens this inside the app instead of an entry. */
  open?: string;
  /** Their own doing: in the bell already read, on the phone without a sound. */
  own?: boolean;
  push: boolean;
  meta?: Record<string, unknown>;
}

/** A row in the bell and a push for each; a row that is there already has been told. Returns how many were new, and how many phones rang. */
async function tell(db: admin.firestore.Firestore, all: Told[]): Promise<{ told: number; rang: number }> {
  const fresh = (await Promise.all(all.map(async (t) => {
    try {
      await db.collection("notifications").doc(t.id).create({
        userId: t.person.uid, app: "money", type: t.news.type, title: t.news.title, message: t.news.body, read: !!t.own,
        link: moneyLink(t.person.role, t.key) + (t.open ? `?${t.open}` : ""),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        meta: { ...t.meta, ...(t.key ? { key: t.key } : {}), ...(t.open ? { open: t.open } : {}), ...(t.own ? { own: true } : {}) },
      });
      return t;
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      if (code === 6 || code === "already-exists" || /already exists/i.test(String((e as Error).message))) return null;
      throw e;
    }
  }))).filter((t): t is Told => !!t);
  return { told: fresh.length, rang: await ring(db, fresh.filter((t) => t.push)) };
}

async function ring(db: admin.firestore.Firestore, all: Told[]): Promise<number> {
  const messages = all.flatMap((t) => t.person.phones.map((token): admin.messaging.TokenMessage => ({
    token,
    // Data only: the app's service worker draws it (public … money-sw), once, and knows whether the app is on screen.
    data: {
      app: "money", id: t.id, type: t.news.type, title: t.news.title, body: t.news.body,
      link: `/money${t.key ? `?entry=${encodeURIComponent(t.key)}` : t.open ? `?${t.open}` : ""}`,
      ...(t.own ? { own: "1" } : {}),
    },
    webpush: { headers: { Urgency: t.own ? "normal" : "high", TTL: "86400" } },
  })));
  if (messages.length === 0) return 0;
  try {
    const sent = await admin.messaging().sendEach(messages);
    const gone = messages.filter((_, i) => ["messaging/invalid-registration-token", "messaging/registration-token-not-registered"].includes(String(sent.responses[i].error?.code)));
    await Promise.all(gone.map((m) => db.collection("money_devices").doc(m.token).delete()));
    return sent.successCount;
  } catch (e) {
    // The rows are written: the news is not lost, it only does not ring.
    console.error("[money] push failed:", e instanceof Error ? e.message : e);
    return 0;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") return daily(req, res);
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const token = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
  if (!token) return res.status(401).json({ error: "Sign in required" });
  let db: admin.firestore.Firestore, uid: string;
  try {
    db = database();
    uid = (await admin.auth().verifyIdToken(token)).uid;
  } catch {
    return res.status(401).json({ error: "Sign in required" });
  }
  try {
    const user = await db.collection("users").doc(uid).get();
    if (!user.exists || user.data()?.isActive === false || !isMoneyRole(user.data()?.role)) return res.status(403).json({ error: "Not allowed" });
    const me = personOf(uid, user.data()!);

    if (req.body?.action === "test") {
      me.phones = await phonesOf(db, uid);
      const only = typeof req.body.token === "string" ? req.body.token : "";
      if (only) me.phones = me.phones.filter((t) => t === only);
      const news = { type: "money_test", title: "Notifications work", body: "This is how an expense, an income or a reminder reaches this phone." };
      return res.status(200).json({ ok: true, phones: me.phones.length, rang: await ring(db, [{ person: me, news, id: `test_${Date.now()}`, push: true }]) });
    }

    if (req.body?.action === "tell") {
      const event = readMoneyEvent(req.body.event);
      if (!event) return res.status(400).json({ error: "Not an event" });
      // Kept on a phone that was offline for a fortnight: nobody needs to hear it now.
      if (Date.now() - event.at > 14 * 86_400_000) return res.status(200).json({ ok: true, told: 0, rang: 0 });
      const news = eventNews(event, me.name);
      const people = await bookKeepers(db);
      const key = event.act === "deleted" ? undefined : event.key;
      return res.status(200).json({ ok: true, ...(await tell(db, people.map((person) => {
        const own = person.uid === uid;
        return {
          person, news, key, own, id: rowId(event.at, event.id, person.uid), push: wantsNews(person.notify, own ? "own" : "entries"),
          meta: { what: event.what, category: event.category, amount: event.amount, by: uid },
        };
      }).map(withoutBlanks))) });
    }
    return res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    console.error("[money]", e);
    return res.status(500).json({ error: "Internal server error" });
  }
}

/** Firestore refuses `undefined`. */
const withoutBlanks = (t: Told): Told => ({ ...t, meta: Object.fromEntries(Object.entries(t.meta ?? {}).filter(([, v]) => v !== undefined)) });

// ── The daily notices ──────────────────────────────────────────────────────────────────────────────────────────────

const CLAIM = "app_settings/money_reminders";
type Slot = "morning" | "evening";
/** Vercel's free crons come within the hour they are set for: 09:30 to 10:29 and 20:30 to 21:29. */
const slotAt = (hour: number): Slot | null => (hour >= 9 && hour < 12 ? "morning" : hour >= 20 && hour < 23 ? "evening" : null);

async function daily(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET;
  const denied = secret ? cronAuthProblem(req.headers as Record<string, unknown>, secret) : null;
  if (denied) return res.status(denied.status).json({ error: denied.error });
  const now = Date.now(), today = istDay(now), slot = slotAt(istHour(now));
  if (!slot) return res.status(202).json({ ok: true, ran: false, why: "not the hour for a notice" });
  try {
    const db = database();
    const claim = db.doc(CLAIM);
    const mine = await db.runTransaction(async (tx) => {
      const had = await tx.get(claim);
      if (had.data()?.[slot] === today) return false;
      tx.set(claim, { [slot]: today }, { merge: true });
      return true;
    });
    if (!mine) return res.status(202).json({ ok: true, ran: false, why: "done today" });
    try {
      return res.status(200).json({ ok: true, ran: true, slot, ...(await (slot === "morning" ? morning : evening)(db, today)) });
    } catch (e) {
      await claim.set({ [slot]: null }, { merge: true }); // the next call may try again
      throw e;
    }
  } catch (e) {
    console.error("[money] daily", e);
    return res.status(500).json({ error: "Internal server error" });
  }
}

/** The accounts the book is counted in. None with a starting day: it has not begun, and there is nothing to say. */
async function openAccounts(db: admin.firestore.Firestore): Promise<{ all: MoneyAccount[]; live: MoneyAccount[]; from: string }> {
  const all = (await db.collection("money_accounts").get()).docs.map((d) => toMoneyAccount(d.id, d.data()));
  const live = all.filter((a) => !a.archived && a.openingDate);
  return { all, live, from: live.map((a) => a.openingDate).sort()[0] ?? "" };
}

/** Only people with the app on a phone: nobody asked DTS-OS's bell for a daily notice. */
const withPhones = async (db: admin.firestore.Firestore, what: keyof MoneyNotify): Promise<Person[]> => (await bookKeepers(db)).filter((p) => p.phones.length > 0 && wantsNews(p.notify, what));

const toAll = (people: Person[], today: string, what: string, news: MoneyNews, open?: string): Told[] =>
  people.map((person) => ({ person, news, open, id: rowId(Date.now(), `${what}_${today}`, person.uid), push: true }));

async function morning(db: admin.firestore.Firestore, today: string) {
  const people = await withPhones(db, "reminders");
  if (people.length === 0) return { told: 0, rang: 0 };
  const { live, from } = await openAccounts(db);
  if (!from) return { told: 0, rang: 0 };
  const news: Told[] = [];

  // A month nobody checked: said on the 1st, and again on these days while it waits.
  const due = checksDue(live, today);
  if (due.accounts.length > 0 && [1, 3, 7, 12].includes(Number(today.slice(8)))) news.push(...toAll(people, today, "check", checkNews(due.day, due.accounts.map((a) => a.name)), "do=check"));

  // The usual bills: on their day, and once more three days later.
  const spent = await db.collection("expenses").where("date", ">=", billsFrom(today)).get();
  const bills = billsDue(spent.docs.map((d) => toMoneyEntry("expense", d.id, d.data())), today, from).filter((b) => b.day === today || addDays(b.day, 3) === today);
  if (bills.length > 0) news.push(...toAll(people, today, "bills", billNews(bills.map((b) => ({ title: b.title, amount: b.last.amount }))), "do=bills"));
  return tell(db, news);
}

/** Leads with a sale written since the books opened, as the page reads them (`services/moneyAuto`): without their index, every lead with a sale. */
async function soldSince(db: admin.firestore.Firestore, since: admin.firestore.Timestamp): Promise<admin.firestore.QuerySnapshot> {
  const sold = db.collection("leads").where("saleDone", "==", true);
  try { return await sold.where("lastUpdated", ">=", since).get(); }
  catch (e) {
    const code = (e as { code?: unknown }).code;
    if (code !== 9 && code !== "failed-precondition") throw e;
    return sold.get();
  }
}

async function evening(db: admin.firestore.Firestore, today: string) {
  const people = await withPhones(db, "evening");
  if (people.length === 0) return { told: 0, rang: 0 };
  const { all, live, from } = await openAccounts(db);
  if (!from) return { told: 0, rang: 0 };

  const since = admin.firestore.Timestamp.fromMillis(Date.parse(`${from}T00:00:00+05:30`));
  const [expenses, incomes, transfers, leads, payroll, settlements] = await Promise.all([
    db.collection("expenses").where("date", ">=", from).get(),
    db.collection("other_income").where("date", ">=", from).get(),
    db.collection("money_transfers").where("date", ">=", from).get(),
    soldSince(db, since),
    db.collection("payroll_lines").where("paidAt", ">=", since).get(),
    db.collection("commission_settlements").where("paidAt", ">=", since).get(),
  ]);
  const entries = ([["expense", expenses], ["income", incomes]] as [MoneyKind, admin.firestore.QuerySnapshot][]).flatMap(([kind, snap]) => snap.docs.map((d) => toMoneyEntry(kind, d.id, d.data())));
  const ledger = buildLedger({
    entries, accounts: all,
    transfers: transfers.docs.map((d) => toTransfer(d.id, d.data())),
    leads: leads.docs.map((d) => ({ id: d.id, ...d.data() }) as Lead),
    payroll: payroll.docs.map((d) => ({ id: d.id, ...d.data() }) as PayrollLine),
    settlements: settlements.docs.map((d) => ({ id: d.id, ...d.data() }) as CommissionSettlement),
  }).filter((l) => isCounted(l, live));
  const moved = ledger.filter((l) => l.date === today);
  // Typed today counts too, whatever day it is for: "nothing was added" would be wrong.
  const byHand = ledger.filter((l) => !l.auto && (l.date === today || (l.createdAtSec > 0 && istDay(l.createdAtSec * 1000) === today))).length;
  // A Sunday or a holiday with nothing on it is a day off.
  if (moved.length === 0 && byHand === 0 && (new Date(`${today}T00:00:00Z`).getUTCDay() === 0 || (await db.collection("holidays").doc(today).get()).exists)) return { told: 0, rang: 0 };

  const { income, expense } = ledgerTotals(moved);
  const news = eveningNews({ income, expense, byHand, total: totalBalance(live, accountFigures(live, ledger)) });
  return tell(db, toAll(people, today, "evening", news, byHand === 0 ? "add=expense" : undefined));
}
