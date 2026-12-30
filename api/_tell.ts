/**
 * One bell and one push for one person, once per key. Shared by the daily checks (`late-work`, `daily-streak`).
 * The underscore keeps Vercel from making it a function of its own.
 */
import admin from "firebase-admin";

const APP_ICON = "https://dreamteamos.vercel.app/icon-192.png";

export const alreadyThere = (e: unknown): boolean => {
  const code = (e as { code?: unknown }).code;
  return code === 6 || code === "already-exists" || /already exists/i.test(String((e as Error)?.message));
};

/** One bell and one push, once per key. */
export async function tellOnce(db: admin.firestore.Firestore, source: string, n: { key: string; uid: string; type: string; title: string; message: string; link: string; image?: string }): Promise<boolean> {
  try {
    await db.collection("notifications").doc(n.key.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 1400)).create({
      userId: n.uid, type: n.type, title: n.title, message: n.message, link: n.link, read: false, ...(n.image ? { image: n.image } : {}),
      createdAt: admin.firestore.FieldValue.serverTimestamp(), meta: { source },
    });
  } catch (e) {
    if (alreadyThere(e)) return false;
    throw e;
  }
  try {
    const tokens = (await db.collection("fcmTokens").where("userId", "==", n.uid).get()).docs.map((d) => String((d.data() as { token?: string }).token ?? d.id)).filter(Boolean);
    if (tokens.length) {
      const sent = await admin.messaging().sendEachForMulticast({
        tokens,
        data: { title: n.title, body: n.message, type: n.type, channelId: "default", link: n.link, icon: APP_ICON, ...(n.image ? { image: n.image } : {}) },
        android: { priority: "high", ttl: 86_400_000 },
        webpush: { headers: { Urgency: "normal" } },
      });
      const gone = ["messaging/invalid-registration-token", "messaging/registration-token-not-registered"];
      await Promise.all(sent.responses.map((r, i) => (!r.success && gone.includes(String(r.error?.code)) ? db.collection("fcmTokens").doc(tokens[i]).delete() : null)));
    }
  } catch (e) {
    console.warn(`[${source}] push failed:`, e instanceof Error ? e.message : e);
  }
  return true;
}
