/**
 * My Team → Link personal account (owner, 2026-12-23).
 *
 * A member who became a Team Lead got a second login, and had to open the first one every day only to check in. Linked,
 * the Team Lead login checks in, checks out and applies for leave for the personal account, and each login opens the
 * other without a password. Only the Tech Admin links; the server does it (`api/staff-account`).
 */
import { useMemo, useState } from "react";
import { Check, Link2, Loader2, Search, X } from "lucide-react";
import MemberAvatar from "@/components/MemberAvatar";
import { useToast } from "@/hooks/use-toast";
import { linkAccounts, unlinkAccounts } from "@/services/linkedAccount";
import { linkCandidates, samePersonScore } from "@/utils/linkedAccounts";
import { formatPhoneDisplay } from "@/utils/phone";
import type { AppUser } from "@/types";

export default function LinkAccountModal({ leader, team, onClose }: { leader: AppUser; team: AppUser[]; onClose: () => void }) {
  const { toast } = useToast();
  const candidates = useMemo(() => linkCandidates(leader, team), [leader, team]);
  const [picked, setPicked] = useState(() => (candidates[0] && samePersonScore(leader, candidates[0]) > 0 ? candidates[0].uid : ""));
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [askUnlink, setAskUnlink] = useState(false);

  const linked = leader.personalUid ? team.find((m) => m.uid === leader.personalUid) : undefined;
  const shown = candidates.filter((m) => `${m.name} ${m.phone || ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const pickedPerson = candidates.find((m) => m.uid === picked);

  const run = async (work: () => Promise<unknown>, title: string, description: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      toast({ title, description });
      onClose();
    } catch (err) {
      setBusy(false);
      toast({ title: "Not saved", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
    }
  };

  return (
    <div className="fixed inset-0 !mt-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={busy ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-label="Link personal account" data-test="link-account-modal" onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-md flex-col rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-semibold"><Link2 size={16} className="shrink-0 text-primary" /> <span className="truncate">{leader.name}</span></h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {leader.personalUid ? "Personal account linked" : "Which personal account is the same person?"}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"><X size={16} /></button>
        </div>

        {leader.personalUid ? (
          <div className="space-y-4 px-5 py-4">
            <div className="flex items-center gap-3 rounded-lg border border-border p-3">
              <MemberAvatar name={linked?.name || "?"} avatar={linked?.avatar} size={36} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{linked?.name || "This account is no longer in the team"}</p>
                <p className="truncate text-xs text-muted-foreground">{linked?.phone ? formatPhoneDisplay(linked.phone) : linked ? "Tech Member" : "Unlink it to choose another"}</p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {askUnlink
                ? "After this, they check in from the personal login again. Attendance already recorded stays."
                : "Check-in, check-out and leave from the Team Lead login are saved to this account."}
            </p>
            <div className="flex justify-end gap-2">
              {askUnlink && <button type="button" onClick={() => setAskUnlink(false)} disabled={busy} className="h-10 rounded-lg border border-border px-4 text-sm hover:bg-accent">Keep linked</button>}
              <button type="button" disabled={busy} data-test="unlink-account"
                onClick={() => (askUnlink ? run(() => unlinkAccounts(leader.uid), "Unlinked", `${leader.name} is no longer linked.`) : setAskUnlink(true))}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-destructive/40 px-4 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-60">
                {busy && <Loader2 size={14} className="animate-spin" />} {askUnlink ? "Yes, unlink" : "Unlink"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="px-5 pt-3">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or phone" aria-label="Search members"
                  className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-base outline-none focus:border-primary sm:text-sm" />
              </div>
            </div>
            <div role="radiogroup" aria-label="Personal account" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-5 py-3">
              {shown.map((m) => (
                <button key={m.uid} type="button" role="radio" aria-checked={picked === m.uid} onClick={() => setPicked(m.uid)} data-test={`link-pick-${m.uid}`}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${picked === m.uid ? "border-primary bg-primary/10" : "border-transparent hover:bg-accent"}`}>
                  <MemberAvatar name={m.name} avatar={m.avatar} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{m.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[m.phone ? formatPhoneDisplay(m.phone) : "", samePersonScore(leader, m) >= 100 ? "same phone number" : ""].filter(Boolean).join(" · ") || "Tech Member"}
                    </span>
                  </span>
                  {picked === m.uid && <Check size={16} className="shrink-0 text-primary" />}
                </button>
              ))}
              {!shown.length && <p className="py-6 text-center text-sm text-muted-foreground">No member to link.</p>}
            </div>
            <div className="border-t border-border px-5 py-3">
              <button type="button" disabled={busy || !pickedPerson} data-test="link-account-save"
                onClick={() => pickedPerson && run(() => linkAccounts(leader.uid, pickedPerson.uid), "Linked", `${leader.name} now checks in for ${pickedPerson.name} from the Team Lead login.`)}
                className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
                {busy && <Loader2 size={14} className="shrink-0 animate-spin" />}
                <span className="truncate">{pickedPerson ? `Link to ${pickedPerson.name}` : "Choose an account"}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
