import { create } from "zustand";
import type { Order } from "@/types";

/**
 * The signed-in sales member's own sold orders ("orders" where soldBy == their uid), held ONCE
 * for the whole session — same idea as store/salesLeadsStore.ts, for the same reason: My Leads,
 * My Clients and Client Chats each used to open their own identical listener on this query, so
 * clicking between those pages re-read the member's whole order history every time.
 */
interface SalesOrdersState {
  uid: string | null;
  orders: Order[];
  /** True until the listener's first answer — also while the listener is still WAITING to start. */
  loading: boolean;
  /**
   * How many mounted screens read these orders right now (`useMyOrders`). While the session
   * listener is still waiting for the leads (hooks/useMyOrders.ts, 2027-01-02), a screen that needs
   * orders makes it start at once. Not cleared by `reset`: a screen that stays mounted across a
   * re-subscription still counts.
   */
  demand: number;
  /** Counts one reader in; the function it returns counts it out (once). */
  want: () => () => void;
  setOrders: (uid: string, orders: Order[]) => void;
  reset: () => void;
}

export const useSalesOrdersStore = create<SalesOrdersState>((set) => ({
  uid: null,
  orders: [],
  loading: true,
  demand: 0,
  want: () => {
    set((s) => ({ demand: s.demand + 1 }));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      set((s) => ({ demand: Math.max(0, s.demand - 1) }));
    };
  },
  setOrders: (uid, orders) => set({ uid, orders, loading: false }),
  reset: () => set({ uid: null, orders: [], loading: true }),
}));
