import type { MoneyAccount } from "@/utils/moneyAccounts";

/** "XX1234" in a bank's message is which account of the book: said once, by saving, and kept on this phone alone (2026-12-25). */
const KEY = "dts.money.tails";
const all = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; } };

export const accountOfTail = (tail: string, accounts: MoneyAccount[]): string => {
  const id = tail ? all()[tail] : "";
  return id && accounts.some((a) => a.id === id) ? id : "";
};
export function keepTail(tail: string, accountId: string): void {
  if (!tail || !accountId) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...all(), [tail]: accountId })); } catch { /* private mode: asked again the next time */ }
}
