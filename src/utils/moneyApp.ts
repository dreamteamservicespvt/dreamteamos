/**
 * DTS Money (2026-12-22): Income & Expenses alone, as an app of its own on the phone. It is the same build as DTS-OS at a second address,
 * because a phone sees every page inside an installed app's address as that app already installed. (No imports: `vite.config.ts` and the
 * server read this file too.)
 */
export const MONEY_APP_NAME = "DTS Money";
export const MONEY_APP_HOST = "dtsmoney.vercel.app";
export const MONEY_APP_URL = `https://${MONEY_APP_HOST}`;

/** Who the app is for: the four admins who keep the book. The Firestore rules and the page say the same. */
export const MONEY_ROLES = ["main_admin", "tech_admin", "sales_admin", "accounts_admin"] as const;
export const isMoneyRole = (role: string | undefined): boolean => (MONEY_ROLES as readonly string[]).includes(role ?? "");

/** Where Income & Expenses lives in DTS-OS for each of them. */
export const moneyRouteOf = (role: string | undefined): string =>
  ({ main_admin: "/main-admin/money", tech_admin: "/tech-admin/money", sales_admin: "/sales-admin/money", accounts_admin: "/accounts/money" })[role ?? ""] ?? "/";
