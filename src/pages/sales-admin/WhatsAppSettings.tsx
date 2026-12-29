/** The sales admin gives each member a WhatsApp number, messages and a video (owner, 2026-12-26). */
import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { formatPhoneDisplay } from "@/utils/phone";
import { fillWaBody, waLimitText, waTemplateLabel, waValues } from "@/utils/waOffers";
import { WaBubble } from "@/components/sales/whatsapp/WaParts";
import "@/components/sales/whatsapp/wa.css";
import { loadWaTeam, saveWaMember, type WaMember, type WaTeam } from "@/services/whatsappOffers";

const field = "mt-1 h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground";

function MemberCard({ member, templates, onSaved }: { member: WaMember; templates: WaTeam["templates"]; onSaved: () => void }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState(member);
  const [busy, setBusy] = useState(false);
  const [seeing, setSeeing] = useState<string | null>(null);
  useEffect(() => setDraft(member), [member]);
  const changed = JSON.stringify(draft) !== JSON.stringify(member);
  const save = async () => {
    setBusy(true);
    try {
      await saveWaMember(draft);
      toast({ title: `Saved for ${member.name}` });
      onSaved();
    } catch (e) {
      toast({ title: "Not saved", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section data-test="wa-member" className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4">
      <h2 className="truncate text-base font-semibold text-foreground">{member.name}</h2>
      <label className="block text-sm font-medium text-foreground">WhatsApp number
        <input data-test="wa-number" inputMode="tel" value={draft.whatsapp} onChange={(e) => setDraft({ ...draft, whatsapp: e.target.value })} placeholder="98765 43210" className={field} />
      </label>
      {member.whatsapp && <p className="text-xs text-muted-foreground">Clients are asked to message {member.whatsapp}.</p>}
      <label className="block text-sm font-medium text-foreground">Video link
        <input inputMode="url" value={draft.mediaUrl} onChange={(e) => setDraft({ ...draft, mediaUrl: e.target.value })} placeholder="https://… .mp4, up to 16 MB" className={field} />
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-foreground">Messages</legend>
        {templates.length === 0 && <p className="mt-1 text-sm text-muted-foreground">No approved message yet. Samples are shown until then.</p>}
        {templates.map((t) => (
          <div key={t.name}>
            <div className="flex min-h-11 items-center gap-2.5 text-sm text-foreground">
              <label className="flex min-w-0 flex-1 items-center gap-2.5">
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={draft.templates.includes(t.name)}
                  onChange={(e) => setDraft({ ...draft, templates: e.target.checked ? [...draft.templates, t.name] : draft.templates.filter((n) => n !== t.name) })} />
                <span className="min-w-0 flex-1 break-words">{waTemplateLabel(t.name)}</span>
              </label>
              {t.status !== "APPROVED" && <span className="text-xs text-muted-foreground">{t.status === "REJECTED" ? "Refused by WhatsApp" : "Waiting for WhatsApp"}</span>}
              <button type="button" data-test="wa-see" aria-expanded={seeing === t.name} onClick={() => setSeeing(seeing === t.name ? null : t.name)}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-primary hover:bg-muted">
                {seeing === t.name ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{seeing === t.name ? "Hide" : "Preview"}
              </button>
            </div>
            {seeing === t.name && (
              <div data-test="wa-admin-preview" className="wa wa-wall mb-2 rounded-xl px-4 py-3">
                <WaBubble out text={fillWaBody(t.body, waValues("Client name", member.name, draft.whatsapp))} template={t} mediaUrl={draft.mediaUrl} />
              </div>
            )}
          </div>
        ))}
      </fieldset>
      <button type="button" data-test="wa-save" disabled={!changed || busy} onClick={save} className="h-11 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-40">{busy ? "Saving…" : "Save"}</button>
    </section>
  );
}

export default function WhatsAppSettings() {
  const [team, setTeam] = useState<WaTeam | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(() => {
    setProblem("");
    loadWaTeam()
      .then((t) => setTeam({ ...t, members: t.members.map((m) => ({ ...m, whatsapp: m.whatsapp && formatPhoneDisplay(m.whatsapp) })) }))
      .catch((e) => setProblem(e.message));
  }, []);
  useEffect(load, [load]);
  if (problem && !team) return <div className="py-16 text-center"><p className="text-sm text-muted-foreground">{problem}</p><button type="button" onClick={load} className="mt-3 h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button></div>;
  if (!team) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-foreground md:text-2xl">WhatsApp offers</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Each member sends their own message to their own clients.</p>
      </div>
      {!team.live && <p className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm text-foreground"><Lock className="h-4 w-4 shrink-0" />Practice mode. No message goes to any client.</p>}
      <p className="text-sm text-muted-foreground">
        {team.connected ? `WhatsApp is connected. Number quality: ${team.quality === "GREEN" ? "good" : team.quality.toLowerCase() || "not known"}. ${team.sentToday >= team.dailyCap ? waLimitText(team.dailyCap, Date.now()) : `Sent today: ${team.sentToday} of ${team.dailyCap}. The count starts again at 12:00 am.`}` : "WhatsApp is not connected yet."}
      </p>
      {team.members.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No sales members in your team.</p> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{team.members.map((m) => <MemberCard key={m.uid} member={m} templates={team.templates} onSaved={load} />)}</div>
      )}
    </div>
  );
}
