import {
  AppWindow, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, AtSign, BadgeIndianRupee, Briefcase, Camera, Car, Clapperboard, CodeXml, Coins, Ellipsis, Flag, Globe, HandCoins, Headset, House,
  IdCard, Image, KeyRound, Laptop, Layers, MailOpen, MapPin, Megaphone, Paperclip, PartyPopper, PenTool, Percent, ReceiptText, RotateCcw, Server,
  Share2, Sparkles, Tag, Target, TrendingUp, Trophy, Users, UtensilsCrossed, Video, Wifi, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import { LOAN_NAME } from "@/utils/moneyLent";

/**
 * One glyph and one colour per category, the same in the activity list, the add sheet, the insights and Profit & Loss, so "Travel" is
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
  "Travel": { icon: Car, hue: "#0D8BBE" }, // petrol and autos; hardly ever a flight
  "Food & refreshments": { icon: UtensilsCrossed, hue: "#E2620A" },
  "Repairs & maintenance": { icon: Wrench, hue: "#6E6E76" },
  "Taxes & fees": { icon: ReceiptText, hue: "#AE462E" },
  "Infrastructure": { icon: Server, hue: "#1E8C80" },
  "Miscellaneous": { icon: Ellipsis, hue: "#85858C" },
  "Salary": { icon: Users, hue: "#3D61D9" },
  "Tech salaries": { icon: Laptop, hue: "#3D61D9" },
  "Sales salaries": { icon: Headset, hue: "#1E8C80" },
  "Incentives": { icon: Trophy, hue: "#9747B8" },
  // Money in
  "Sales": { icon: BadgeIndianRupee, hue: "#1C9446" },
  "Service income (not a sale in the app)": { icon: Briefcase, hue: "#1C9446" },
  "Refund received": { icon: RotateCcw, hue: "#0D8BBE" },
  "Interest": { icon: Percent, hue: "#1E8C80" },
  "Commission received": { icon: HandCoins, hue: "#AF7800" },
  "Rent received": { icon: KeyRound, hue: "#5B59E0" },
  "Other income": { icon: Coins, hue: "#658F1B" },
  // What was sold (Profit & Loss), by the names of `utils/serviceCatalog`
  "Promotional Ad": { icon: Video, hue: "#E2620A" },
  "Cinematic Ad": { icon: Clapperboard, hue: "#7D5BD0" },
  "Wishes": { icon: PartyPopper, hue: "#DE4178" },
  "Digital Marketing (Single Campaign)": { icon: Target, hue: "#1E8C80" },
  "Social Media Management (Monthly)": { icon: Share2, hue: "#0A78F5" },
  "Bulk Videos": { icon: Layers, hue: "#AF7800" },
  "Website Development": { icon: Globe, hue: "#0D8BBE" },
  "Poster Development": { icon: Image, hue: "#658F1B" },
  "Logo Design": { icon: PenTool, hue: "#BE429B" },
  "Google Business Profile": { icon: MapPin, hue: "#1C9446" },
  "Visiting Card Design": { icon: IdCard, hue: "#957650" },
  "Software": { icon: CodeXml, hue: "#5B59E0" },
  "Banner Design": { icon: Flag, hue: "#AE462E" },
  "Social Media Accounts": { icon: AtSign, hue: "#3A7AF0" },
  "Forever Invitations": { icon: MailOpen, hue: "#9747B8" },
  "Custom": { icon: Sparkles, hue: "#5F6E82" },
  // Between accounts
  "Transfer": { icon: ArrowLeftRight, hue: "#3A7AF0" },
  // To and from a person (`utils/moneyLent`)
  "Money given": { icon: ArrowUpRight, hue: "#C2417A" },
  "Money got": { icon: ArrowDownLeft, hue: "#1E8C80" },
};

/** The tile of a movement between us and a person. */
export const LOAN_TILE = LOAN_NAME;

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
