import { useEffect, useState } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { useDailyOpsAccess } from "@/hooks/useDailyOpsAccess";
import { signOut } from "firebase/auth";
import { collection, query, where, getDocs, updateDoc, doc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "@/services/firebase";
import { useAuthStore } from "@/store/authStore";
import { useSidebarStore } from "@/store/sidebarStore";
import {
  getNavItems, getRoleLabel, getRoleColor, getProfileRoute, defaultRouteForUser, type NavItem,
} from "@/utils/roleHelpers";
import { ChevronLeft, ChevronRight, ChevronDown, LogOut, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useIsMobile } from "@/hooks/use-mobile";
import { deleteFCMToken } from "@/services/fcm";
import { clearWorkUnlocks } from "@/utils/workUnlock";
import InstallAppButton from "@/components/layout/InstallAppButton";
import MemberAvatar from "@/components/MemberAvatar";
import BrandLogo from "@/components/common/BrandLogo";
import { useMyDesignation } from "@/hooks/useEmployeeProfile";
import { useInvoiceAccess } from "@/hooks/useInvoiceSettings";
import type { AppUser } from "@/types";

interface SidebarProps {
  mobileOpen: boolean;
  onMobileClose: () => void;
}

export default function Sidebar({ mobileOpen, onMobileClose }: SidebarProps) {
  const collapsed = useSidebarStore((s) => s.collapsed);
  const toggle = useSidebarStore((s) => s.toggle);
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const location = useLocation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  // The Invoices link for a team leader follows the Tech Admin's switch, live. Listened to only for
  // team leaders — no other role's menu depends on it.
  const { teamLeadersEnabled } = useInvoiceAccess(user?.role === "tech_team_leader");
  // Daily Operations / AI Influencers (2026-12-05): full-time, on-site tech people only.
  const dailyOps = useDailyOpsAccess() === true;
  const navAccess = { invoiceBuilder: teamLeadersEnabled, dailyOps };

  // Dropdown groups (e.g. "Communication" bundling Team Chat / Meetings / Chat Monitor) —
  // undefined means "not yet toggled by the user", so it defaults to open exactly when it
  // contains the current route. Once toggled, the explicit choice sticks.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const isChildActive = (item: NavItem) => item.children?.some((c) => c.path === location.pathname) ?? false;
  const toggleGroup = (title: string) => setOpenGroups((prev) => ({ ...prev, [title]: !(prev[title] ?? false) }));
  // Auto-open the group holding the active route (e.g. after a deep link or refresh).
  useEffect(() => {
    if (!user) return;
    const items = getNavItems(user.role, user, navAccess);
    const activeGroup = items.find((i) => i.children && isChildActive(i));
    if (activeGroup) setOpenGroups((prev) => (prev[activeGroup.title] ? prev : { ...prev, [activeGroup.title]: true }));
  }, [location.pathname, user?.role]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return null;

  const navItems = getNavItems(user.role, user, navAccess);
  /**
   * Where the logo goes. The same helper "/" redirects through, so it is right for every role —
   * and for an external creator, whose home is the ad tool rather than a dashboard.
   */
  const homeRoute = defaultRouteForUser(user);

  const handleLogout = async () => {
    if (user) {
      try {
        const sessionsQuery = query(
          collection(db, "sessions"),
          where("userId", "==", user.uid),
          where("logoutAt", "==", null)
        );
        const snap = await getDocs(sessionsQuery);
        if (!snap.empty) {
          const now = new Date();
          const updates = snap.docs.map((sessionDoc) => {
            const loginAt = sessionDoc.data().loginAt;
            const durationMinutes = loginAt?.seconds
              ? Math.round((now.getTime() / 1000 - loginAt.seconds) / 60)
              : 0;
            return updateDoc(doc(db, "sessions", sessionDoc.id), {
              logoutAt: serverTimestamp(),
              duration: durationMinutes,
            });
          });
          await Promise.all(updates);
        }
      } catch (e) {
        console.error("Failed to update session on logout:", e);
      }
    }
    // The push registration goes BEFORE sign-out: removing this device's `fcmTokens` rows is a read + delete that needs
    // the member still signed in. After sign-out it was refused (once the rules are published) and swallowed, so a shared
    // Android phone kept the departed person's row — and their sales, chat, call and SMM pushes (2026-10-18 rules audit).
    await deleteFCMToken(user.uid).catch(() => {});
    await signOut(auth);
    // Access codes proven on this device are forgotten with the session. They are remembered per
    // person, but a shared phone should not carry one member's unlocked jobs into the next login.
    clearWorkUnlocks();
    setUser(null);
    navigate("/login");
  };

  const handleNavClick = () => {
    if (isMobile) onMobileClose();
  };

  // On mobile: overlay drawer
  if (isMobile) {
    return (
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            onClick={onMobileClose}
            /* z-[60]/z-[61] rather than z-40/z-50: the page's own dropdowns are absolute at
                z-50, so at the old level the two tied and DOM order decided — page content
                renders after the drawer, so an open day-picker painted straight through the
                navigation covering it. Anything that BLOCKS (the check-in gate, the agreement
                gate) covers the menu button itself, so the drawer can never open over one. */
            className="fixed inset-0 bg-black/50 z-[60]"
          />
        )}
        {mobileOpen && (
          <motion.aside
            key="sidebar-drawer"
            initial={{ x: -280 }}
            animate={{ x: 0 }}
            exit={{ x: -280 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            className="fixed left-0 top-0 h-[100dvh] w-[280px] bg-card border-r border-border flex flex-col z-[61] overflow-hidden"
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="h-14 flex items-center px-4 border-b border-border justify-between shrink-0">
              <Link to={homeRoute} onClick={handleNavClick} title="Go to dashboard" data-test="sidebar-logo">
                <BrandLogo className="h-9 w-auto" />
              </Link>
              <button onClick={onMobileClose} className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
                <X size={18} />
              </button>
            </div>
            <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto min-h-0">
              {navItems.map((item) => {
                if (item.children) {
                  const isOpen = openGroups[item.title] ?? isChildActive(item);
                  return (
                    <div key={item.title}>
                      <button onClick={() => toggleGroup(item.title)}
                        className={`w-full flex items-center gap-3 px-3 h-10 rounded-lg transition-colors ${isChildActive(item) ? "text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}>
                        <item.icon size={18} className="shrink-0" />
                        <span className="text-sm font-medium truncate flex-1 text-left">{item.title}</span>
                        <ChevronDown size={14} className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                      </button>
                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden pl-3 space-y-1">
                            {item.children.map((child) => {
                              const active = location.pathname === child.path;
                              return (
                                <Link key={child.path} to={child.path!} onClick={handleNavClick}
                                  className={`flex items-center gap-3 px-3 h-9 rounded-lg transition-all duration-150 relative ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}>
                                  <child.icon size={16} className="shrink-0" />
                                  <span className="text-sm font-medium truncate">{child.title}</span>
                                </Link>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                }
                const active = location.pathname === item.path;
                return (
                  <Link key={item.path} to={item.path!} onClick={handleNavClick}
                    className={`flex items-center gap-3 px-3 h-10 rounded-lg transition-all duration-150 relative ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}>
                    {active && <motion.div layoutId="sidebar-active-mobile" className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" transition={{ duration: 0.2 }} />}
                    <item.icon size={18} className="shrink-0" />
                    <span className="text-sm font-medium truncate">{item.title}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-border p-3 shrink-0 space-y-2">
              <InstallAppButton />
              <div className="flex items-center gap-3">
                <UserBlock user={user} onNavigate={handleNavClick} />
                <button onClick={handleLogout} className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors" title="Logout">
                  <LogOut size={16} />
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    );
  }

  // Desktop sidebar
  return (
    <motion.aside
      animate={{ width: collapsed ? 64 : 240 }}
      transition={{ duration: 0.2, ease: "easeInOut" }}
      className="fixed left-0 top-0 h-screen bg-card border-r border-border flex flex-col z-30"
    >
      <div className={`h-16 flex items-center border-b border-border ${collapsed ? "flex-col justify-center gap-1 px-1" : "px-4 justify-between"}`}>
        <AnimatePresence mode="wait">
          {!collapsed ? (
            <motion.div key="full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Link to={homeRoute} title="Go to dashboard" data-test="sidebar-logo">
                <BrandLogo className="h-9 w-auto" />
              </Link>
            </motion.div>
          ) : (
            <motion.div key="icon" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="flex flex-col items-center gap-1">
              {/* 64px of sidebar: the letters only, and no tile — the mark carries its own
                  transparent background, so a framed box around it would be decoration. */}
              <Link to={homeRoute} title="Go to dashboard" data-test="sidebar-logo"
                className="rounded-lg transition-transform hover:scale-105">
                <BrandLogo variant="mark" alt="DTS" className="h-5 w-auto" />
              </Link>
              {/*
                The expander, as its own control.

                The mark used to BE this button, and it was the only way to reopen a collapsed rail.
                A logo that navigates cannot also be the expander, so rather than lose the way back
                out of the collapsed state, the chevron gets its own three millimetres.
              */}
              <button onClick={toggle} title="Expand sidebar" aria-label="Expand sidebar"
                data-test="sidebar-expand"
                className="w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
                <ChevronRight size={14} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        {!collapsed && (
        <button onClick={toggle} className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
          <ChevronLeft size={16} />
        </button>
        )}
      </div>
      <nav className="flex-1 py-4 px-2 space-y-1 overflow-y-auto">
        {navItems.flatMap((item) => {
          if (item.children) {
            // Collapsed rail: no room for a group label, so surface every child as its own
            // icon — nothing becomes unreachable, the grouping is purely a full-sidebar polish.
            if (collapsed) {
              return item.children.map((child) => {
                const active = location.pathname === child.path;
                return (
                  <Link key={child.path} to={child.path!}
                    className={`flex items-center gap-3 px-3 h-10 rounded-lg transition-all duration-150 group relative ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}
                    title={child.title}>
                    {active && <motion.div layoutId="sidebar-active" className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" transition={{ duration: 0.2 }} />}
                    <child.icon size={18} className="shrink-0" />
                  </Link>
                );
              });
            }
            const isOpen = openGroups[item.title] ?? isChildActive(item);
            return [
              <div key={item.title}>
                <button onClick={() => toggleGroup(item.title)}
                  className={`w-full flex items-center gap-3 px-3 h-10 rounded-lg transition-colors ${isChildActive(item) ? "text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}>
                  <item.icon size={18} className="shrink-0" />
                  <span className="text-sm font-medium truncate flex-1 text-left">{item.title}</span>
                  <ChevronDown size={14} className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden pl-3 space-y-1">
                      {item.children.map((child) => {
                        const active = location.pathname === child.path;
                        return (
                          <Link key={child.path} to={child.path!}
                            className={`flex items-center gap-3 px-3 h-9 rounded-lg transition-all duration-150 relative ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}>
                            {active && <motion.div layoutId="sidebar-active" className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" transition={{ duration: 0.2 }} />}
                            <child.icon size={16} className="shrink-0" />
                            <span className="text-sm font-medium truncate">{child.title}</span>
                          </Link>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>,
            ];
          }
          const active = location.pathname === item.path;
          return [
            <Link key={item.path} to={item.path!}
              className={`flex items-center gap-3 px-3 h-10 rounded-lg transition-all duration-150 group relative ${active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"}`}
              title={collapsed ? item.title : undefined}>
              {active && <motion.div layoutId="sidebar-active" className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" transition={{ duration: 0.2 }} />}
              <item.icon size={18} className="shrink-0" />
              {!collapsed && <span className="text-sm font-medium truncate">{item.title}</span>}
            </Link>,
          ];
        })}
      </nav>
      <div className="border-t border-border p-3 space-y-2">
        <InstallAppButton collapsed={collapsed} />
        {!collapsed ? (
          <div className="flex items-center gap-3">
            <UserBlock user={user} />
            <button onClick={handleLogout} className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors" title="Logout">
              <LogOut size={16} />
            </button>
          </div>
        ) : (
          <button onClick={handleLogout} className="w-10 h-10 mx-auto rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors" title="Logout">
            <LogOut size={16} />
          </button>
        )}
      </div>
    </motion.aside>
  );
}

/**
 * The signed-in person, at the foot of the sidebar — and a way into their own profile.
 *
 * Their name and face is the thing everybody clicks expecting to find their account, so it goes
 * there rather than being decoration next to a logout button. An accounts admin has no profile
 * page yet and gets plain text instead of a link that leads nowhere.
 */
function UserBlock({ user, onNavigate }: {
  user: AppUser;
  onNavigate?: () => void;
}) {
  // Their job, not the permission their account holds. Truncated with the full text on hover,
  // because a real designation is longer than a role key and this badge sits in 240px.
  const designation = useMyDesignation(user);
  const body = (
    <>
      <MemberAvatar name={user.name} avatar={user.avatar} size={36} />
      <div className="flex-1 min-w-0 text-left">
        <p className="text-sm font-medium text-foreground truncate">{user.name}</p>
        <span
          title={`${designation} · ${getRoleLabel(user.role)} access`}
          data-test="sidebar-designation"
          className={`inline-block max-w-full truncate align-bottom text-[10px] font-medium px-1.5 py-0.5 rounded-full ${getRoleColor(user.role)}`}
        >
          {designation}
        </span>
      </div>
    </>
  );

  const profileRoute = getProfileRoute(user.role);
  if (!profileRoute) return <div className="flex flex-1 items-center gap-3 min-w-0">{body}</div>;

  return (
    <Link
      to={profileRoute}
      onClick={onNavigate}
      title="My Profile"
      data-test="sidebar-profile"
      className="flex flex-1 items-center gap-3 min-w-0 rounded-lg p-1 -m-1 transition-colors hover:bg-accent"
    >
      {body}
    </Link>
  );
}
