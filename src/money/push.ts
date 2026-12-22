import { getMessaging, getToken } from "firebase/messaging";
import { collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import app, { db } from "@/services/firebase";
import { MONEY_APP_HOST } from "@/utils/moneyApp";
import { kept, platform } from "@/money/device";

/**
 * This phone's place on the list that rings (`money_devices/{token}`, read by `api/money`). A list of its own, apart from DTS-OS's
 * `fcmTokens`: the money news belongs on the phones that have this app, and DTS-OS's news does not belong here.
 */

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
const TOKEN = "dts.money.token";
const DEVICE = "dts_device_id";

export type PushState = "on" | "off" | "blocked" | "none";

/** `none`: this browser cannot do it (an iPhone only can once the app is on its home screen). */
export function pushState(): PushState {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return "none";
  return Notification.permission === "granted" ? "on" : Notification.permission === "denied" ? "blocked" : "off";
}

/** The worker that draws the notifications. Only at the app's own address: at DTS-OS's it would replace the one that rings for calls. */
export const hasWorker = typeof location !== "undefined" && (location.hostname === MONEY_APP_HOST || location.hostname === "localhost");
export async function startWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!hasWorker || !("serviceWorker" in navigator)) return null;
  try { return await navigator.serviceWorker.register("/money-sw.js", { updateViaCache: "none" }); } catch { return null; }
}

function deviceId(): string {
  const had = kept.get(DEVICE);
  if (had) return had;
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  kept.set(DEVICE, id);
  return id;
}

/** Puts this phone on the list, and takes off what this phone was listed as before: one phone rings once, for the person signed in on it. */
async function listPhone(uid: string): Promise<string | null> {
  if (!VAPID_KEY || !await startWorker()) return null;
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: await navigator.serviceWorker.ready });
  if (!token) return null;
  const device = deviceId();
  await setDoc(doc(db, "money_devices", token), { userId: uid, token, deviceId: device, platform, seenAt: serverTimestamp() });
  kept.set(TOKEN, token);
  const before = await getDocs(query(collection(db, "money_devices"), where("deviceId", "==", device)));
  await Promise.all(before.docs.filter((d) => d.id !== token).map((d) => deleteDoc(d.ref)));
  return token;
}

/** One attempt at a time; the same answer for everybody who asks meanwhile. */
let listing: Promise<string | null> | null = null;
/** At every start: the phone may have been given a new token since, or signed in by somebody else. Quiet when it cannot. */
export const refreshPhone = (uid: string): Promise<string | null> =>
  pushState() !== "on" ? Promise.resolve(null) : (listing ??= listPhone(uid).catch(() => null).finally(() => { listing = null; }));

/** From a tap: the phone's own question first, then the list. */
export async function turnOnPush(uid: string): Promise<{ state: PushState; listed: boolean }> {
  if (pushState() === "none") return { state: "none", listed: false };
  try { await Notification.requestPermission(); } catch { /* the state below says how it went */ }
  const state = pushState();
  return { state, listed: state === "on" && !!await refreshPhone(uid) };
}

export const thisToken = (): string | null => kept.get(TOKEN);

/** Signing out: nobody rings here any more. */
export async function unlistPhone(): Promise<void> {
  const token = thisToken();
  kept.set(TOKEN, null);
  if (token) await deleteDoc(doc(db, "money_devices", token));
}
