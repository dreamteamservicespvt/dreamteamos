import { useState } from "react";
import ProfilePromptToggle from "@/components/team/ProfilePromptToggle";
import { syncPublicBadge } from "@/services/publicBadge";
import { CARD_NOT_UPDATED } from "@/services/publicIdCard";
import { savePayTerms } from "@/services/payroll";
import { useAuthStore } from "@/store/authStore";
import { normalizePhone, formatPhoneDisplay } from "@/utils/phone";
import type { AppUser } from "@/types";
import { X, Loader2, Save } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/utils/formatters";
import { dailyTargetOf, daysInPayCycle, monthlyTargetFor } from "@/utils/salesTargets";
import { applyFromChoices } from "@/utils/payTerms";
import { currentPayMonth } from "@/utils/payrollEngine";

interface EditMemberModalProps {
  member: AppUser;
  onClose: () => void;
  onUpdated: (updated: AppUser) => void;
  variant: "sales" | "tech";
}

export default function EditMemberModal({ member, onClose, onUpdated, variant }: EditMemberModalProps) {
  const { toast } = useToast();
  const [name, setName] = useState(member.name);
  const [phone, setPhone] = useState(member.phone || "");
  const [salary, setSalary] = useState(member.salary || 0);
  // The one target that is set. Monthly is derived from it — see utils/salesTargets. Seeded
  // through `dailyTargetOf` so a record written before the simplification opens on the daily
  // figure its stored monthly one implied, rather than on a blank.
  const [dailyTarget, setDailyTarget] = useState(dailyTargetOf(member));
  const [earningsOption, setEarningsOption] = useState<"stipend_plus_5" | "incentive_10" | "">(
    member.earningsOption || ""
  );
  const [driveUrl, setDriveUrl] = useState(member.googleDriveBaseUrl || "");
  /** The number this seller works on — where a delivered client's next enquiry is sent. */
  const [businessWhatsapp, setBusinessWhatsapp] = useState(member.businessWhatsapp || "");
  const [askDetails, setAskDetails] = useState(member.profilePromptEnabled !== false);
  const [saving, setSaving] = useState(false);
  const actor = useAuthStore((s) => s.user);

  /*
    ── Applies from pay period (2026-10-15) ──
    A new salary, target or plan used to overwrite the one value every period read: a raise saved on 1 Oct
    re-priced unpaid September in full and flagged the paid August row "Now ₹18,000 … undo and pay again".
    The change now says which pay period it starts in — the one running now unless the admin picks another —
    and earlier periods keep what applied to them (utils/payTerms).
  */
  const runningPeriod = currentPayMonth();
  const [applyFrom, setApplyFrom] = useState(runningPeriod);
  const payTermsChanged = salary !== (member.salary || 0)
    || (variant === "sales" && (dailyTarget !== dailyTargetOf(member)
      || (!!earningsOption && earningsOption !== (member.earningsOption || ""))));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast({ title: "Error", description: "Name is required.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const normalizedPhone = phone.trim() ? normalizePhone(phone.trim()) : "";
      const other: Record<string, unknown> = {
        name: name.trim(),
        phone: normalizedPhone,
      };
      // Only written when it changed, so saving an unrelated edit never touches it.
      if (askDetails !== (member.profilePromptEnabled !== false)) other.profilePromptEnabled = askDetails;

      if (variant === "sales") {
        other.businessWhatsapp = businessWhatsapp.trim() ? normalizePhone(businessWhatsapp.trim()) : null;
        // Cleared, not left behind: these are the two fields the app used to read three different
        // ways, and a stale value in either would keep contradicting the figure above.
        other.monthlyTarget = null;
        other.target = null;
      } else {
        other.googleDriveBaseUrl = driveUrl.trim() || null;
      }

      // Salary / target / plan through the one writer, with the period they apply from; the rest of the
      // form in the same write.
      const { change } = await savePayTerms(
        member.uid,
        {
          salary,
          ...(variant === "sales" ? { dailyTarget } : {}),
          ...(variant === "sales" && earningsOption ? { earningsOption } : {}),
        },
        applyFrom,
        { uid: actor?.uid || "", name: actor?.name },
        other,
      );
      // The name and employee number are printed on the ID card, so the public badge follows.
      const cardDone = await syncPublicBadge(member.uid);

      const updated: AppUser = {
        ...member,
        ...(other as Partial<AppUser>),
        salary,
        ...(variant === "sales" ? { dailyTarget, ...(earningsOption ? { earningsOption } : {}) } : {}),
        ...(change ? { payHistory: [...(member.payHistory || []), change] } : {}),
        phone: normalizedPhone,
        updatedAt: new Date(),
      };
      onUpdated(updated);
      onClose();
      toast(cardDone === false ? CARD_NOT_UPDATED : { title: "Updated", description: `${name.trim()} details saved.` });
    } catch {
      toast({ title: "Error", description: "Failed to update member.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-5">
          <h3 className="font-display font-bold text-lg text-foreground">Edit Member</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Full Name *</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} required
              className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Email</label>
            <input type="email" value={member.email} disabled
              className="w-full h-10 px-4 rounded-lg bg-muted border border-border text-muted-foreground text-sm outline-none cursor-not-allowed" />
            <p className="text-[10px] text-muted-foreground mt-0.5">Email cannot be changed</p>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Phone</label>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210"
              className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary" />
            <p className="text-[10px] text-muted-foreground mt-0.5">+91 will be added automatically</p>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Salary (₹)</label>
            <input type="number" min={0} value={salary || ""} onChange={(e) => setSalary(Number(e.target.value) || 0)}
              className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary font-mono" />
          </div>

          {variant === "sales" && (
            <>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Business WhatsApp number</label>
                <input type="tel" value={businessWhatsapp} onChange={(e) => setBusinessWhatsapp(e.target.value)}
                  placeholder="9876543210" data-test="business-whatsapp-input"
                  className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary" />
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  The number they sell on. When a delivered client asks about another ad, this is
                  where the enquiry lands — so it must be a number they actually watch.
                </p>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Daily Target (₹)</label>
                <input type="number" min={0} value={dailyTarget || ""} onChange={(e) => setDailyTarget(Number(e.target.value) || 0)}
                  data-test="daily-target-input"
                  className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary font-mono" />
                <p className="text-[10px] text-muted-foreground mt-1" data-test="derived-monthly-target">
                  Monthly target works out to{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {formatCurrency(monthlyTargetFor(dailyTarget))}
                  </span>{" "}
                  — the daily target across this {daysInPayCycle()}-day pay cycle.
                </p>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Earnings Option</label>
                <select
                  value={earningsOption}
                  onChange={(e) => setEarningsOption(e.target.value as "stipend_plus_5" | "incentive_10" | "")}
                  className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary"
                >
                  <option value="">Not Assigned</option>
                  <option value="stipend_plus_5">Option 1 — Salary (up to ₹5,000) + 5% Incentives</option>
                  <option value="incentive_10">Option 2 — 10% Direct Incentives</option>
                </select>
                <p className="text-[10px] text-muted-foreground mt-0.5">This controls which earnings plan the member is on</p>
              </div>
            </>
          )}

          {/* Only asked when the pay terms change: from which pay period they apply. */}
          {payTermsChanged && (
            <div data-test="pay-terms-from" className="rounded-lg border border-warning/40 bg-warning/5 p-3">
              <label className="text-xs font-medium text-foreground mb-1 block">
                {variant === "sales" ? "New salary / target / plan applies from pay period" : "New salary applies from pay period"}
              </label>
              <select value={applyFrom} onChange={(e) => setApplyFrom(e.target.value)} data-test="pay-terms-from-select"
                className="w-full h-10 px-3 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary">
                {applyFromChoices(runningPeriod).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <p className="text-[10px] text-muted-foreground mt-1">
                Earlier pay periods keep what applied to them. A period already paid stays as it was paid.
              </p>
            </div>
          )}

          {variant === "tech" && (
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Google Drive Base URL</label>
              <input type="url" value={driveUrl} onChange={(e) => setDriveUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/..."
                className="w-full h-10 px-4 rounded-lg bg-background border border-border text-foreground text-sm outline-none focus:border-primary placeholder:text-muted-foreground/40" />
            </div>
          )}

          <ProfilePromptToggle value={askDetails} onChange={setAskDetails} />

          <button type="submit" disabled={saving}
            className="w-full h-10 rounded-lg bg-primary text-primary-foreground font-display font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 mt-2">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </form>
      </div>
    </div>
  );
}
