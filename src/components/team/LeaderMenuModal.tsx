/**
 * The Tech Admin's menu switches for one Tech Team Leader (owner, 2026-12-10) — My Team → Menu.
 *
 * One switch per menu item (My Profile is always on). Saving writes `users.menuAccess` (utils/leaderMenu); the
 * leader's menu changes live (their own user document is listened to) and a switched-off page refuses its URL.
 * A leader created before the switch has no list = the whole menu, so every switch starts ON for them.
 */
import { useState } from "react";
import { doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { Loader2, X, LayoutGrid } from "lucide-react";
import { db } from "@/services/firebase";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { leaderSwitchableItems } from "@/utils/roleHelpers";
import { LEADER_DEFAULT_MENU, LEADER_PAY_TOKEN } from "@/utils/leaderMenu";
import type { AppUser } from "@/types";

const ATTENDANCE = "/team-leader/attendance";

const NEEDS_FULL_TIME = new Set(["/daily-ops", "/ai-influencers"]);

export default function LeaderMenuModal({ member, onClose, onSaved }: {
  member: AppUser;
  onClose: () => void;
  onSaved: (menuAccess: string[]) => void;
}) {
  const { toast } = useToast();
  const items = leaderSwitchableItems();
  const [on, setOn] = useState<Set<string>>(
    () => new Set(Array.isArray(member.menuAccess) ? member.menuAccess : items.map((i) => i.path as string)),
  );
  // Attendance's second choice (owner, 2026-12-16): Full (with salary) or Only attendance. A leader with no list saw
  // the salary before, so they start on Full; a switched leader is on Full only if the pay token is in their list.
  const [withPay, setWithPay] = useState<boolean>(
    () => !Array.isArray(member.menuAccess) || member.menuAccess.includes(LEADER_PAY_TOKEN),
  );
  const [saving, setSaving] = useState(false);

  const toggle = (path: string, value: boolean) =>
    setOn((prev) => { const next = new Set(prev); if (value) next.add(path); else next.delete(path); return next; });

  const save = async () => {
    setSaving(true);
    // Menu order, so the stored list reads the way the menu does.
    const menuAccess = items.map((i) => i.path as string).filter((p) => on.has(p));
    if (on.has(ATTENDANCE) && withPay) menuAccess.push(LEADER_PAY_TOKEN);
    try {
      await updateDoc(doc(db, "users", member.uid), { menuAccess, updatedAt: serverTimestamp() });
      onSaved(menuAccess);
      toast({ title: "Menu saved", description: `${member.name} now sees ${menuAccess.filter((p) => p !== LEADER_PAY_TOKEN).length} of ${items.length} items (+ My Profile).` });
      onClose();
    } catch {
      toast({ title: "Error", description: "Failed to save the menu.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()} data-test="leader-menu-modal">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-semibold flex items-center gap-2"><LayoutGrid size={16} className="text-primary" /> Menu for {member.name}</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Switch on what this team leader may see. My Profile is always on.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 shrink-0 rounded-md inline-flex items-center justify-center hover:bg-accent"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-1">
          {items.map((i) => {
            const path = i.path as string;
            const Icon = i.icon;
            return (
              <div key={path}>
              {/* A div, not a <label> around the switch: the label re-clicked the switch, so a tap toggled it twice. */}
              <div className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-accent/50">
                <Icon size={16} className="text-muted-foreground shrink-0" />
                <label htmlFor={`menu-${path}`} className="flex-1 min-w-0 cursor-pointer">
                  <span className="block text-sm">{i.title}</span>
                  {NEEDS_FULL_TIME.has(path) && <span className="block text-[11px] text-muted-foreground">Shows only for full-time, on-site</span>}
                  {i.requiresInvoiceSwitch && <span className="block text-[11px] text-muted-foreground">Also needs Settings → Invoice Builder switch</span>}
                </label>
                <Switch id={`menu-${path}`} checked={on.has(path)} onCheckedChange={(v) => toggle(path, v)} data-test={`menu-switch-${path}`} />
              </div>
              {path === ATTENDANCE && on.has(ATTENDANCE) && (
                <div className="ml-9 mr-2 mb-1 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Attendance view">
                  {([[false, "Only attendance"], [true, "Full, with salary"]] as const).map(([v, label]) => (
                    <button key={label} type="button" role="radio" aria-checked={withPay === v} onClick={() => setWithPay(v)}
                      data-test={`attendance-view-${v ? "full" : "only"}`}
                      className={`min-h-8 rounded-md px-2 text-xs font-medium ${withPay === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
          <button onClick={() => { setOn(new Set(LEADER_DEFAULT_MENU)); setWithPay(false); }} className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline">
            Reset to starting 3
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="h-9 px-3.5 rounded-lg border border-border text-sm hover:bg-accent">Cancel</button>
            <button onClick={save} disabled={saving} data-test="leader-menu-save"
              className="h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60">
              {saving && <Loader2 size={14} className="animate-spin" />} Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
