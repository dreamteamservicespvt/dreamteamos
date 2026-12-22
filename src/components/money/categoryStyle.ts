import {
  ArrowLeftRight, BadgeIndianRupee, Briefcase, Camera, Coins, Ellipsis, HandCoins, House, KeyRound, AppWindow, Megaphone, Paperclip, Percent, Plane,
  ReceiptText, RotateCcw, Server, Tag, TrendingUp, Trophy, Users, UtensilsCrossed, Wifi, Wrench, Zap, type LucideIcon,
} from "lucide-react";

/**
 * One glyph and one colour per category, the same in the activity list, the add sheet and the insights, so "Travel" is
 * recognised before it is read. The colour is never the only sign: the name is always beside it. Every colour keeps its
 * white glyph at 3:1 or better.
 */
export interface CategoryLook { icon: LucideIcon; hue: string }

const LOOKS: Record<string, CategoryLook> = {
  // Money out
  "Rent": { icon: House, hue: "#5B59E0" },
  "Electricity": { icon: Zap, hue: "#AF7800" },
  "Internet & phone": { icon: Wifi, hue: "#0A78F5" },
  "Software/Tools": { icon: AppWindow, hue: "#7D5BD0" },
  "Ads spend": { icon: Megaphone, hue: "#DE4178" },
  "Marketing": { icon: TrendingUp, hue: "#BE429B" },
  "Office supplies": { icon: Paperclip, hue: "#957650" },
  "Equipment": { icon: Camera, hue: "#5F6E82" },
  "Travel": { icon: Plane, hue: "#0D8BBE" },
  "Food & refreshments": { icon: UtensilsCrossed, hue: "#E2620A" },
  "Repairs & maintenance": { icon: Wrench, hue: "#6E6E76" },
  "Taxes & fees": { icon: ReceiptText, hue: "#AE462E" },
  "Infrastructure": { icon: Server, hue: "#1E8C80" },
  "Miscellaneous": { icon: Ellipsis, hue: "#85858C" },
  "Salary": { icon: Users, hue: "#3D61D9" },
  "Incentives": { icon: Trophy, hue: "#9747B8" },
  // Money in
  "Sales": { icon: BadgeIndianRupee, hue: "#1C9446" },
  "Service income (not a sale in the app)": { icon: Briefcase, hue: "#1C9446" },
  "Refund received": { icon: RotateCcw, hue: "#0D8BBE" },
  "Interest": { icon: Percent, hue: "#1E8C80" },
  "Commission received": { icon: HandCoins, hue: "#AF7800" },
  "Rent received": { icon: KeyRound, hue: "#5B59E0" },
  "Other income": { icon: Coins, hue: "#658F1B" },
  // Between accounts
  "Transfer": { icon: ArrowLeftRight, hue: "#3A7AF0" },
};

/** The team's own categories take a colour from their name, so each keeps the same one on every screen and every day. */
const OWN_HUES = ["#0D8BBE", "#AE462E", "#7D5BD0", "#1E8C80", "#DE4178", "#957650", "#3D61D9", "#658F1B"];

export function categoryLook(category: string): CategoryLook {
  const known = LOOKS[category];
  if (known) return known;
  let sum = 0;
  for (const ch of category) sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return { icon: Tag, hue: OWN_HUES[sum % OWN_HUES.length] };
}

/** "Service income (not a sale in the app)" is a rule for the person adding it; in a list the first two words are enough. */
export const shortCategory = (category: string): string => category.replace(/\s*\(.*\)$/, "") || category;
