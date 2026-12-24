import { Banknote, Landmark, UserRound, type LucideIcon } from "lucide-react";
import { sortAccounts, type AccountKind, type MoneyAccount } from "@/utils/moneyAccounts";

export const accountIcon = (kind: AccountKind): LucideIcon => (kind === "cash" ? Banknote : kind === "personal" ? UserRound : Landmark);

/** An account card's two colours, top left to bottom right. White text is at least 4.5:1 all over the card, also where the light falls on it. */
export type AccountSkin = readonly [string, string];

/** The first bank is the company's own, so it wears the DTS orange; cash is always green. */
export const SKINS: Record<AccountKind, AccountSkin[]> = {
  bank: [["#BA440A", "#8A2F06"], ["#2A55C0", "#1B3A8F"], ["#0F746C", "#0A514B"], ["#4C5B70", "#323E4F"]],
  personal: [["#7A4096", "#552A6B"], ["#98493A", "#6C3226"]],
  cash: [["#1C763B", "#125027"], ["#616B1E", "#444C13"]],
};

/** "All accounts" is not an account: graphite, so it never reads as one of them. */
export const ALL_SKIN: AccountSkin = ["#4B4B50", "#2A2A2D"];

/**
 * Each account's colours. They follow the account, not its place on the screen: pass EVERY account (archived ones too), so
 * archiving one does not repaint the others.
 */
export function accountSkins(accounts: MoneyAccount[]): Map<string, AccountSkin> {
  const seen: Record<AccountKind, number> = { bank: 0, personal: 0, cash: 0 };
  return new Map(sortAccounts(accounts).map((a): [string, AccountSkin] => {
    const set = SKINS[a.kind];
    return [a.id, set[seen[a.kind]++ % set.length]];
  }));
}

export const skinVars = (skin: AccountSkin | undefined): React.CSSProperties =>
  ({ "--c1": (skin ?? ALL_SKIN)[0], "--c2": (skin ?? ALL_SKIN)[1] }) as React.CSSProperties;
