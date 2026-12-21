import { Banknote, Landmark, UserRound, type LucideIcon } from "lucide-react";
import type { AccountKind } from "@/utils/moneyAccounts";

export const accountIcon = (kind: AccountKind): LucideIcon => (kind === "cash" ? Banknote : kind === "personal" ? UserRound : Landmark);

/** The tint behind an account's icon: Bank / Personal / Cash read differently at a glance. */
export const accountTint = (kind: AccountKind): string =>
  kind === "cash" ? "bg-warning/15 text-warning" : kind === "personal" ? "bg-info/15 text-info" : "bg-primary/15 text-primary";
