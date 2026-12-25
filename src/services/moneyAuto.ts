import { collection, getDocsFromServer, query, Timestamp, where, type Query, type QuerySnapshot } from "firebase/firestore";
import { db } from "@/services/firebase";
import { listenWithWord, type OnWord } from "@/services/moneyListen";
import type { CommissionSettlement, Lead } from "@/types";
import type { PayrollLine } from "@/types/payroll";

/**
 * What the automatic lines of Income & Expenses are worked out from: the sales, the salaries Payroll paid, the incentives Settlements paid.
 *
 * ── Why only since the books opened (2026-12-22) ──
 * The page used to listen to the whole `leads` collection: every number anybody ever called, all of it read again at each opening (one
 * salesperson alone has two thousand). As an app on a phone it is opened many times a day, and the free plan's 50,000 reads a day are for the
 * whole of DTS-OS. The books need only what moved since they were opened: every write of a sale, its approval and a later payment stamp the lead
 * (`services/sales.leadSalesPatch`), so a lead not written since then holds nothing they count.
 */
export interface AutoRecords { leads: Lead[]; payroll: PayrollLine[]; settlements: CommissionSettlement[] }

const startOf = (day: string) => Timestamp.fromDate(new Date(`${day}T00:00:00`));
const rows = <T>(snap: QuerySnapshot): T[] => snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
const paidSince = (name: "payroll_lines" | "commission_settlements", since: string): Query => query(collection(db, name), where("paidAt", ">=", startOf(since)));

/** Leads with a sale written since that day. It needs the index `leads (saleDone, lastUpdated)` of `firestore.indexes.json`. */
const soldSince = (since: string): Query => query(collection(db, "leads"), where("saleDone", "==", true), where("lastUpdated", ">=", startOf(since)));
/** Until that index exists Firestore refuses the query above: then every lead with a sale. Dearer, never wrong. */
const everySold = (): Query => query(collection(db, "leads"), where("saleDone", "==", true));
/** Every lead with a sale, once, for what is still to be collected (an old balance is older than what the book listens to). Kept some minutes: the sheet is opened again and again.
 *  From the server or not at all: without internet the phone's own copy is a part of them, and "Everybody has paid" would be wrong (2026-12-26). */
let sold: { at: number; leads: Promise<Lead[]> } | null = null;
const SOLD_STAYS_MS = 5 * 60_000;
export function fetchSoldLeads(): Promise<Lead[]> {
  if (!sold || Date.now() - sold.at > SOLD_STAYS_MS) {
    const now = { at: Date.now(), leads: getDocsFromServer(everySold()).then((snap) => rows<Lead>(snap)) };
    sold = now;
    now.leads.catch(() => { if (sold === now) sold = null; });
  }
  return sold.leads;
}
const noIndex = (e: unknown): boolean => (e as { code?: string } | null)?.code === "failed-precondition";

/** `onRecords` gets one part at a time, as each of them answers. A refused read is an empty part, so that the page never waits for ever. */
export function listenAutoRecords(since: string, onRecords: (part: Partial<AutoRecords>) => void, onError?: (e: Error) => void, onWord?: OnWord): () => void {
  let stopped = false;
  const stops: (() => void)[] = [];
  const listen = (part: string, q: Query, take: (snap: QuerySnapshot) => void, refused: (e: Error) => void) => { stops.push(listenWithWord(q, take, (sure) => onWord?.(part, sure), refused)); };
  const takeLeads = (snap: QuerySnapshot) => onRecords({ leads: rows<Lead>(snap) });
  const noLeads = (e: Error) => { onRecords({ leads: [] }); onError?.(e); };

  listen("leads", soldSince(since), takeLeads, (e) => { if (stopped) return; if (noIndex(e)) listen("every lead", everySold(), takeLeads, noLeads); else noLeads(e); });
  listen("payroll", paidSince("payroll_lines", since), (snap) => onRecords({ payroll: rows<PayrollLine>(snap) }), () => onRecords({ payroll: [] }));
  listen("settlements", paidSince("commission_settlements", since), (snap) => onRecords({ settlements: rows<CommissionSettlement>(snap) }), () => onRecords({ settlements: [] }));
  return () => { stopped = true; stops.forEach((stop) => stop()); };
}

/** The same, once: an account typed for an earlier day than the page listens from needs what moved since THAT day before it is saved. */
export async function fetchAutoRecords(since: string): Promise<AutoRecords> {
  const [leads, payroll, settlements] = await Promise.all([
    getDocsFromServer(soldSince(since)).catch((e) => { if (noIndex(e)) return getDocsFromServer(everySold()); throw e; }),
    getDocsFromServer(paidSince("payroll_lines", since)),
    getDocsFromServer(paidSince("commission_settlements", since)),
  ]);
  return { leads: rows<Lead>(leads), payroll: rows<PayrollLine>(payroll), settlements: rows<CommissionSettlement>(settlements) };
}
