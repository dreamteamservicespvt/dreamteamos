import { useEffect } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/services/firebase";
import { useAuthStore } from "@/store/authStore";
import { useSalesLeadsStore } from "@/store/salesLeadsStore";
import { useSalesOrdersStore } from "@/store/salesOrdersStore";
import type { Order } from "@/types";
import { listFromSnapshot } from "@/utils/snapshotList";

/**
 * How long the orders listener waits for the leads' first answer before it starts anyway
 * (see `useMyOrdersSync`). Long enough for a cold download of a member's leads to get the
 * connection to itself, short enough that a page opened a moment later finds its orders there.
 */
export const ORDERS_START_FALLBACK_MS = 4000;

/**
 * Owns the ONE live "my sold orders" listener for a signed-in sales member. Mount exactly once —
 * in AppLayout, next to `useMyLeadsSync` — never inside an individual page. See
 * store/salesOrdersStore.ts for why this exists.
 *
 * Like `useMyLeadsSync`, a snapshot after the first only rebuilds the orders Firestore says changed
 * (utils/snapshotList, 2027-01-02); the rest keep their object, in the same order as before.
 *
 * ── Why the orders start AFTER the leads (2027-01-02, owner: "sales login must be very fast") ──
 * Both listeners used to open in the same instant at login, and on a cold device (a new phone, a
 * cleared cache) each downloads the member's whole history — ~3,000 leads AND ~3,000 orders for a
 * long-serving member. The Dashboard a salesperson lands on needs only the leads, yet it waited
 * while the two downloads shared one phone connection. Now the orders listener starts at the first
 * of: (1) the leads store has its first answer (loaded or failed), (2) `ORDERS_START_FALLBACK_MS`
 * after login, (3) a screen that reads orders is mounted (`useMyOrders` counts itself in the store's
 * `demand`) — so a member who opens My Clients, My Leads, Client Chats, WhatsApp offers or the invoice
 * "Fill from sale" first gets them as fast as before. Until the first answer the store's `loading`
 * stays true, so no screen mistakes "not started yet" for "no orders". Once started it runs for the
 * whole session exactly as before. Only sales members have this listener at all; other roles are
 * untouched.
 *
 * The waiting is done with store subscriptions inside the effect, not selectors, so AppLayout (and
 * every page under it) does not re-render when the leads arrive.
 */
export function useMyOrdersSync() {
  const uid = useAuthStore((s) => s.user?.uid);
  const role = useAuthStore((s) => s.user?.role);
  const setOrders = useSalesOrdersStore((s) => s.setOrders);
  const reset = useSalesOrdersStore((s) => s.reset);

  useEffect(() => {
    if (!uid || role !== "sales_member") {
      reset();
      return;
    }
    let unsub: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unwatch: Array<() => void> = [];
    const stopWaiting = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const fns = unwatch;
      unwatch = [];
      fns.forEach((f) => f());
    };
    const open = () => {
      if (unsub) return;
      stopWaiting();
      const q = query(collection(db, "orders"), where("soldBy", "==", uid));
      let last: Order[] | null = null;
      unsub = onSnapshot(
        q,
        (snap) => {
          last = listFromSnapshot(last, snap, (d) => ({ id: d.id, ...d.data() } as Order));
          setOrders(uid, last);
        },
        () => setOrders(uid, []),
      );
    };
    // The leads must be THIS member's (the store keeps the uid), not a previous login's.
    const mayStart = () => {
      const leads = useSalesLeadsStore.getState();
      return (leads.uid === uid && !leads.loading) || useSalesOrdersStore.getState().demand > 0;
    };

    if (mayStart()) {
      open();
    } else {
      const check = () => { if (mayStart()) open(); };
      unwatch = [useSalesLeadsStore.subscribe(check), useSalesOrdersStore.subscribe(check)];
      timer = setTimeout(open, ORDERS_START_FALLBACK_MS);
    }
    return () => {
      stopWaiting();
      unsub?.();
      unsub = null;
      reset();
    };
  }, [uid, role, setOrders, reset]);
}

/**
 * Read-only access to the shared "my sold orders" data synced by `useMyOrdersSync`. Safe to call
 * from any number of components/pages — it never opens its own Firestore listener. While it is
 * mounted it counts as a reader, so a listener still waiting for the leads starts at once
 * (2027-01-02); `loading` stays true until the orders' first answer.
 */
export function useMyOrders(): { orders: Order[]; loading: boolean } {
  const orders = useSalesOrdersStore((s) => s.orders);
  const loading = useSalesOrdersStore((s) => s.loading);
  const want = useSalesOrdersStore((s) => s.want);
  useEffect(() => want(), [want]);
  return { orders, loading };
}
