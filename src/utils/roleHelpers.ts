import type { AppUser, UserRole } from "@/types";
import { leaderMenuAllows, LEADER_ALWAYS_ON } from "@/utils/leaderMenu";
import {
  LayoutDashboard, Users, TrendingUp, Code, Phone, Clock, Wallet,
  Settings, BookOpen, FolderOpen, Target, User, BarChart3,
  ClipboardList, Briefcase, Wrench, FileCheck, MessageSquare, Video, Eye, Film, ScrollText, CalendarClock, Trophy, History,
  ShoppingBag, Contact, Star, GraduationCap, LayoutGrid, PiggyBank, Banknote, Wand2, Search,
  MessageSquarePlus, Megaphone, KeyRound, ReceiptIndianRupee, BrainCircuit, ListChecks, Sparkles, IndianRupee, Scale, TimerReset, MessageCircle,
} from "lucide-react";

export interface NavItem {
  title: string;
  /** Present for a direct link. Omitted for a group — see `children`. */
  path?: string;
  icon: any;
  badge?: string;
  /** When present, this item is a collapsible dropdown group instead of a direct link. */
  children?: NavItem[];
  /**
   * Shown only while the Invoice Builder's team-leader switch is on (`invoice_settings/access`) —
   * see `getNavItems`. The one menu item that depends on a setting rather than a role.
   */
  requiresInvoiceSwitch?: boolean;
  /**
   * Shown only to full-time, on-site tech people (and the tech admin) — Daily Operations and AI Influencers &
   * Products (2026-12-05). The Sidebar passes `access.dailyOps` from hooks/useDailyOpsAccess.
   */
  requiresDailyOps?: boolean;
  /** Shown only to a Team Lead linked to their personal account (`users.personalUid`, 2026-12-23). */
  requiresLinkedAccount?: boolean;
}

/**
 * Invoices — the same link for every role that may make one (owner, 2026-10-08). One entry per role,
 * placed beside the screen it belongs with (Clients, Accounts, Revenue), never in a submenu.
 */
const INVOICES_NAV: NavItem = { title: "Invoices", path: "/invoices", icon: ReceiptIndianRupee };

/**
 * DREAM TEAM AI Development OS (2026-10-18) — one link for every role, near the top: the daily quest is a few
 * minutes a day and is only done when it is in plain sight. The admins' Control Center is a tab inside it.
 */
const DEV_OS_NAV: NavItem = { title: "Development OS", path: "/dev-os", icon: BrainCircuit };

/** Daily Operations + AI Influencers & Products (2026-12-05): full-time, on-site tech people only (`requiresDailyOps`). */
const DAILY_OPS_NAV: NavItem = { title: "Daily Operations", path: "/daily-ops", icon: ListChecks, requiresDailyOps: true };
const AI_INFLUENCERS_NAV: NavItem = { title: "AI Influencers & Products", path: "/ai-influencers", icon: Sparkles, requiresDailyOps: true };
/** The tech team's month, person by person, as a PDF (2026-12-30): tech lead, tech admin, sales admin and CEO. */
const DAILY_REPORTS_NAV: NavItem = { title: "Daily Reports", path: "/daily-reports", icon: FileCheck };
/** Late Work (2026-12-24): counts for late work and the work waiting for a client. Never switched off for a leader. */
const LATE_WORK_NAV: NavItem = { title: "Late Work", path: "/late-work", icon: TimerReset };

const NAV: Record<UserRole, NavItem[]> = {
  main_admin: [
    { title: "Dashboard", path: "/main-admin/dashboard", icon: LayoutDashboard },
    DEV_OS_NAV,
    { title: "Team Management", path: "/main-admin/team", icon: Users },
    { title: "Revenue Overview", path: "/main-admin/revenue", icon: TrendingUp },
    { title: "Tech Department", path: "/main-admin/tech", icon: Code },
    DAILY_REPORTS_NAV,
    { title: "Business Development", path: "/main-admin/sales", icon: Phone },
    { title: "Clients", path: "/main-admin/clients", icon: Contact },
    // Monthly retainers. A top-level link for every role that touches one: a month that is
    // behind is only ever fixed by somebody noticing, and nobody notices a submenu.
    { title: "Social Media", path: "/smm", icon: Megaphone },
    { title: "Session History", path: "/main-admin/sessions", icon: Clock },
    { title: "Accounts", path: "/main-admin/accounts", icon: Wallet },
    { title: "Income & Expenses", path: "/main-admin/money", icon: Scale },
    INVOICES_NAV,
    { title: "Profit & Loss", path: "/main-admin/profit", icon: PiggyBank },
    { title: "Settings", path: "/main-admin/settings", icon: Settings },
  ],
  tech_admin: [
    // Seven daily links stay on the bar; everything else sits in ONE "More" dropdown, ordered by how often it is opened
    // (2026-12-21, owner: "only these outside, the rest in a dropdown"). The dropdown opens by itself when the page
    // you are on is inside it.
    { title: "Dashboard", path: "/tech-admin/dashboard", icon: LayoutDashboard },
    { title: "My Team", path: "/tech-admin/team", icon: Users },
    { title: "Orders", path: "/tech-admin/orders", icon: ShoppingBag },
    { title: "Work Assign", path: "/tech-admin/work-assign", icon: ClipboardList },
    { title: "Attendance", path: "/tech-admin/attendance", icon: CalendarClock },
    { title: "Income & Expenses", path: "/tech-admin/money", icon: Scale },
    // One screen to send salaries (2026-12-10); back on the bar at the owner's request (2026-12-21).
    { title: "Pay Salary", path: "/tech-admin/pay-salary", icon: IndianRupee },
    {
      title: "More", icon: LayoutGrid,
      children: [
        DAILY_OPS_NAV,
        DAILY_REPORTS_NAV,
        LATE_WORK_NAV,
        // A month that is behind is only fixed by somebody noticing it: keep Social Media high in the list.
        { title: "Social Media", path: "/smm", icon: Megaphone },
        { title: "Work Done & Reports", path: "/tech-admin/work-reports", icon: BarChart3 },
        { title: "Payroll", path: "/tech-admin/payroll", icon: Wallet },
        { title: "Clients", path: "/tech-admin/clients", icon: Contact },
        INVOICES_NAV,
        { title: "Feedback & Upsell", path: "/tech-admin/feedback-upsell", icon: MessageSquarePlus },
        AI_INFLUENCERS_NAV,
        { title: "AI Accounts", path: "/tech-admin/ai-accounts", icon: KeyRound },
        { title: "Cinematic Ads", path: "/tech-admin/cinematic-ads", icon: Film },
        DEV_OS_NAV,
        { title: "Tools", path: "/tech-admin/tools", icon: Wrench },
        { title: "Profit & Loss", path: "/tech-admin/profit", icon: PiggyBank },
        { title: "HR & Documents", path: "/tech-admin/hr", icon: FileCheck },
        { title: "Drive Management", path: "/tech-admin/drive", icon: FolderOpen },
        { title: "Training Modules", path: "/tech-admin/training", icon: BookOpen },
        // Who assigned, moved, verified or removed what — including the team leaders'.
        { title: "Activity History", path: "/tech-admin/activity", icon: History },
        { title: "Session History", path: "/tech-admin/sessions", icon: Clock },
        { title: "Team Chat", path: "/tech-admin/chat", icon: MessageSquare },
        { title: "Meetings", path: "/tech-admin/meeting", icon: Video },
        { title: "Chat Monitor", path: "/tech-admin/chat-monitor", icon: Eye },
        { title: "Settings", path: "/tech-admin/settings", icon: Settings },
      ],
    },
  ],
  sales_admin: [
    // Ordered by how often the sales admin actually opens each screen, not by module.
    //
    // The Leaderboard leads, and is also where they land — see `getDefaultRoute`. It is the one
    // screen that answers the question the job is actually about ("who is selling, and how much"),
    // and it was third, under a Dashboard that summarises the same numbers less usefully.
    { title: "Leaderboard", path: "/sales-admin/leaderboard", icon: Trophy },
    { title: "Dashboard", path: "/sales-admin/dashboard", icon: LayoutDashboard },
    DEV_OS_NAV,
    { title: "My Team", path: "/sales-admin/team", icon: Users },
    { title: "Sales Approvals", path: "/sales-admin/approvals", icon: FileCheck },
    DAILY_REPORTS_NAV,
    { title: "Clients", path: "/sales-admin/clients", icon: Contact },
    INVOICES_NAV,
    // Monthly retainers. A top-level link for every role that touches one: a month that is
    // behind is only ever fixed by somebody noticing, and nobody notices a submenu.
    { title: "Social Media", path: "/smm", icon: Megaphone },
    { title: "Feedback & Upsell", path: "/sales-admin/feedback-upsell", icon: MessageSquarePlus },
    // "Who has this number, and what have we sold them?" — asked several times a week and, until
    // this page, answerable only by hand across three other screens.
    { title: "Client Lookup", path: "/sales-admin/client-lookup", icon: Search },
    { title: "WhatsApp Offers", path: "/sales-admin/whatsapp", icon: MessageCircle },
    { title: "Settlements", path: "/sales-admin/settlements", icon: Wallet },
    { title: "Attendance", path: "/sales-admin/attendance", icon: CalendarClock },
    { title: "Payroll", path: "/sales-admin/payroll", icon: Banknote },
    { title: "Pay Salary", path: "/sales-admin/pay-salary", icon: IndianRupee },
    {
      // Two halves of the same job — finding numbers and working them — so they live together.
      title: "Leads", icon: Phone,
      children: [
        { title: "Leads Management", path: "/sales-admin/leads", icon: Phone },
        { title: "Schedule Numbers", path: "/sales-admin/schedule-numbers", icon: CalendarClock },
      ],
    },
    { title: "HR & Documents", path: "/sales-admin/hr", icon: FileCheck },
    {
      title: "Reports & History", icon: BarChart3,
      children: [
        { title: "Analytics", path: "/sales-admin/analytics", icon: BarChart3 },
        { title: "Profit & Loss", path: "/sales-admin/profit", icon: PiggyBank },
        { title: "Income & Expenses", path: "/sales-admin/money", icon: Scale },
        { title: "Activity History", path: "/sales-admin/history", icon: History },
        { title: "Session History", path: "/sales-admin/sessions", icon: Clock },
      ],
    },
    {
      title: "Communication", icon: MessageSquare,
      children: [
        { title: "Team Chat", path: "/sales-admin/chat", icon: MessageSquare },
        { title: "Meetings", path: "/sales-admin/meeting", icon: Video },
        { title: "Chat Monitor", path: "/sales-admin/chat-monitor", icon: Eye },
      ],
    },
    {
      title: "Training & Scripts", icon: GraduationCap,
      children: [
        { title: "Training Modules", path: "/sales-admin/training", icon: BookOpen },
        { title: "Sales Scripts", path: "/sales-admin/scripts", icon: ScrollText },
      ],
    },
    { title: "Settings", path: "/sales-admin/settings", icon: Settings },
  ],
  accounts_admin: [
    { title: "Dashboard", path: "/accounts/dashboard", icon: LayoutDashboard },
    DEV_OS_NAV,
    { title: "Revenue Summary", path: "/accounts/revenue", icon: TrendingUp },
    INVOICES_NAV,
    { title: "Income & Expenses", path: "/accounts/money", icon: Scale },
    { title: "Salary Management", path: "/accounts/salary", icon: Users },
  ],
  tech_member: [
    { title: "Dashboard", path: "/tech/dashboard", icon: LayoutDashboard },
    DEV_OS_NAV,
    DAILY_OPS_NAV,
    { title: "My Work", path: "/tech/my-work", icon: Briefcase },
    LATE_WORK_NAV,
    AI_INFLUENCERS_NAV,
    // Monthly retainers. A top-level link for every role that touches one: a month that is
    // behind is only ever fixed by somebody noticing, and nobody notices a submenu.
    { title: "Social Media", path: "/smm", icon: Megaphone },
    { title: "Recent Ads", path: "/tech/recent-ads", icon: Film },
    // The Flow accounts they open and generate with, and the paid logins assigned to them.
    { title: "My AI Accounts", path: "/tech/ai-accounts", icon: KeyRound },
    { title: "My Salary", path: "/tech/salary", icon: Wallet },
    {
      title: "Workspace", icon: LayoutGrid,
      children: [
        { title: "My Analytics", path: "/tech/analytics", icon: BarChart3 },
        { title: "Team Chat", path: "/tech/chat", icon: MessageSquare },
        { title: "Meetings", path: "/tech/meeting", icon: Video },
        { title: "Training", path: "/tech/training", icon: BookOpen },
      ],
    },
    { title: "My Profile", path: "/tech/profile", icon: User },
  ],
  sales_member: [
    { title: "Dashboard", path: "/sales/dashboard", icon: LayoutDashboard },
    { title: "My Leads", path: "/sales/leads", icon: Phone },
    // Third, right under the work itself: where a member stands against the room is the thing they
    // check between calls, and it was buried under six links they open once a month.
    { title: "Leaderboard", path: "/sales/leaderboard", icon: Trophy },
    // Monthly retainers. A top-level link for every role that touches one: a month that is
    // behind is only ever fixed by somebody noticing, and nobody notices a submenu.
    { title: "Social Media", path: "/smm", icon: Megaphone },
    // Everything about people who have already bought, in one place. Split across three top-level
    // links it read as three unrelated jobs; it is one — look after the client you sold to.
    {
      title: "Clients", icon: Contact,
      children: [
        { title: "Client Chats", path: "/sales/client-chats", icon: MessageSquare },
        { title: "My Clients", path: "/sales/clients", icon: Contact },
        { title: "My Reviews", path: "/sales/reviews", icon: Star },
      ],
    },
    // Likewise for money: what I sold, what I am paid, what has been settled.
    {
      title: "Salary", icon: Wallet,
      children: [
        { title: "My Performance", path: "/sales/performance", icon: Target },
        { title: "My Salary", path: "/sales/salary", icon: Wallet },
        { title: "Settlements", path: "/sales/settlements", icon: Wallet },
      ],
    },
    // Offers to the clients they sold to (2026-12-26). After the agreed first six, which salesNav.test keeps.
    { title: "WhatsApp", path: "/sales/whatsapp", icon: MessageCircle },
    // The Development OS (2026-10-18): a top-level link straight after the agreed first six
    // (salesNav.test), like Invoices, rather than pushing the work and the leaderboard down.
    DEV_OS_NAV,
    // Billing the clients they sold to. A top-level link (2026-10-08), placed after the agreed
    // first six (salesNav.test) rather than pushing Clients and Salary down.
    INVOICES_NAV,
    {
      title: "Communication", icon: MessageSquare,
      children: [
        { title: "Team Chat", path: "/sales/chat", icon: MessageSquare },
        { title: "Meetings", path: "/sales/meeting", icon: Video },
      ],
    },
    {
      title: "Training & Scripts", icon: GraduationCap,
      children: [
        { title: "Training", path: "/sales/training", icon: BookOpen },
        { title: "Sales Scripts", path: "/sales/scripts", icon: ScrollText },
      ],
    },
    // Not in the requested running order, but a page nobody should lose the way to.
    { title: "My History", path: "/sales/history", icon: History },
    { title: "My Profile", path: "/sales/profile", icon: User },
  ],
  tech_team_leader: [
    { title: "Orders", path: "/team-leader/orders", icon: ShoppingBag },
    // Monthly retainers. A top-level link for every role that touches one: a month that is
    // behind is only ever fixed by somebody noticing, and nobody notices a submenu.
    { title: "Social Media", path: "/smm", icon: Megaphone },
    { title: "Work Assign", path: "/team-leader/work-assign", icon: ClipboardList },
    LATE_WORK_NAV,
    DAILY_OPS_NAV,
    DAILY_REPORTS_NAV,
    AI_INFLUENCERS_NAV,
    DEV_OS_NAV,
    { title: "Work Done & Reports", path: "/team-leader/work-reports", icon: BarChart3 },
    { title: "Feedback & Upsell", path: "/team-leader/feedback-upsell", icon: MessageSquarePlus },
    // Only while the Tech Admin has the team-leader switch on (Settings → Invoice Builder).
    { ...INVOICES_NAV, requiresInvoiceSwitch: true },
    { title: "Attendance", path: "/team-leader/attendance", icon: CalendarClock },
    { title: "HR & Documents", path: "/team-leader/hr", icon: FileCheck },
    { title: "Activity History", path: "/team-leader/activity", icon: History },
    { title: "Tools", path: "/team-leader/tools", icon: Wrench },
    { title: "AI Accounts", path: "/team-leader/ai-accounts", icon: KeyRound },
    // Their personal account's attendance, kept from this login (2026-12-23).
    { title: "My Attendance", path: "/team-leader/my-day", icon: Clock, requiresLinkedAccount: true },
    // A team leader is an employee too: their own employment record and documents to sign.
    { title: "My Profile", path: "/team-leader/profile", icon: User },
  ],
};

/**
 * An external creator uses the platform for one thing — creating their own ads — so their whole
 * navigation is the ad-creation tool plus their profile. Everything team-related is hidden.
 */
export const EXTERNAL_CREATOR_NAV: NavItem[] = [
  { title: "Create Ad", path: "/tech/create", icon: Wand2 },
  { title: "My Profile", path: "/tech/profile", icon: User },
];

/** The routes an external creator is allowed to reach — everything else redirects to Create Ad. */
export const EXTERNAL_CREATOR_ROUTES = ["/tech/create", "/tech/profile"];

/**
 * Where "my profile" lives for this person.
 *
 * Employees have a My Profile page; admins have Settings, which is the same thing under another
 * name — their account, their photo, their password. Accounts admins have neither yet, so they
 * get "" and whatever is showing their name simply is not a link, rather than a link that lands
 * them somewhere that is not theirs.
 */
export function getProfileRoute(role?: UserRole | null): string {
  switch (role) {
    case "sales_member": return "/sales/profile";
    case "tech_member": return "/tech/profile";
    case "tech_team_leader": return "/team-leader/profile";
    case "main_admin": return "/main-admin/settings";
    case "tech_admin": return "/tech-admin/settings";
    case "sales_admin": return "/sales-admin/settings";
    default: return "";
  }
}

/**
 * Is this person shown? (owner, 2026-10-10)
 *
 * Everywhere except the pages where people are switched on and off — the tech / sales admin's
 * My Team and the main admin's Team Management — a person marked inactive is not listed, counted,
 * paid or offered in a picker. Only the PERSON is hidden: work they left behind stays (their sales
 * still count in team and company totals, a sale of theirs awaiting approval stays in Sales
 * Approvals, a number they hold still shows who holds it). `isActive` absent = active, as on every
 * record written before the field existed.
 */
export function isActiveUser(u: { isActive?: boolean } | null | undefined): boolean {
  return !!u && u.isActive !== false;
}

/**
 * Is this person counted as STAFF — in a head-count, a staff-by-role list, a salary total? Active and not an
 * external creator (2026-10-18).
 *
 * An external creator is an outsider allowed only the ad tool (`AppUser.externalCreator`: "appear in no team list,
 * report, dashboard"). The audit found one counted on the Accounts Dashboard ("Total Staff", "Tech Member"), in
 * Salary Management's list and its monthly total, and on the main admin's Dashboard and Accounts. The P&L already
 * left them out (`profitAnalytics`).
 */
export function isStaffMember(u: { isActive?: boolean; externalCreator?: boolean } | null | undefined): boolean {
  return isActiveUser(u) && !u?.externalCreator;
}

/**
 * The page where someone sees their own salary and leave — the link a "Salary Paid" or "Leave
 * Approved" notification opens.
 *
 * Those notifications all pointed at `/tech/salary`, a tech-member route, so a sales member tapping
 * "your salary has been paid" landed on a page their role cannot open. Anyone without a salary
 * screen of their own gets "/" (their default page), never somebody else's route.
 */
export function getSalaryRoute(role?: UserRole | null): string {
  switch (role) {
    case "sales_member": return "/sales/salary";
    case "tech_member": return "/tech/salary";
    default: return "/";
  }
}

export function getNavItems(
  role: UserRole,
  user?: Pick<AppUser, "externalCreator" | "menuAccess" | "personalUid"> | null,
  access?: { invoiceBuilder?: boolean; dailyOps?: boolean },
): NavItem[] {
  if (user?.externalCreator) return EXTERNAL_CREATOR_NAV;
  const items = NAV[role] || [];
  // The switches apply to a link wherever it sits, also inside a dropdown (the tech admin's "More" holds Daily Operations
  // and Invoices); a dropdown left with no link is dropped.
  const allowed = (i: NavItem) => (access?.invoiceBuilder || !i.requiresInvoiceSwitch) && (access?.dailyOps || !i.requiresDailyOps)
    && (!!user?.personalUid || !i.requiresLinkedAccount)
    // The Tech Admin's per-leader menu switches (utils/leaderMenu, 2026-12-10).
    && (!i.path || leaderMenuAllows({ role, menuAccess: user?.menuAccess }, i.path));
  return items
    .map((i) => (i.children ? { ...i, children: i.children.filter(allowed) } : i))
    .filter((i) => allowed(i) && (!i.children || i.children.length > 0));
}

/** Every link path of a role's menu, groups flattened — the pages AppLayout's leader switch can close. */
export function navPathsOf(role: UserRole): string[] {
  const flat = (items: NavItem[]): NavItem[] => items.flatMap((i) => (i.children ? flat(i.children) : [i]));
  return flat(NAV[role] || []).map((i) => i.path).filter((p): p is string => !!p);
}

/**
 * The Tech Admin's switch list for a team leader (My Team → Menu): every menu item except the always-on ones,
 * in menu order. Daily Operations / AI Influencers still need the person to be full-time on site to show.
 */
export function leaderSwitchableItems(): NavItem[] {
  return NAV.tech_team_leader.filter((i) => i.path && !LEADER_ALWAYS_ON.includes(i.path));
}

/** Words a URL slug cannot spell: title-casing "hr" gave "Hr", "dev-os" "Dev Os", "ai-accounts" "Ai Accounts". */
const SEGMENT_LABELS: Record<string, string> = {
  smm: "Social Media",
  hr: "HR & Documents",
  agreements: "HR & Documents",
  "dev-os": "Development OS",
  "ai-accounts": "AI Accounts",
  control: "Delivery Control",
  "feedback-upsell": "Feedback & Upsell",
  profit: "Profit & Loss",
  money: "Income & Expenses",
};
const ACRONYMS: Record<string, string> = { Ai: "AI", Hr: "HR", Os: "OS", Smm: "SMM" };

/**
 * The Topbar breadcrumb's word for one path segment (2026-10-19, audit D-09).
 *
 * The page's own menu name when the path so far is a menu link of the viewer's role ("/main-admin/revenue" →
 * "Revenue Overview", "/dev-os" → "Development OS"), else a fixed word for slugs that do not title-case
 * ("hr" → "HR & Documents"), else the slug title-cased with its acronyms kept in capitals.
 */
export function breadcrumbLabel(segments: string[], index: number, role?: UserRole | null): string {
  const s = segments[index];
  const path = `/${segments.slice(0, index + 1).join("/")}`;
  const flat = (items: NavItem[]): NavItem[] => items.flatMap((i) => (i.children ? flat(i.children) : [i]));
  const nav = role ? flat(NAV[role] || []).find((i) => i.path === path) : undefined;
  if (nav) return nav.title;
  if (SEGMENT_LABELS[s]) return SEGMENT_LABELS[s];
  return s
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b(Ai|Hr|Os|Smm)\b/g, (w) => ACRONYMS[w]);
}

export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    main_admin: "Main Admin",
    tech_admin: "Tech Admin",
    sales_admin: "Sales Admin",
    accounts_admin: "Accounts Admin",
    tech_member: "Tech Member",
    sales_member: "Sales Executive",
    tech_team_leader: "Tech Team Leader",
  };
  return labels[role] || role;
}

export function getRoleColor(role: UserRole): string {
  const colors: Record<UserRole, string> = {
    main_admin: "bg-role-main-admin/20 text-role-main-admin",
    tech_admin: "bg-role-tech-admin/20 text-role-tech-admin",
    sales_admin: "bg-role-sales-admin/20 text-role-sales-admin",
    accounts_admin: "bg-role-accounts/20 text-role-accounts",
    tech_member: "bg-role-tech-member/20 text-role-tech-member",
    sales_member: "bg-role-sales-member/20 text-role-sales-member",
    tech_team_leader: "bg-purple-500/20 text-purple-500",
  };
  return colors[role] || "";
}

export function getDefaultRoute(role: UserRole): string {
  const routes: Record<UserRole, string> = {
    main_admin: "/main-admin/dashboard",
    tech_admin: "/tech-admin/dashboard",
    // Not the dashboard. A sales admin's first question every morning is who is selling and how
    // much, which is the leaderboard — the dashboard is a summary of the same figures that they
    // then had to leave in order to see the figures themselves.
    sales_admin: "/sales-admin/leaderboard",
    accounts_admin: "/accounts/dashboard",
    tech_member: "/tech/dashboard",
    sales_member: "/sales/dashboard",
    tech_team_leader: "/team-leader/work-assign",
  };
  return routes[role] || "/login";
}

/** Where a user lands by default — external creators go straight to the ad-creation tool. */
export function defaultRouteForUser(user: Pick<AppUser, "role" | "externalCreator" | "menuAccess">): string {
  if (user.externalCreator) return "/tech/create";
  const home = getDefaultRoute(user.role);
  // A team leader whose Work Assign is switched off lands on their first page that is on.
  if (user.role === "tech_team_leader" && !leaderMenuAllows(user, home)) {
    const first = NAV.tech_team_leader.find((i) => i.path && i.path !== LATE_WORK_NAV.path && i.path !== DAILY_REPORTS_NAV.path && leaderMenuAllows(user, i.path) && !i.requiresInvoiceSwitch && !i.requiresDailyOps && !i.requiresLinkedAccount);
    return first?.path || "/team-leader/profile";
  }
  return home;
}
