import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { ArrowLeft, Loader2, MessageCircle, Phone } from "lucide-react";
import MemberAvatar from "@/components/MemberAvatar";
import MemberStatistics from "@/components/team/MemberStatistics";
import { db } from "@/services/firebase";
import { watchEmployeeProfile } from "@/services/hr";
import { useAuthStore } from "@/store/authStore";
import { leaderMenuAllows } from "@/utils/leaderMenu";
import { departmentOfRole } from "@/utils/hrPolicy";
import { getCallUrl, getWhatsAppUrl } from "@/utils/phone";
import { getRoleColor, getRoleLabel } from "@/utils/roleHelpers";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";

/**
 * One person's statistics for the two logins that have no member record page of their own (2026-12-29): the main admin
 * (everybody) and a team leader (the tech members of their own team, no ₹). The tech and sales admin see the same
 * component as the first tab of the full record, `MemberProfileDetail`.
 */
export default function MemberStatsPage() {
  const { memberId = "" } = useParams<{ memberId: string }>();
  const navigate = useNavigate();
  const viewer = useAuthStore((s) => s.user);
  const [read, setRead] = useState<{ uid: string; member: AppUser | null; failed?: boolean } | null>(null);
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const isLeader = viewer?.role === "tech_team_leader";
  // A menu item the tech admin switched off for this leader stays closed here too (leaderMenu; everybody else: on).
  const parts = {
    work: leaderMenuAllows(viewer, "/team-leader/work-assign"),
    attendance: leaderMenuAllows(viewer, "/team-leader/attendance"),
  };
  const home = isLeader ? "/team-leader/work-assign" : "/main-admin/team";

  useEffect(() => {
    if (!memberId) return;
    return onSnapshot(
      doc(db, "users", memberId),
      (snap) => setRead({ uid: memberId, member: snap.exists() ? ({ ...snap.data(), uid: snap.id } as AppUser) : null }),
      () => setRead({ uid: memberId, member: null, failed: true }),
    );
  }, [memberId]);

  const current = read?.uid === memberId ? read : null;
  const found = current?.member ?? null;
  const member = found && (!isLeader || (found.role === "tech_member" && !!found.createdBy && found.createdBy === viewer?.createdBy)) ? found : null;
  const role = member?.role;

  useEffect(() => {
    setProfile(null);
    if (!role) return;
    return watchEmployeeProfile(memberId, departmentOfRole(role) || "tech", (p) => setProfile(p));
  }, [memberId, role]);

  if (!current) {
    return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="animate-spin text-primary" size={28} /></div>;
  }
  if (!member) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-sm text-muted-foreground">
          {current.failed ? "This person could not be read. Check the connection and try again."
            : found ? "This person is not in your team." : "This person no longer exists."}
        </p>
        <button onClick={() => navigate(home)} className="mt-3 h-9 px-3 text-sm font-medium text-primary hover:underline">Back to the team</button>
      </div>
    );
  }

  const details = [profile?.designation, member.employeeId].filter(Boolean).join(" · ");
  return (
    <div className="space-y-4 md:space-y-5" data-test="member-stats-page">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(home))} aria-label="Back"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-accent hover:text-foreground">
          <ArrowLeft size={16} />
        </button>
        <MemberAvatar name={member.name} avatar={member.avatar || profile?.photoUrl} size={48} viewable />
        <div className="min-w-0 flex-1">
          <h1 className="break-words font-display text-xl font-bold text-foreground md:text-2xl">{member.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${getRoleColor(member.role)}`}>{getRoleLabel(member.role)}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${member.isActive !== false ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
              {member.isActive !== false ? "Active" : "Inactive"}
            </span>
            {details && <span className="text-xs text-muted-foreground">{details}</span>}
          </div>
        </div>
        {member.phone && (
          <div className="flex gap-2">
            <a href={getCallUrl(member.phone)} title="Call" className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-success hover:bg-success/10"><Phone size={15} /></a>
            <a href={getWhatsAppUrl(member.phone)} target="_blank" rel="noopener noreferrer" title="WhatsApp" className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-success hover:bg-success/10"><MessageCircle size={15} /></a>
          </div>
        )}
      </div>
      <MemberStatistics key={member.uid} member={member} profile={profile} showMoney={!isLeader} parts={parts} />
    </div>
  );
}
