import { arrayRemove, arrayUnion, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, writeBatch, type WriteBatch } from "firebase/firestore";
import { db } from "@/services/firebase";
import { keepListening, listenWithWord, type OnWord } from "@/services/moneyListen";
import {
  accountFields, accountsChange, linesToKeep, toMoneyAccount, toTransfer, transferFields, validateAccount, validateTransfer,
  type AccountEdit, type AccountInput, type BalanceCheck, type LedgerLine, type MoneyAccount, type MoneyRecords, type Transfer, type TransferInput,
} from "@/utils/moneyAccounts";

/**
 * Firestore side of the money accounts (`utils/moneyAccounts`): `money_accounts` (where the money is) and
 * `money_transfers` (money moved between two accounts). An account is never deleted — only archived — because its
 * name sits on every entry that went through it.
 */

/**
 * The accounts, or nothing until it is known which there are. "No accounts" makes the page ask for the balances, so it must be the server's
 * word: on a phone that never had the book, a slow line makes Firestore answer "none" out of its own empty store after ten seconds, and a
 * second set of accounts would be typed (2026-12-23). For the same reason a refused read is not an empty list.
 */
export function listenMoneyAccounts(onChange: (accounts: MoneyAccount[]) => void, onRefused: (e: Error) => void, onWord?: OnWord): () => void {
  return keepListening((onEnd, alive) => onSnapshot(
    collection(db, "money_accounts"),
    { includeMetadataChanges: true }, // or the server's own "none" would not be told: it changes nothing but who says it
    (snap) => {
      if (!snap.metadata.fromCache) alive();
      if (!snap.empty || !snap.metadata.fromCache) onChange(snap.docs.map((d) => toMoneyAccount(d.id, d.data())));
      onWord?.("accounts", !snap.metadata.fromCache);
    },
    onEnd,
  ), (sure) => onWord?.("accounts", sure), onRefused);
}

export function listenTransfers(onChange: (transfers: Transfer[], loaded: boolean) => void, onError?: (e: Error) => void, onWord?: OnWord): () => void {
  return listenWithWord(
    query(collection(db, "money_transfers")),
    (snap) => onChange(snap.docs.map((d) => toTransfer(d.id, d.data())), true),
    (sure) => onWord?.("transfers", sure),
    (err) => { onChange([], true); onError?.(err); },
  );
}

/** The lines each account keeps, and one account only taking the sales: written with the change itself, or not at all. */
function settleOthers(batch: WriteBatch, accounts: MoneyAccount[], keep: Map<string, string[]>, salesGoTo?: string): void {
  for (const a of accounts) {
    const keys = keep.get(a.id);
    const unmark = salesGoTo !== undefined && a.id !== salesGoTo && a.salesLand;
    if (keys || unmark) batch.update(doc(db, "money_accounts", a.id), { ...(keys ? { holds: arrayUnion(...keys) } : {}), ...(unmark ? { salesLand: false } : {}) });
  }
}

/** A new account's id, before it is saved (see `newMoneyId`). */
export const newAccountId = (): string => doc(collection(db, "money_accounts")).id;

/**
 * Add or change accounts, all of them at once or none. `records`: everything the balances are counted from, for `accountsChange`: no change
 * here moves money that is already in the books.
 */
export async function saveAccounts(edits: AccountEdit[], uid: string, today: string, existing: MoneyAccount[], records: MoneyRecords): Promise<void> {
  const names = [...existing.filter((a) => !edits.some((e) => e.id === a.id)), ...edits.map((e) => ({ id: e.id, name: e.input.name }))];
  for (const e of edits) {
    const problem = validateAccount(e.input, today, names, e.id);
    if (problem) throw new Error(problem);
  }
  const change = accountsChange(records, existing, edits);
  const batch = writeBatch(db);
  let order = existing.reduce((m, a) => Math.max(m, a.order), 0);
  edits.forEach((e, i) => {
    const ref = doc(db, "money_accounts", e.id), fields = accountFields(change.inputs[i]);
    if (e.existing) batch.update(ref, { ...fields, updatedBy: uid, updatedAt: serverTimestamp() });
    else batch.set(ref, { ...fields, archived: false, order: ++order, createdBy: uid, createdAt: serverTimestamp() });
  });
  settleOthers(batch, existing, change.keep, edits.filter((e) => e.input.salesLand).pop()?.id);
  await batch.commit();
}

export async function addAccount(input: AccountInput, uid: string, today: string, existing: MoneyAccount[], records: MoneyRecords, id = newAccountId()): Promise<string> {
  await saveAccounts([{ id, input }], uid, today, existing, records);
  return id;
}

export const updateAccount = (account: MoneyAccount, input: AccountInput, uid: string, today: string, existing: MoneyAccount[], records: MoneyRecords): Promise<void> =>
  saveAccounts([{ id: account.id, existing: account, input }], uid, today, existing, records);

/**
 * The mark for the sales stays on an archived account: it takes none (`salesAccountOf`), and restored it is what it was. Before, archiving and
 * restoring it left the books without any sale or salary, and nothing said so (2026-12-26). Another account that gets the mark takes it off.
 */
export async function setAccountArchived(account: MoneyAccount, archived: boolean, existing: MoneyAccount[], records: MoneyRecords): Promise<void> {
  const change = { archived };
  const batch = writeBatch(db);
  batch.update(doc(db, "money_accounts", account.id), change);
  settleOthers(batch, existing, linesToKeep(records, existing, existing.map((a) => (a.id === account.id ? { ...a, ...change } : a))));
  await batch.commit();
}

/** Two years of monthly checks, or a month of daily ones. */
const CHECKS_KEPT = 30;

/** What the bank (or the cash box) really held on a day. A day checked again keeps the later answer. */
export async function saveCheck(account: MoneyAccount, check: BalanceCheck): Promise<void> {
  const had = account.checks ?? [], ref = doc(db, "money_accounts", account.id);
  // Added, not the whole list written: two people who check in the same minute must not wipe each other's (2026-12-24). The reader sorts them
  // and takes the latest of a day. Only a long list is written anew, cut to what is kept.
  if (had.length < CHECKS_KEPT * 2) return updateDoc(ref, { checks: arrayUnion(check) });
  await updateDoc(ref, { checks: [check, ...had.filter((c) => c.date !== check.date)].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, CHECKS_KEPT) });
}

/**
 * Put one automatic line (a sale, a salary, an incentive) into the account its money really went through: a salary handed over in
 * cash, a sale the client paid into the owner's own account. Only the line's key is kept, on the account that takes it; the
 * line itself is still worked out from its sale or payment. Going back to its own account takes the key away again.
 */
export async function moveAutoLine(line: LedgerLine, toId: string, accounts: MoneyAccount[], uid: string): Promise<void> {
  if (!line.auto) return;
  const home = line.homeAccountId ?? line.accountId;
  const stamp = { updatedBy: uid, updatedAt: serverTimestamp() };
  const batch = writeBatch(db);
  for (const a of accounts) {
    const ref = doc(db, "money_accounts", a.id);
    if (a.id === toId && toId !== home) batch.update(ref, { holds: arrayUnion(line.key), ...stamp });
    // Also from the account it is in now: moved and taken back within a second, that account's list has not come back yet.
    else if (a.holds?.includes(line.key) || (line.homeAccountId && a.id === line.accountId)) batch.update(ref, { holds: arrayRemove(line.key), ...stamp });
  }
  await batch.commit();
}

/**
 * Was the line in the balance that was typed that day, or did it move it? The app takes what it knew of the day as `inside`; what was paid in
 * the morning and entered at noon only somebody who was there can tell (2026-12-23). `accounts`: those whose balance was typed for that day.
 */
export async function setInside(key: string, inside: boolean, accounts: MoneyAccount[], uid: string): Promise<void> {
  const batch = writeBatch(db);
  for (const a of accounts) batch.update(doc(db, "money_accounts", a.id), { inside: inside ? arrayUnion(key) : arrayRemove(key), updatedBy: uid, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** "Not this month" for a usual bill, or taken back. On one account (the first of the book), and taken off whichever has it. */
export async function setBillAside(key: string, aside: boolean, accounts: MoneyAccount[]): Promise<void> {
  const home = [...accounts].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))[0], batch = writeBatch(db);
  for (const a of accounts) {
    if (a !== home && (aside || !a.billsAside?.includes(key))) continue;
    batch.update(doc(db, "money_accounts", a.id), { billsAside: aside ? arrayUnion(key) : arrayRemove(key) });
  }
  await batch.commit();
}

/** A new transfer's id, before it is saved (see `newMoneyId`). */
export const newTransferId = (): string => doc(collection(db, "money_transfers")).id;

export async function addTransfer(input: TransferInput, uid: string, today: string, id = newTransferId()): Promise<string> {
  const problem = validateTransfer(input, today);
  if (problem) throw new Error(problem);
  await setDoc(doc(db, "money_transfers", id), { ...transferFields(input), addedBy: uid, createdAt: serverTimestamp() });
  return id;
}

/** Only what this person changed is written, as with an entry (`moneyBook.updateMoneyEntry`): two who correct the same one both keep theirs. */
export async function updateTransfer(existing: Transfer, input: TransferInput, uid: string, today: string): Promise<void> {
  const problem = validateTransfer(input, today);
  if (problem) throw new Error(problem);
  const was = transferFields(existing), changed = Object.fromEntries(Object.entries(transferFields(input)).filter(([k, v]) => v !== was[k]));
  await updateDoc(doc(db, "money_transfers", existing.id), { ...changed, updatedBy: uid, updatedAt: serverTimestamp() });
}

export async function deleteTransfer(transfer: Transfer): Promise<void> {
  await deleteDoc(doc(db, "money_transfers", transfer.id));
}
