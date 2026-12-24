import bankOrange from "@/components/money/objects/bank-orange.webp";
import bankBlue from "@/components/money/objects/bank-blue.webp";
import bankTeal from "@/components/money/objects/bank-teal.webp";
import bankSlate from "@/components/money/objects/bank-slate.webp";
import cashGreen from "@/components/money/objects/cash-green.webp";
import cashOlive from "@/components/money/objects/cash-olive.webp";
import personalViolet from "@/components/money/objects/personal-violet.webp";
import personalClay from "@/components/money/objects/personal-clay.webp";
import { SKINS, type AccountSkin } from "@/components/money/accountStyle";
import type { AccountKind } from "@/utils/moneyAccounts";

/** The 3D object on an account's tile, one for each skin of `accountStyle.SKINS`, in the same order. */
const OBJECTS: Record<AccountKind, string[]> = {
  bank: [bankOrange, bankBlue, bankTeal, bankSlate],
  cash: [cashGreen, cashOlive],
  personal: [personalViolet, personalClay],
};

export const accountObject = (kind: AccountKind, skin: AccountSkin | undefined): string => {
  const at = SKINS[kind].findIndex(([light]) => light === skin?.[0]);
  return OBJECTS[kind][Math.max(0, at)];
};
