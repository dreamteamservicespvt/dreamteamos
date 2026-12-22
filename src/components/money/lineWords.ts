import { format } from "date-fns";
import { shortCategory } from "@/components/money/categoryStyle";
import type { LedgerLine } from "@/utils/moneyAccounts";

/** The words of one movement: the same in the list, in its details and in the question before it is deleted. */

export type NameOf = (id: string | null | undefined) => string;

const routeOf = (l: LedgerLine, nameOfAccount: NameOf) => `${nameOfAccount(l.accountId)} → ${nameOfAccount(l.toAccountId)}`;

/** "2026-11" → "Nov 2026"; "2026-10 to 2026-11" → "Oct – Nov 2026". Anything else comes back as it is. */
function monthsText(text: string): string {
  const [from, to] = text.split(" to ").map((m) => new Date(`${m}-01T00:00:00`));
  if (Number.isNaN(from.getTime()) || (to && Number.isNaN(to.getTime()))) return text;
  if (!to) return format(from, "MMM yyyy");
  return `${format(from, from.getFullYear() === to.getFullYear() ? "MMM" : "MMM yyyy")} – ${format(to, "MMM yyyy")}`;
}

/** An automatic line's description holds two things ("Client · Poster Development", "Asha · 2026-11"): who, and what for. */
function autoParts(l: LedgerLine): { who: string; what: string } | null {
  const cut = l.auto ? l.description.lastIndexOf(" · ") : -1;
  if (cut < 0) return null;
  const who = l.description.slice(0, cut), what = l.description.slice(cut + 3);
  if (l.source === "sale") return { who, what };
  // An old settlement names no months.
  return { who, what: [l.source === "salary" ? "Salary" : "Incentive", monthsText(what)].filter(Boolean).join(", ") };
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
