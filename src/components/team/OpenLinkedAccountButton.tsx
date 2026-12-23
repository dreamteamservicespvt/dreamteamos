/** "Open my account" / "Open Team Lead login": one tap to the person's other login, no password (2026-12-23). */
import { useState } from "react";
import { ArrowLeftRight, Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/hooks/use-toast";
import { openLinkedAccount } from "@/services/linkedAccount";

/** The other login of the signed-in person, or null when nothing is linked. */
export function otherLoginLabel(user: { role?: string; personalUid?: string; leadUid?: string } | null | undefined): string | null {
  if (user?.role === "tech_team_leader" && user.personalUid) return "Open my account";
  if (user?.role === "tech_member" && user.leadUid) return "Open Team Lead login";
  return null;
}

export default function OpenLinkedAccountButton({ className, iconOnly = false }: { className: string; iconOnly?: boolean }) {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const label = otherLoginLabel(user);
  if (!user || !label) return null;

  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await openLinkedAccount(user.uid);
    } catch (err) {
      setBusy(false);
      toast({ title: "Could not open it", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
    }
  };

  return (
    <button type="button" onClick={open} disabled={busy} title={label} aria-label={label} data-test="open-linked-account" className={className}>
      {busy ? <Loader2 size={16} className="shrink-0 animate-spin" /> : <ArrowLeftRight size={16} className="shrink-0" />}
      {!iconOnly && <span className="truncate">{busy ? "Opening…" : label}</span>}
    </button>
  );
}
