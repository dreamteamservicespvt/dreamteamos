import { format } from "date-fns";
import { shortCategory } from "@/components/money/categoryStyle";
import type { LedgerLine } from "@/utils/moneyAccounts";

/** The words of one movement: the same in the list, in its details and in the question before it is deleted. */

export type NameOf = (id: string | null | undefined) => string;

const routeOf = (l: LedgerLine, nameOfAccount: NameOf) => `${nameOfAccount(l.accountId)} → ${nameOfAccount(l.toAccountId)}`;

/** An automatic line's description holds two things ("Client · Poster Development", "Asha · 2026-11"): who, and what for. */
function autoParts(l: LedgerLine): { who: string; what: string } | null {
  const cut = l.auto ? l.description.lastIndexOf(" · ") : -1;
  if (cut < 0) return null;
  const what = l.description.slice(cut + 3);
  const month = l.source === "salary" ? new Date(`${what}-01T00:00:00`) : null;
  return { who: l.description.slice(0, cut), what: month && !Number.isNaN(month.getTime()) ? `Salary, ${format(month, "MMM yyyy")}` : what };
}

/** What a line is called: who paid or was paid on an automatic one, else its description, else where a transfer went. */
export function lineTitle(l: LedgerLine, nameOfAccount: NameOf): string {
  const auto = autoParts(l);
  if (auto) return auto.who;
  if (l.description) return l.description === l.category ? shortCategory(l.category) : l.description;
  return l.kind === "transfer" ? routeOf(l, nameOfAccount) : shortCategory(l.category);
}

/** What it was for, when the title has not said it already. */
export function lineWhat(l: LedgerLine, nameOfAccount: NameOf): string {
  const title = lineTitle(l, nameOfAccount);
  const what = l.kind === "transfer" ? routeOf(l, nameOfAccount) : autoParts(l)?.what ?? shortCategory(l.category);
  return what !== title ? what : l.kind === "transfer" ? "Transfer" : "";
}
