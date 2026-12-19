import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import {
  MONEY_COLLECTION, moneyEntryFields, toMoneyEntry, validateMoneyEntry,
  type MoneyEntry, type MoneyEntryInput, type MoneyKind,
} from "@/utils/moneyBook";

/**
 * Firestore side of the money book (`utils/moneyBook`): an expense is a doc in `expenses`, an income a doc in
 * `other_income` — the two collections Profit & Loss already reads, so every entry here is in P&L at once.
 * Every write is validated by the same rule the form shows, so a page that skipped the check still cannot
 * store a future date, a ₹0 entry or a "Salary" expense (Payroll's).
 */

/** Listen to both collections; `onChange` gets the whole book each time either changes. */
export function listenMoneyBook(onChange: (entries: MoneyEntry[], loaded: boolean) => void, onError?: (e: Error) => void): () => void {
  const parts: Record<MoneyKind, MoneyEntry[] | null> = { expense: null, income: null };
  const emit = () => onChange([...(parts.expense ?? []), ...(parts.income ?? [])], parts.expense !== null && parts.income !== null);
  const unsubs = (Object.keys(MONEY_COLLECTION) as MoneyKind[]).map((kind) =>
    onSnapshot(
      collection(db, MONEY_COLLECTION[kind]),
      (snap) => {
        parts[kind] = snap.docs.map((d) => toMoneyEntry(kind, d.id, d.data()));
        emit();
      },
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

export async function addMoneyEntry(input: MoneyEntryInput, uid: string, today: string): Promise<string> {
  const problem = validateMoneyEntry(input, today);
  if (problem) throw new Error(problem);
  const ref = await addDoc(collection(db, MONEY_COLLECTION[input.kind]), {
    ...moneyEntryFields(input),
    addedBy: uid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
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
    ...moneyEntryFields(input),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteMoneyEntry(entry: MoneyEntry): Promise<void> {
  await deleteDoc(doc(db, MONEY_COLLECTION[entry.kind], entry.id));
}
