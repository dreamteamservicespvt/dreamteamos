/**
 * Nidhi's server (2026-12-23): the AI of the money book, for the four admins who keep it.
 *
 *   POST {action:"talk", brief, voice, skip}   a one-time key for a spoken talk. The device then talks with Google directly (sound both ways, no
 *                                              detour through here); her instructions are locked into the key. `skip`: fingerprints of keys Google said
 *                                              are used up a moment ago.
 *   POST {action:"answer", brief, turns, from} what was typed, photographed or recorded, and what was said before → what she says, or which of her
 *                                              tools she wants (`utils/nidhi.NIDHI_TOOLS`). The device carries them out and asks again.
 *
 * She never touches the book from here: every entry is written by the device, after a yes, by the same rules as the form. Nothing of a talk is kept or
 * logged. The app's own Gemini keys stay on the server. What Google gets to know is in `utils/nidhi.NidhiBrief`.
 *
 * Node ESM on Vercel: every relative import here, and in what it reads, ends in `.js` (CLAUDE.md §28). Check after editing:
 *   npx esbuild api/money-ai.ts --bundle --platform=node --format=esm --external:firebase-admin --external:@vercel/node --log-level=error --outfile=/dev/null
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import admin from "firebase-admin";
import { MONEY_APP_HOST, isMoneyRole } from "../src/utils/moneyApp.js";
import { nidhiVoice, readBrief } from "../src/utils/nidhi.js";
import { KeyRing, NidhiError, answer, readTurns, talkKey } from "../src/utils/nidhiBrain.js";

export const config = { maxDuration: 60 };

const ALLOWED = [new RegExp(`^https://${MONEY_APP_HOST.replace(/\./g, "\\.")}$`), /^https:\/\/dreamteamos\.vercel\.app$/, /^https:\/\/dreamteamos-[a-z0-9-]+\.vercel\.app$/, /^https:\/\/localhost$/, /^http:\/\/localhost(:\d+)?$/];

function cors(req: VercelRequest, res: VercelResponse) {
  const origin = String(req.headers.origin ?? "");
  if (!ALLOWED.some((re) => re.test(origin))) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function database(): admin.firestore.Firestore {
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "{}")) });
  return admin.firestore();
}

/** The company's Gemini keys: the environment's and those in AI Accounts, without the ones other parts of the app found finished. */
async function readKeys(db: admin.firestore.Firestore, before?: Promise<KeyRing>): Promise<KeyRing> {
  const keys: string[] = [];
  for (const prefix of ["API_KEY_", "VITE_API_KEY_"]) for (let i = 1; i <= 40; i++) keys.push(process.env[`${prefix}${i}`] ?? "");
  for (const name of ["GEMINI_API_KEY", "API_KEY", "VITE_API_KEY"]) keys.push(process.env[name] ?? "");
  const [listed, health] = await Promise.allSettled([db.collection("gemini_api_keys").limit(60).get(), db.doc("devos_health/current").get()]);
  if (listed.status === "fulfilled") for (const d of listed.value.docs) { const k = d.data() as { key?: string; status?: string }; if (k.key && k.status !== "failed") keys.push(k.key); }
  const found = health.status === "fulfilled" ? (health.value.data()?.deadKeys as { fp: string; until: number }[] | undefined) ?? [] : [];
  const dead = found.filter((k) => k.until > Date.now()).map((k) => k.fp);
  return new KeyRing(keys.map((k) => k.trim()).filter((k) => k.length > 20), dead, Date.now, Math.random(), await before?.catch(() => undefined));
}

/**
 * Kept while this server runs, with what it learned about each key; read again now and then, for a key that was added. When there was none left to ask
 * (`dry`), a new one is what everybody waits for: then the list is read again with the next call, once the last reading is half a minute old.
 */
const KEYS_FOR_MS = 15 * 60_000, DRY_FOR_MS = 30_000;
let ring: { at: number; dry: boolean; keys: Promise<KeyRing> } | null = null;
function keyRing(db: admin.firestore.Firestore): Promise<KeyRing> {
  if (!ring || Date.now() - ring.at > (ring.dry ? DRY_FOR_MS : KEYS_FOR_MS)) {
    const mine = { at: Date.now(), dry: false, keys: readKeys(db, ring?.keys) };
    mine.keys.catch(() => { if (ring === mine) ring = null; });
    ring = mine;
  }
  return ring.keys;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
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
    const [user, keys] = await Promise.all([db.collection("users").doc(uid).get(), keyRing(db)]);
    if (!user.exists || user.data()?.isActive === false || !isMoneyRole(user.data()?.role)) return res.status(403).json({ error: "Not allowed" });

    const brief = readBrief(req.body?.brief);
    if (!brief) return res.status(400).json({ error: "No brief" });
    if (keys.size === 0) { if (ring) ring.dry = true; return res.status(503).json({ error: "No key" }); }
    const deps = { ring: keys, onDead: (fingerprint: string) => console.warn("[money-ai] a key is finished:", fingerprint) };

    if (req.body?.action === "talk") {
      const skip = (Array.isArray(req.body.skip) ? req.body.skip : []).filter((s: unknown): s is string => typeof s === "string");
      return res.status(200).json(await talkKey(brief, nidhiVoice(req.body.voice), skip, deps));
    }
    if (req.body?.action === "answer") {
      const turns = readTurns(req.body.turns);
      if (!turns) return res.status(400).json({ error: "Nothing to answer" });
      return res.status(200).json(await answer(brief, turns, typeof req.body.from === "string" ? req.body.from : undefined, deps));
    }
    return res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    const busy = e instanceof NidhiError;
    if (busy && e.kind === "busy" && ring) ring.dry = true;
    console.error("[money-ai]", busy ? `${e.kind}: ${e.message}` : e);
    return res.status(busy ? (e.kind === "busy" ? 503 : 502) : 500).json({ error: busy && e.kind === "busy" ? "Busy" : "Internal server error" });
  }
}
