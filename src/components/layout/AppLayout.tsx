import { useState, useEffect, useRef, lazy, Suspense, type ReactNode } from "react";
import { Outlet, Navigate, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAuthStore } from "@/store/authStore";
import { useSidebarStore } from "@/store/sidebarStore";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { Loader2 } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
/**
 * The overlays, fetched after the page they sit on top of.
 *
 * None of these is part of the first paint — they are a call that may ring, a prompt that may be
 * due, a gate that may apply. Imported eagerly they dragged their whole dependency trees into the
 * first download: the agreement gate alone pulls the PDF writer and the HTML-to-canvas renderer,
 * about a megabyte, onto the screen of every member who has nothing to sign.
 *
 * `lazy` with no Suspense boundary of its own is deliberate — each renders `null` until it has
 * something to show anyway, and the Suspense around the routes in App.tsx covers them.
 */
const VideoCallManager = lazy(() => import("@/components/chat/VideoCallManager"));
const DailyCheckinPrompt = lazy(() => import("@/components/attendance/DailyCheckinPrompt"));
const DailyOpsPrompt = lazy(() => import("@/components/daily-ops/DailyOpsPrompt"));
const UnfinishedAdsPrompt = lazy(() => import("@/components/work/UnfinishedAdsPrompt"));
const ProfileCompletionPrompt = lazy(() => import("@/components/profile/ProfileCompletionPrompt"));
const MandatoryAgreementGate = lazy(() => import("@/components/agreement/MandatoryAgreementGate"));
const UpdatePopup = lazy(() => import("@/components/layout/UpdatePopup"));
const BirthdayGreeting = lazy(() => import("@/components/BirthdayGreeting"));
const SmmRenewalPopup = lazy(() => import("@/components/smm/SmmRenewalPopup"));
const SmmStatusCheckPopup = lazy(() => import("@/components/smm/SmmStatusCheckPopup"));
import { registerBackButton } from "@/services/capacitor-plugins";
import { isNative } from "@/utils/platform";
import { EXTERNAL_CREATOR_ROUTES, defaultRouteForUser, navPathsOf } from "@/utils/roleHelpers";
import { leaderPathBlocked } from "@/utils/leaderMenu";
import { useMyLeadsSync } from "@/hooks/useMyLeads";
import { useMyOrdersSync } from "@/hooks/useMyOrders";
import { useStreakReminders } from "@/hooks/useStreakReminders";
import type { UserRole } from "@/types";

interface AppLayoutProps {
  allowedRoles?: UserRole[];
}

/**
 * The moment a page's chunk is in flight.
 *
 * Deliberately understated: it occupies the content area only, and it is centred in roughly where
 * a page's first content lands, so a cached chunk (the common case) reads as a beat rather than a
 * flash. The shell around it never moves.
 */
function PageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center" data-test="page-fallback">
      <Loader2 size={26} className="animate-spin text-primary/70" />
    </div>
  );
}

/** One overlay by itself: if it fails, there is simply nothing in its place. */
function Overlay({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={null}>{children}</ErrorBoundary>;
}

export default function AppLayout({ allowedRoles }: AppLayoutProps) {
  const { loading } = useAuth();
  const user = useAuthStore((s) => s.user);
  const collapsed = useSidebarStore((s) => s.collapsed);
  const fcmInitialized = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();

  // One live "my leads" / "my sold orders" listener for the whole session (sales members only) —
  // every sales page reads them from the store instead of each opening its own redundant
  // listener. See useMyLeads.ts / useMyOrders.ts.
  useMyLeadsSync();
  useMyOrdersSync();
  useStreakReminders(!!user && !user.externalCreator && ["tech_member", "tech_team_leader", "tech_admin"].includes(user.role));

  /*
    Push registration, once per mount (the ref), for the first signed-in user.

    ── Why services/fcm is fetched here rather than imported (2027-01-02) ───────────────────────
    It carries firebase/messaging (with the installations SDK under it), and importing it at the top of
    this file put that library on the first paint of every screen — before anyone had even answered
    the notification prompt. Nothing is drawn from it, so it now arrives just after the shell. The
    ref is set before the fetch, so it still runs once; the foreground listener is still removed on
    cleanup, and is not started at all when the cleanup came first.
  */
  useEffect(() => {
    if (user && !fcmInitialized.current) {
      fcmInitialized.current = true;
      const uid = user.uid;
      let cancelled = false;
      let unsub: (() => void) | null = null;
      import("@/services/fcm")
        .then(({ initFCM, onForegroundMessage }) => {
          initFCM(uid);
          if (!cancelled) unsub = onForegroundMessage();
        })
        .catch((err) => console.error("FCM init failed:", err));
      return () => {
        cancelled = true;
        unsub?.();
      };
    }
  }, [user?.uid]);

  // Hardware back button for Android
  useEffect(() => {
    if (!isNative()) return;
    const unsub = registerBackButton(() => {
      navigate(-1);
    });
    return unsub;
  }, [navigate]);
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close mobile sidebar whenever the route changes — the most reliable way to ensure
  // the drawer never stays open after a navigation, even if a touch/click handler misfires.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <Loader2 size={32} className="animate-spin text-primary" />
          <p className="text-muted-foreground text-sm font-body">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  // Another role's page sends a signed-in person to their OWN home, never the sign-in form: /login does not
  // redirect a live session, so it read as being signed out (audit D-08, 2026-10-19).
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={defaultRouteForUser(user)} replace />;
  }
  // External creators are confined to the ad-creation tool and their profile — any other route
  // (typed in, deep-linked, or bookmarked) sends them back to Create Ad.
  if (user.externalCreator && !EXTERNAL_CREATOR_ROUTES.includes(location.pathname)) {
    return <Navigate to="/tech/create" replace />;
  }
  // A page the Tech Admin switched off for this team leader (My Team → Menu, 2026-12-10) is closed by URL too.
  if (leaderPathBlocked(user, location.pathname, navPathsOf(user.role))) {
    return <Navigate to={defaultRouteForUser(user)} replace />;
  }

  return (
    <div className="h-full bg-background flex overflow-hidden">
      <Sidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
      <div
        className="flex-1 flex flex-col min-w-0 transition-all duration-200"
        style={{ marginLeft: isMobile ? 0 : collapsed ? 64 : 240 }}
      >
        <Topbar onMenuClick={() => setMobileOpen(true)} />
        <main className="flex-1 p-4 md:p-6 overflow-x-hidden overflow-y-auto">
          {/* Above the page, not inside it: a birthday belongs to the whole company, so it shows
              wherever someone happens to be working. External creators are not colleagues. */}
          {!user.externalCreator && (
            <ErrorBoundary fallback={null}>
              <Suspense fallback={null}>
                <BirthdayGreeting />
              </Suspense>
            </ErrorBoundary>
          )}
          {/*
            The page's own chunk loads HERE, not around the whole app.

            ── Why the boundary sits inside the shell ──────────────────────────────────────────
            It used to sit around <Routes> in App.tsx, which meant a suspending page replaced the
            ENTIRE tree — sidebar, topbar and all — with a full-screen spinner. Three things went
            wrong at once: the screen flashed on every navigation; the mobile drawer was torn out
            mid-animation instead of sliding shut; and AppLayout itself unmounted, taking the
            session-long "my leads" / "my orders" listeners with it and re-subscribing on every
            single page change — the exact free-tier read cost those listeners were moved here to
            avoid (see useMyLeads.ts).

            Inside the shell, only the content area waits. The chrome never blinks.
          */}
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
        <Suspense fallback={null}>
          {/* Each in a boundary of its own (2026-12-24): one that does not load must not take the check-in or a call with it.
              One Suspense for all: they appear together, so the check-in still comes before the popups that wait for it. */}
          <Overlay><VideoCallManager /></Overlay>
          {/* A Team Lead linked to their personal account checks in for it here (2026-12-23). */}
          {((user.role === "tech_member" && !user.externalCreator) || (user.role === "tech_team_leader" && !!user.personalUid)) && <Overlay><DailyCheckinPrompt /></Overlay>}
          {/* Daily Operations (2026-12-05): the morning plan, after the check-in; it decides who it is for. */}
          {(user.role === "tech_member" || user.role === "tech_team_leader") && !user.externalCreator && <Overlay><DailyOpsPrompt /></Overlay>}
          {/* Ads from earlier days still not marked complete (2026-12-23): once a day, after the check-in. */}
          {user.role === "tech_member" && !user.externalCreator && <Overlay><UnfinishedAdsPrompt /></Overlay>}
          {/* Asks employees once a day for whatever the company still needs from them, until it
              has it all. Decides for itself who it applies to — see utils/profileCompletion. */}
          <Overlay><ProfileCompletionPrompt /></Overlay>
          <Overlay><MandatoryAgreementGate /></Overlay>
          <Overlay><UpdatePopup /></Overlay>
          {/* The last three days before a social-media month's renewal date: a countdown and the
              month's work report for the salesperson who sold it, once a day. */}
          {user.role === "sales_member" && <Overlay><SmmRenewalPopup /></Overlay>}
          {/* 11 AM and 5 PM: everybody on a social-media month's team updates their posts (2026-10-05).
              It decides for itself who holds a seat — see utils/smmStatusCheck. */}
          {user.role.startsWith("tech_") && !user.externalCreator && <Overlay><SmmStatusCheckPopup /></Overlay>}
        </Suspense>
      </div>
    </div>
  );
}
