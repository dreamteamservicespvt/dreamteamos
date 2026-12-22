import { useCallback, useEffect, useRef, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import { BELL, newsIn, type KeptNews, type MoneyBell } from "@/utils/moneyNews";
import { isApple } from "@/money/device";
import { pushState } from "@/money/push";

/** What the bell holds: the money news of this person (`api/money` writes it into their own document), the newest first. */
export interface News {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  /** When it happened, in ms. */
  at: number;
  /** Their own doing: in the list, never as a banner. */
  own: boolean;
  /** Where a tap leads inside the app; empty when there is nothing to open. */
  open: string;
  what?: string;
  category?: string;
}

const toNews = ([id, n]: [string, KeptNews]): News => ({
  id, type: n.type, title: n.title, body: n.body ?? "", read: n.read === true, own: n.own === true, at: n.at, what: n.what, category: n.category,
  open: n.key ? `entry=${encodeURIComponent(n.key)}` : n.open ?? "",
});
/** What the phone was sent (`public/money-sw.js` hands it over while the app is on the screen), as the same news. */
const fromPush = (d: Record<string, string>): News => ({
  id: d.id, type: d.type, title: d.title, body: d.body, read: false, own: d.own === "1", at: Date.now(), open: (d.link ?? "").split("?")[1] ?? "",
});

/** News older than this was missed, not "just now": it waits in the bell and does not drop in from above. */
const JUST_NOW = 90_000;

/** `quiet`: the app is locked, so nothing may show on it. */
export function useNews(uid: string, quiet: boolean) {
  const [rows, setRows] = useState<News[] | null>(null);
  const [banner, setBanner] = useState<News | null>(null);
  const told = useRef(new Set<string>());
  const isQuiet = useRef(quiet);
  isQuiet.current = quiet;

  /** Drops in from above, once, however it came here. False: it cannot be seen now, so the phone has to say it. */
  const show = useCallback((n: News): boolean => {
    if (isQuiet.current || document.visibilityState !== "visible") return false;
    if (!told.current.has(n.id) && !n.own) setBanner(n);
    told.current.add(n.id);
    return true;
  }, []);

  useEffect(() => {
    let first = true;
    return onSnapshot(doc(db, BELL, uid), (snap) => {
      const next = newsIn(snap.data() as MoneyBell | undefined).map(toNews);
      setRows(next);
      // An iPhone draws every push itself, also over the open app: a second one from us would be one too many.
      const rings = isApple && pushState() === "on";
      if (!first && !rings) next.filter((n) => !n.read && !told.current.has(n.id) && Date.now() - n.at < JUST_NOW).reverse().forEach(show);
      if (first || rings) next.forEach((n) => told.current.add(n.id));
      first = false;
    }, () => setRows((had) => had ?? []));
  }, [uid, show]);

  // While the app is on the screen the worker asks it to show the news itself, and rings only when it does not answer.
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const hear = (e: MessageEvent) => { if (e.data?.news && e.ports[0]) e.ports[0].postMessage(show(fromPush(e.data.news)) ? "shown" : "no"); };
    worker.addEventListener("message", hear);
    return () => worker.removeEventListener("message", hear);
  }, [show]);

  const unread = rows?.filter((n) => !n.read).length ?? 0;
  useEffect(() => {
    if (!rows) return;
    const icon = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    (unread > 0 ? icon.setAppBadge?.(unread) : icon.clearAppBadge?.())?.catch(() => undefined);
  }, [rows, unread]);

  /** Seen in the list: read on every device of this person, and gone from the phone's own list. */
  const readAll = useCallback(async () => {
    const fresh = rows?.filter((n) => !n.read) ?? [];
    void navigator.serviceWorker?.getRegistration().then((r) => r?.getNotifications()).then((all) => all?.forEach((n) => n.close()), () => undefined);
    if (fresh.length === 0) return;
    await setDoc(doc(db, BELL, uid), { moneyNews: Object.fromEntries(fresh.map((n) => [n.id, { read: true }])) }, { merge: true });
  }, [rows, uid]);

  return { rows, unread, banner, closeBanner: useCallback(() => setBanner(null), []), readAll };
}
