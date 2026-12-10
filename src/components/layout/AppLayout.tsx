import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { Outlet, Navigate, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useAuthStore } from "@/store/authStore";
import { useSidebarStore } from "@/store/sidebarStore";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { Loader2 } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { initFCM, onForegroundMessage } from "@/services/fcm";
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
const ProfileCompletionPrompt = lazy(() => import("@/components/profile/ProfileCompletionPrompt"));
const MandatoryAgreementGate = lazy(() => import("@/components/agreement/MandatoryAgreementGate"));
const UpdatePopup = lazy(() => import("@/components/layout/UpdatePopup"));
const BirthdayGreeting = lazy(() => import("@/components/BirthdayGreeting"));
const SmmRenewalPopup = lazy(() => import("@/components/smm/SmmRenewalPopup"));
const SmmStatusCheckPopup = lazy(() => import("@/components/smm/SmmStatusCheckPopup"));
const SmmAlertHost = lazy(() => import("@/components/smm/alerts/SmmAlertHost"));
import { UnlessCoveredByDelivery } from "@/components/smm/alerts/DeliveryCoverage";
/** The six Social Media roles SMM Delivery Control can alert (the same as the `/smm` route's). */
const SMM_ALERT_ROLES: string[] = ["main_admin", "tech_admin", "sales_admin", "tech_member", "sales_member", "tech_team_leader"];
import { registerBackButton } from "@/services/capacitor-plugins";
import { isNative } from "@/utils/platform";
import { EXTERNAL_CREATOR_ROUTES, defaultRouteForUser, navPathsOf } from "@/utils/roleHelpers";
import { leaderPathBlocked } from "@/utils/leaderMenu";
import { useMyLeadsSync } from "@/hooks/useMyLeads";
import { useMyOrdersSync } from "@/hooks/useMyOrders";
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

  useEffect(() => {
    if (user && !fcmInitialized.current) {
      fcmInitialized.current = true;
      initFCM(user.uid);
      const unsub = onForegroundMessage();
      return () => unsub();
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
        {/* SMM Delivery Control's red alert bar lands here (a portal from SmmAlertHost, 2026-10-15) — in the flow, under
            the Topbar, so it pushes the page down instead of covering the menu, the bell or the page's title. Empty =
            nothing. */}
        <div id="smm-alert-bar-slot" />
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
          <ErrorBoundary>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <VideoCallManager />
            {user.role === "tech_member" && !user.externalCreator && <DailyCheckinPrompt />}
            {/* Daily Operations (2026-12-05): the morning plan, after the check-in; it decides who it is for. */}
            {(user.role === "tech_member" || user.role === "tech_team_leader") && !user.externalCreator && <DailyOpsPrompt />}
            {/* Asks employees once a day for whatever the company still needs from them, until it
                has it all. Decides for itself who it applies to — see utils/profileCompletion. */}
            <ProfileCompletionPrompt />
            <MandatoryAgreementGate />
            <UpdatePopup />
            {/* The last three days before a social-media month's renewal date: a countdown and the
                month's work report for the salesperson who sold it, once a day. */}
            {user.role === "sales_member" && <SmmRenewalPopup />}
            {/* 11 AM and 5 PM: everybody on a social-media month's team updates their posts (2026-10-05).
                It decides for itself who holds a seat — see utils/smmStatusCheck. */}
            {/* …except for the people SMM Delivery Control covers (Live, 2026-10-15): its alerts replace it. */}
            {user.role.startsWith("tech_") && !user.externalCreator && <UnlessCoveredByDelivery><SmmStatusCheckPopup /></UnlessCoveredByDelivery>}
          </Suspense>
        </ErrorBoundary>
        {/* SMM Delivery Control's urgent alerts (2026-10-15, phase 4) — its own boundary: a fault in it never
            touches the popups above, and it renders nothing unless Delivery Control is Live for this person. */}
        {SMM_ALERT_ROLES.includes(user.role) && !user.externalCreator && (
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <SmmAlertHost />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
}
