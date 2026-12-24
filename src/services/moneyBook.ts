import { collection, deleteDoc, deleteField, doc, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "@/services/firebase";
import { listenWithWord, type OnWord } from "@/services/moneyListen";
import {
  MONEY_COLLECTION, moneyEntryFields, toMoneyEntry, validateMoneyEntry,
  type MoneyEntry, type MoneyEntryInput, type MoneyKind, type VoiceNote,
} from "@/utils/moneyBook";
import { transferFields, validateTransfer, type TransferInput } from "@/utils/moneyAccounts";

/**
 * Firestore side of the money book (`utils/moneyBook`): an expense is a doc in `expenses`, an income a doc in
 * `other_income` — the two collections Profit & Loss already reads, so every entry here is in P&L at once.
 * Every write is validated by the same rule the form shows, so a page that skipped the check still cannot
 * store a future date, a ₹0 entry or a "Salary" expense (Payroll's).
 */

/** Listen to both collections; `onChange` gets all of it each time either changes. `since`: only entries dated from that day on ("" = everything). */
export function listenMoneyBook(onChange: (entries: MoneyEntry[], loaded: boolean) => void, onError?: (e: Error) => void, since = "", onWord?: OnWord): () => void {
  const parts: Record<MoneyKind, MoneyEntry[] | null> = { expense: null, income: null };
  const emit = () => onChange([...(parts.expense ?? []), ...(parts.income ?? [])], parts.expense !== null && parts.income !== null);
  const unsubs = (Object.keys(MONEY_COLLECTION) as MoneyKind[]).map((kind) =>
    listenWithWord(
      since ? query(collection(db, MONEY_COLLECTION[kind]), where("date", ">=", since)) : collection(db, MONEY_COLLECTION[kind]),
      (snap) => {
        parts[kind] = snap.docs.map((d) => toMoneyEntry(kind, d.id, d.data()));
        emit();
      },
      (sure) => onWord?.(kind, sure),
      (err) => {
        // A refused read (rules) leaves that half empty rather than the page loading for ever.
        parts[kind] = [];
        emit();
        onError?.(err);
      },
    ),
  );
  return () => unsubs.forEach((u) => u());
}

/** A new entry's id, known before it is saved: without internet the saving is answered much later (`sendOrKeep`). */
export const newMoneyId = (kind: MoneyKind): string => doc(collection(db, MONEY_COLLECTION[kind])).id;

export async function addMoneyEntry(input: MoneyEntryInput, uid: string, today: string, id = newMoneyId(input.kind)): Promise<string> {
  const problem = validateMoneyEntry(input, today);
  if (problem) throw new Error(problem);
  await setDoc(doc(db, MONEY_COLLECTION[input.kind], id), {
    ...moneyEntryFields(input),
    addedBy: uid,
    createdAt: serverTimestamp(),
  });
  return id;
}

/**
 * Only what this person changed is written (2026-12-24): two people who correct the same entry, one its amount and the other its words, both keep theirs.
 * Another account means another way of paying, so a mode kept from the old one goes.
 */
function changedFields(was: MoneyEntry, input: MoneyEntryInput): Record<string, unknown> {
  const before = moneyEntryFields({ ...was, receiptUrl: was.receiptUrl ?? undefined }), now = moneyEntryFields(input);
  const changed: Record<string, unknown> = Object.fromEntries(Object.entries(now).filter(([k, v]) => (before[k] ?? null) !== (v ?? null)));
  if (changed.accountId && was.accountId && was.paymentMode && (!input.paymentMode || input.paymentMode === was.paymentMode)) changed.paymentMode = deleteField();
  return changed;
}

/**
 * Change an entry. Its kind cannot change (it would move between collections); to turn an expense into an
 * income, delete it and add it again.
 */
export async function updateMoneyEntry(existing: MoneyEntry, input: MoneyEntryInput, uid: string, today: string): Promise<void> {
  if (input.kind !== existing.kind) throw new Error("An entry cannot change between income and expense. Delete it and add it again.");
  const problem = validateMoneyEntry(input, today, existing.category);
  if (problem) throw new Error(problem);
  await updateDoc(doc(db, MONEY_COLLECTION[existing.kind], existing.id), {
    ...changedFields(existing, input),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteMoneyEntry(entry: MoneyEntry): Promise<void> {
  await deleteDoc(doc(db, MONEY_COLLECTION[entry.kind], entry.id));
}

/** What an entry is, whichever of the three collections it is in. */
export interface EntryRef { kind: MoneyKind | "transfer"; id: string }
/** The line of the ledger it becomes (`utils/moneyAccounts.LedgerLine.key`). */
export const keyOf = (r: EntryRef): string => `${r.kind}#${r.id}`;

export type NewLine = { id: string } & ({ type: "entry"; input: MoneyEntryInput } | { type: "transfer"; input: TransferInput });
export const refOf = (l: NewLine): EntryRef => ({ kind: l.type === "transfer" ? "transfer" : l.input.kind, id: l.id });
const placeOf = (r: EntryRef) => doc(db, r.kind === "transfer" ? "money_transfers" : MONEY_COLLECTION[r.kind], r.id);

/** Several new lines in one go, all of them or none: "tea 40, petrol 500, auto 120". */
export async function addTogether(lines: NewLine[], uid: string, today: string): Promise<void> {
  const batch = writeBatch(db);
  for (const l of lines) {
    const problem = l.type === "transfer" ? validateTransfer(l.input, today) : validateMoneyEntry(l.input, today);
    if (problem) throw new Error(problem);
    batch.set(placeOf(refOf(l)), { ...(l.type === "transfer" ? transferFields(l.input) : moneyEntryFields(l.input)), addedBy: uid, createdAt: serverTimestamp() });
  }
  await batch.commit();
}
/** And out again. */
export async function deleteTogether(refs: EntryRef[]): Promise<void> {
  const batch = writeBatch(db);
  for (const r of refs) batch.delete(placeOf(r));
  await batch.commit();
}

/** The recording or the picture of an entry, when it is uploaded: that takes longer than the saving (`services/nidhi/kept`). */
export async function attachToEntry(ref: EntryRef, file: { voice: VoiceNote } | { receiptUrl: string }): Promise<void> {
  await updateDoc(placeOf(ref), file);
}

/** A server that has not answered by then is out of reach. */
const PATIENCE = 4000;

/**
 * Wait for a write as long as it makes sense to. Firestore puts it in the book on this device at once and sends it up by itself when there is
 * internet, but its promise answers only then: in a lift the form would say "Saving…" for ever. So after a while it counts as kept. A
 * refusal that comes later still has to be said (`onRefused`); one that comes in time is thrown, as from any write.
 */
export async function sendOrKeep(write: Promise<unknown>, onRefused: () => void): Promise<"sent" | "kept"> {
  let kept = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sent = write.then(() => "sent" as const, (e) => {
    if (!kept) throw e;
    onRefused();
    return "sent" as const;
  });
  const enough = new Promise<"kept">((done) => {
    timer = setTimeout(() => { kept = true; done("kept"); }, typeof navigator !== "undefined" && navigator.onLine === false ? 0 : PATIENCE);
  });
  try { return await Promise.race([sent, enough]); }
  finally { clearTimeout(timer); }
}
