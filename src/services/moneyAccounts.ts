import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import {
  accountFields, toMoneyAccount, toTransfer, transferFields, validateAccount, validateTransfer,
  type AccountInput, type MoneyAccount, type Transfer, type TransferInput,
} from "@/utils/moneyAccounts";

/**
 * Firestore side of the money accounts (`utils/moneyAccounts`): `money_accounts` (where the money is) and
 * `money_transfers` (money moved between two accounts). An account is never deleted — only archived — because its
 * name sits on every entry that went through it.
 */

export function listenMoneyAccounts(onChange: (accounts: MoneyAccount[], loaded: boolean) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(
    collection(db, "money_accounts"),
    (snap) => onChange(snap.docs.map((d) => toMoneyAccount(d.id, d.data())), true),
    (err) => { onChange([], true); onError?.(err); },
  );
}

export function listenTransfers(onChange: (transfers: Transfer[], loaded: boolean) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(
    collection(db, "money_transfers"),
    (snap) => onChange(snap.docs.map((d) => toTransfer(d.id, d.data())), true),
    (err) => { onChange([], true); onError?.(err); },
  );
}

/** One account holds the sales: marking a new one clears the mark on the others, in the same pass. */
async function clearOtherSalesMarks(keepId: string, accounts: MoneyAccount[]): Promise<void> {
  await Promise.all(accounts.filter((a) => a.id !== keepId && a.salesLand).map((a) => updateDoc(doc(db, "money_accounts", a.id), { salesLand: false })));
}

export async function addAccount(input: AccountInput, uid: string, today: string, existing: MoneyAccount[]): Promise<string> {
  const problem = validateAccount(input, today, existing);
  if (problem) throw new Error(problem);
  const ref = await addDoc(collection(db, "money_accounts"), {
    ...accountFields(input),
    archived: false,
    order: existing.reduce((m, a) => Math.max(m, a.order), 0) + 1,
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
  if (input.salesLand) await clearOtherSalesMarks(ref.id, existing);
  return ref.id;
}

export async function updateAccount(account: MoneyAccount, input: AccountInput, uid: string, today: string, existing: MoneyAccount[]): Promise<void> {
  const problem = validateAccount(input, today, existing, account.id);
  if (problem) throw new Error(problem);
  await updateDoc(doc(db, "money_accounts", account.id), { ...accountFields(input), updatedBy: uid, updatedAt: serverTimestamp() });
  if (input.salesLand) await clearOtherSalesMarks(account.id, existing);
}

export async function setAccountArchived(account: MoneyAccount, archived: boolean): Promise<void> {
  await updateDoc(doc(db, "money_accounts", account.id), { archived, ...(archived ? { salesLand: false } : {}) });
}

export async function addTransfer(input: TransferInput, uid: string, today: string): Promise<string> {
  const problem = validateTransfer(input, today);
  if (problem) throw new Error(problem);
  const ref = await addDoc(collection(db, "money_transfers"), { ...transferFields(input), addedBy: uid, createdAt: serverTimestamp() });
  return ref.id;
}

export async function updateTransfer(existing: Transfer, input: TransferInput, uid: string, today: string): Promise<void> {
  const problem = validateTransfer(input, today);
  if (problem) throw new Error(problem);
  await updateDoc(doc(db, "money_transfers", existing.id), { ...transferFields(input), updatedBy: uid, updatedAt: serverTimestamp() });
}

export async function deleteTransfer(transfer: Transfer): Promise<void> {
  await deleteDoc(doc(db, "money_transfers", transfer.id));
}
