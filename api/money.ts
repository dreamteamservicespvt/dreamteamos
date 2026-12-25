/**
 * The money book's server (2026-12-22): who is told when money moves, and the two daily notices of the DTS Money app.
 *
 * The book itself is written by the browser (`services/moneyBook`, `services/moneyAccounts`); this only tells people about it.
 *
 *   POST {action:"tell", event}  an admin's device says what was just added, changed or deleted (`utils/moneyNews.MoneyEvent`): it goes into the
 *                                bell of each of the four admins, and to every phone that has the app. Told once, however often it is sent.
 *   POST {action:"key", of}      the key of "My details" (`utils/moneySeal`): `company` to the four admins, `me` to that person alone. Made at the first call, never changed.
 *   POST {action:"test"}         "Send a test" in the app's settings: a push to the caller's own phones.
 *   GET                          the daily crons (`vercel.json`). About 09:30: a month nobody has checked against the bank, and the usual bills
 *                                not added yet. About 20:30: the day in one line. These only for people who have the app on a phone. At both:
 *                                what somebody asked Nidhi to be reminded of, whether they have the app or not. Without `CRON_SECRET` it is
 *                                open, like `api/devos`: each notice runs in its own hours only, once a day.
 *
 * The news and the phones of a person are in `notification_state/{uid}`, which only that person can open (`utils/moneyNews.BELL`): the amounts may
 * not lie in `notifications`, which the whole staff can read. Somebody without the app gets a row there all the same, without a figure in it
 * (`plainNews`), for DTS-OS's bell. The phones are apart from DTS-OS's `fcmTokens`: the two apps have different addresses, and neither may be
 * rung with the other's news.
 *
 * Node ESM on Vercel: every relative import here, and in what it reads, ends in `.js` (CLAUDE.md §28). Check after editing:
 *   npx esbuild api/money.ts --bundle --platform=node --format=esm --external:firebase-admin --external:@vercel/node --log-level=error --outfile=/dev/null
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import admin from "firebase-admin";
import { randomBytes } from "node:crypto";
import { addDays, istDay, istHour } from "../src/devos/core/days.js";
import { cronAuthProblem } from "../src/utils/cronAuth.js";
import { accountFigures, booksStart, buildLedger, isCounted, ledgerTotals, toMoneyAccount, toTransfer, totalBalance, type MoneyAccount } from "../src/utils/moneyAccounts.js";
import { MONEY_APP_HOST, MONEY_ROLES, isMoneyRole } from "../src/utils/moneyApp.js";
import { toMoneyEntry, type MoneyKind } from "../src/utils/moneyBook.js";
import { checksDue } from "../src/utils/moneyCheck.js";
import {
  ASKED_PLAIN, BELL, UNSAID, askedNews, billNews, checkNews, eveningNews, eventNews, moneyLink, phonesIn, plainNews, readMoneyEvent, roomFor, wantsNews,
  type KeptNews, type ListedPhone, type MoneyBell, type MoneyNews, type MoneyNotify,
} from "../src/utils/moneyNews.js";
import { remindersIn, toTell, type KeptReminder } from "../src/utils/moneyReminders.js";
import { billsAside, billsDue, billsFrom } from "../src/utils/moneyRepeat.js";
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

interface Person {
  uid: string;
  name: string;
  role: string;
  notify?: MoneyNotify;
  phones: ListedPhone[];
  /** What they asked to be reminded of. */
  asked: KeptReminder[];
  /** Nobody could say whether these phones are still in the right hands: they ring without a figure. */
  unsure?: boolean;
}

const personOf = (uid: string, u: admin.firestore.DocumentData): Person => ({
  uid, name: String(u.name || "").trim().slice(0, 40) || "Team member", role: String(u.role ?? ""), notify: u.moneyNotify, phones: [], asked: [],
});

const bellOf = (db: admin.firestore.Firestore, uid: string) => db.collection(BELL).doc(uid);
const theirsOf = async (db: admin.firestore.Firestore, uid: string): Promise<Pick<Person, "phones" | "asked">> => {
  const bell = (await bellOf(db, uid).get()).data() as MoneyBell | undefined;
  return { phones: phonesIn(bell), asked: remindersIn(bell) };
};

/** A phone's clock may be this far behind the server's. */
const CLOCKS = 5 * 60_000;

/**
 * Since when each person's sign-ins count, in ms: changing the password ends the older ones everywhere. A phone that was lost must not go on
 * showing the amounts on its lock screen, so one its owner has not opened the app on since then is not rung. Null: the service does not answer.
 */
async function signedInSince(uids: string[]): Promise<Map<string, number> | null> {
  try {
    const { users } = await admin.auth().getUsers(uids.map((uid) => ({ uid })));
    return new Map(users.map((u) => [u.uid, Date.parse(u.tokensValidAfterTime ?? "") || 0]));
  } catch (e) {
    console.error("[money] sign-ins:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The four admins who keep the book, each with the phones the app is on. */
async function bookKeepers(db: admin.firestore.Firestore): Promise<Person[]> {
  const snap = await db.collection("users").where("role", "in", [...MONEY_ROLES]).get();
  const people = snap.docs.filter((d) => d.data().isActive !== false).map((d) => personOf(d.id, d.data()));
  if (people.length === 0) return people;
  const [since] = await Promise.all([signedInSince(people.map((p) => p.uid)), ...people.map(async (p) => { Object.assign(p, await theirsOf(db, p.uid)); })]);
  for (const p of people) {
    if (since) p.phones = p.phones.filter((f) => f.seenAt >= (since.get(p.uid) ?? Infinity) - CLOCKS); // nobody signs in by this name any more: no phone either
    else p.unsure = true;
  }
  // Signed out without the internet, a phone stays on the list of the one before: it rings once, for the last who opened the app on it.
  const last = new Map<string, ListedPhone>();
  for (const f of people.flatMap((p) => p.phones)) if (f.seenAt >= (last.get(f.token)?.seenAt ?? -1)) last.set(f.token, f);
  for (const p of people) p.phones = p.phones.filter((f) => last.get(f.token) === f);
  return people;
}

/** The place of one event in a person's bell: always the same, so that it is told once. */
const newsId = (what: string): string => `n_${what.replace(/[^A-Za-z0-9_-]/g, "_")}`;

interface Told {
  person: Person;
  id: string;
  news: KeptNews;
  push: boolean;
  /** What DTS-OS's bell says instead, for somebody without the app. */
  plain?: MoneyNews;
  /** The reminders this is about: said with it, they are not said again. */
  asked?: { ids: string[]; day: string };
}

/** Into the bell of each and to their phones; what is there already has been told. Returns how many were new, and how many phones rang. */
async function tell(db: admin.firestore.Firestore, all: Told[]): Promise<{ told: number; rang: number }> {
  const done = await Promise.allSettled(all.map(async (t): Promise<Told | null> => {
    const mine = bellOf(db, t.person.uid);
    const came = await db.runTransaction(async (tx) => {
      const bell = (await tx.get(mine)).data() as MoneyBell | undefined;
      const off = roomFor(bell, t.id, t.news.at);
      if (!off) return false;
      const gone = admin.firestore.FieldValue.delete();
      const still = new Set(remindersIn(bell).map((r) => r.id));
      const said = (t.asked?.ids ?? []).filter((id) => still.has(id)).map((id) => [id, { told: t.asked!.day }]);
      tx.set(mine, {
        moneyNews: { [t.id]: withoutBlanks(t.news), ...Object.fromEntries(off.map((id) => [id, gone])) },
        ...(said.length > 0 ? { moneyReminders: Object.fromEntries(said) } : {}),
      }, { merge: true });
      return true;
    });
    if (came && t.plain && t.person.phones.length === 0) await tellInDtsOs(db, t, t.plain);
    return came ? t : null;
  }));
  const fresh = done.flatMap((d) => (d.status === "fulfilled" && d.value ? [d.value] : []));
  const rang = await ring(db, fresh.filter((t) => t.push));
  // Whoever was told has heard it. The device sends it again, and then only the one that failed is new.
  const failed = done.find((d): d is PromiseRejectedResult => d.status === "rejected");
  if (failed) throw failed.reason;
  return { told: fresh.length, rang };
}

async function tellInDtsOs(db: admin.firestore.Firestore, t: Told, plain: MoneyNews): Promise<void> {
  await db.collection("notifications").doc(`mny_${t.id}_${t.person.uid}`).set({
    userId: t.person.uid, type: plain.type, title: plain.title, message: plain.body, read: false,
    link: moneyLink(t.person.role, t.news.key), createdAt: admin.firestore.FieldValue.serverTimestamp(),
  }).catch((e) => console.error("[money] DTS-OS's bell:", e instanceof Error ? e.message : e));
}

/** Firestore refuses `undefined`. */
const withoutBlanks = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

async function ring(db: admin.firestore.Firestore, all: Pick<Told, "person" | "id" | "news">[]): Promise<number> {
  const calls = all.flatMap(({ person, id, news }) => person.phones.map((phone) => ({
    uid: person.uid, phone,
    message: {
      token: phone.token,
      // Data only: the app's service worker draws it (public/money-sw.js), once, and knows whether the app is on screen.
      data: {
        app: "money", id, type: news.type, ...(person.unsure ? UNSAID : { title: news.title, body: news.body }),
        link: `/money${news.key ? `?entry=${encodeURIComponent(news.key)}` : news.open ? `?${news.open}` : ""}`,
        ...(news.own ? { own: "1" } : {}),
      },
      webpush: { headers: { Urgency: news.own ? "normal" : "high", TTL: "86400" } },
    } satisfies admin.messaging.TokenMessage,
  })));
  if (calls.length === 0) return 0;
  try {
    const sent = await admin.messaging().sendEach(calls.map((c) => c.message));
    const gone = calls.filter((_, i) => ["messaging/invalid-registration-token", "messaging/registration-token-not-registered"].includes(String(sent.responses[i].error?.code)));
    await Promise.all(gone.map(({ uid, phone }) => bellOf(db, uid).set({ moneyPhones: { [phone.device]: admin.firestore.FieldValue.delete() } }, { merge: true })));
    return sent.successCount;
  } catch (e) {
    // It is in the bell: the news is not lost, it only does not ring.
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
      me.phones = (await theirsOf(db, uid)).phones;
      const only = typeof req.body.token === "string" ? req.body.token : "";
      if (only) me.phones = me.phones.filter((f) => f.token === only);
      const news = { type: "money_test", title: "Notifications work", body: "This is how an expense, an income or a reminder reaches this phone.", at: Date.now() };
      return res.status(200).json({ ok: true, phones: me.phones.length, rang: await ring(db, [{ person: me, news, id: `test_${news.at}` }]) });
    }

    if (req.body?.action === "key") {
      const of = req.body.of === "company" ? "company" : req.body.of === "me" ? uid : null;
      if (!of) return res.status(400).json({ error: "Whose key?" });
      const place = db.collection("money_vault_keys").doc(of);
      // Two phones that ask in the same moment get the same one.
      const key = await db.runTransaction(async (tx) => {
        const had = (await tx.get(place)).data()?.key;
        if (typeof had === "string" && had) return had;
        const made = randomBytes(32).toString("base64");
        tx.set(place, { key: made, at: Date.now() });
        return made;
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ ok: true, key });
    }

    if (req.body?.action === "tell") {
      const event = readMoneyEvent(req.body.event);
      if (!event) return res.status(400).json({ error: "Not an event" });
      // Kept on a phone that was offline for a fortnight: nobody needs to hear it now.
      if (Date.now() - event.at > 14 * 86_400_000) return res.status(200).json({ ok: true, told: 0, rang: 0 });
      const news = eventNews(event, me.name), plain = plainNews(event, me.name);
      const people = await bookKeepers(db);
      // The list is in the order of `at`: a phone whose clock runs ahead would keep its news on top until that day comes.
      const at = Math.min(event.at, Date.now());
      return res.status(200).json({ ok: true, ...(await tell(db, people.map((person): Told => {
        const own = person.uid === uid;
        return {
          person, id: newsId(event.id), push: wantsNews(person.notify, own ? "own" : "entries"), plain: own ? undefined : plain,
          news: { ...news, at, ...(own ? { own, read: true } : {}), key: event.act === "deleted" ? undefined : event.key, what: event.what, category: event.category },
        };
      }))) });
    }
    return res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    console.error("[money]", e);
    return res.status(500).json({ error: "Internal server error" });
  }
}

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
      const all = await bookKeepers(db), own = await tell(db, askedFor(all, today, slot));
      // The usual two: only for people with the app on a phone. Nobody asked DTS-OS's bell for a daily notice.
      const people = all.filter((p) => p.phones.length > 0);
      const usual = await (slot === "morning" ? morning : evening)(db, people.filter((p) => wantsNews(p.notify, slot === "morning" ? "reminders" : "evening")), today);
      return res.status(200).json({ ok: true, ran: true, slot, told: own.told + usual.told, rang: own.rang + usual.rang });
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

/**
 * "20th na GST gurthu cheyyi": said on its day, to the one who asked, whatever else is switched off, and in DTS-OS's bell when the app is on no phone of
 * theirs. In the evening once more for what was asked for after the morning's round.
 */
const askedFor = (people: Person[], today: string, slot: Slot): Told[] => people.flatMap((person) => {
  const due = toTell(person.asked, today);
  if (due.length === 0) return [];
  return [{ person, id: newsId(`asked_${today}_${slot}`), news: { ...askedNews(due), at: Date.now() }, push: true, plain: ASKED_PLAIN, asked: { ids: due.map((r) => r.id), day: today } }];
});

const toAll = (people: Person[], today: string, what: string, news: MoneyNews, open?: string): Told[] =>
  people.map((person) => ({ person, id: newsId(`${what}_${today}`), news: { ...news, at: Date.now(), open }, push: true }));

async function morning(db: admin.firestore.Firestore, people: Person[], today: string) {
  if (people.length === 0) return { told: 0, rang: 0 };
  const { all, live, from } = await openAccounts(db);
  if (!from) return { told: 0, rang: 0 };
  const news: Told[] = [];

  // A month nobody checked: said on the 1st, and again on these days while it waits.
  const due = checksDue(live, today);
  if (due.accounts.length > 0 && [1, 3, 7, 12].includes(Number(today.slice(8)))) news.push(...toAll(people, today, "check", checkNews(due.day, due.accounts.map((a) => a.name)), "do=check"));

  // The usual bills: on their day, and once more three days later.
  const spent = await db.collection("expenses").where("date", ">=", billsFrom(today)).get();
  const aside = billsAside(all, today.slice(0, 7));
  const bills = billsDue(spent.docs.map((d) => toMoneyEntry("expense", d.id, d.data())), today, booksStart(all)).filter((b) => !aside.includes(b.key) && (b.day === today || addDays(b.day, 3) === today));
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

async function evening(db: admin.firestore.Firestore, people: Person[], today: string) {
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
  }).filter((l) => isCounted(l, all));
  const moved = ledger.filter((l) => l.date === today);
  // Typed today counts too, whatever day it is for: "nothing was added" would be wrong.
  const byHand = ledger.filter((l) => !l.auto && (l.date === today || (l.createdAtSec > 0 && istDay(l.createdAtSec * 1000) === today))).length;
  // A Sunday or a holiday with nothing on it is a day off.
  if (moved.length === 0 && byHand === 0 && (new Date(`${today}T00:00:00Z`).getUTCDay() === 0 || (await db.collection("holidays").doc(today).get()).exists)) return { told: 0, rang: 0 };

  const { income, expense } = ledgerTotals(moved);
  const news = eveningNews({ income, expense, byHand, total: totalBalance(live, accountFigures(live, ledger)) });
  return tell(db, toAll(people, today, "evening", news, byHand === 0 ? "add=expense" : undefined));
}
