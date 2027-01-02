/**
 * My Leads > Not converted (owner, 2027-01-02): the people who asked and did not buy, by campaign, to copy and write to again.
 * The rules are in utils/notConverted, the writes in services/notConverted.
 */
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { ArrowUpRight, Copy, Loader2, Plus, UserX } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { copyText } from "@/lib/clipboard";
import { addNotConverted, setLeadCampaign, type PasteOutcome, type PasteResult } from "@/services/notConverted";
import {
  NO_CAMPAIGN, PASTE_MAX, campaignChoices, campaignName, filterNotConverted, notConvertedText, readPastedLeads, type NotConvertedRow,
} from "@/utils/notConverted";
import { formatPhoneDisplay } from "@/utils/phone";
import type { Lead } from "@/types";

const SELECT = "h-10 min-w-0 px-3 rounded-lg bg-card border border-border text-foreground text-sm outline-none focus:border-primary";
const OTHER = "__other__";
const STEP = 20;
const day = (ms: number) => (ms ? format(ms, "d MMM yyyy") : "not known");
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Props {
  /** Every lead of this member: a number sold on any of them is not on the list. */
  leads: Lead[];
  rows: NotConvertedRow[];
  user: { uid: string; name: string };
  onOpenLead: (phone: string) => void;
  /** The page's own search bar, so every tab looks the same. */
  renderBar: (value: string, set: (v: string) => void, selects: ReactNode) => ReactNode;
}

export default function NotConverted({ leads, rows, user, onOpenLead, renderBar }: Props) {
  const { toast } = useToast();
  const [campaign, setCampaign] = useState("all");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(STEP);
  const [adding, setAdding] = useState(false);
  const query = useDeferredValue(search);
  const choices = useMemo(() => campaignChoices(leads, Date.now()), [leads]);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of rows) for (const name of r.campaigns.length ? r.campaigns : [NO_CAMPAIGN]) c.set(name, (c.get(name) ?? 0) + 1);
    return c;
  }, [rows]);
  const list = useMemo(() => filterNotConverted(rows, campaign, query), [rows, campaign, query]);
  useEffect(() => { setShown(STEP); }, [campaign, query]);

  const copy = async () => {
    const ok = await copyText(notConvertedText(list, campaign));
    toast(ok ? { title: `${count(list.length, "number")} copied` } : { title: "Not copied", description: "Your phone did not allow it. Try again.", variant: "destructive" });
  };
  const change = async (row: NotConvertedRow, to: string) => {
    try { await setLeadCampaign(row.lead, row.campaigns[row.campaigns.length - 1] ?? null, to); }
    catch { toast({ title: "Not saved", description: "The campaign was not changed. Try again.", variant: "destructive" }); }
  };

  return (
    <div className="space-y-4" data-test="not-converted">
      {renderBar(search, setSearch, (
        <select value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign" data-test="nc-campaign" className={`${SELECT} flex-1 sm:flex-none`}>
          <option value="all">All campaigns ({rows.length})</option>
          {[...counts].filter(([name]) => name !== NO_CAMPAIGN).map(([name, n]) => <option key={name} value={name}>{name} ({n})</option>)}
          {counts.has(NO_CAMPAIGN) && <option value={NO_CAMPAIGN}>{NO_CAMPAIGN} ({counts.get(NO_CAMPAIGN)})</option>}
        </select>
      ))}
      <div className="flex gap-2">
        <button type="button" data-test="nc-add" onClick={() => setAdding(true)} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-accent sm:flex-none">
          <Plus size={15} /> Add many
        </button>
        <button type="button" data-test="nc-copy" disabled={!list.length} onClick={() => void copy()} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40 sm:flex-none">
          <Copy size={15} /> Copy list ({list.length})
        </button>
      </div>

      {list.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <UserX size={32} className="mx-auto mb-2 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground">
            {rows.length ? "No one here for these filters." : "Leads marked Not Answered, Call Later or Not Interested come here. You can also paste a list with Add many."}
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.slice(0, shown).map((r) => {
            const current = r.campaigns[r.campaigns.length - 1] ?? "";
            const earlier = r.campaigns.slice(0, -1);
            return (
              <li key={r.lead.id} data-test="nc-row" className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{r.name || formatPhoneDisplay(r.phone)}</p>
                    {r.name && <p className="mt-0.5 font-mono text-xs text-muted-foreground">{formatPhoneDisplay(r.phone)}</p>}
                  </div>
                  <button type="button" onClick={() => onOpenLead(r.phone)} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-primary hover:bg-primary/10">
                    Open <ArrowUpRight size={14} />
                  </button>
                </div>
                <p className="line-clamp-3 break-words text-sm text-foreground">{r.what || r.status}</p>
                <p className="text-xs text-muted-foreground">{r.what ? `${r.status} · ` : ""}Came {day(r.cameMs)} · Last contact {day(r.contactMs)}</p>
                <div className="mt-auto">
                  <select value={current} onChange={(e) => void change(r, e.target.value)} aria-label={`Campaign of ${r.name || r.phone}`} className={`${SELECT} h-9 w-full text-xs`}>
                    <option value="">{NO_CAMPAIGN}</option>
                    {choices.filter((c) => !earlier.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  {earlier.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Also {earlier.join(", ")}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + STEP)} className="h-10 w-full rounded-xl border border-border bg-card text-sm font-medium text-foreground hover:bg-accent">
          Show {Math.min(STEP, list.length - shown)} more ({list.length - shown} remaining)
        </button>
      )}
      {adding && <AddMany leads={leads} choices={choices} user={user} start={campaign === "all" || campaign === NO_CAMPAIGN ? "" : campaign} onClose={() => setAdding(false)} />}
    </div>
  );
}

const RESULT: [PasteOutcome, string][] = [
  ["sold", "Already bought, skipped"], ["taken", "With another member, skipped"], ["failed", "Not saved, try these again"],
];

function AddMany({ leads, choices, user, start, onClose }: { leads: Lead[]; choices: string[]; user: Props["user"]; start: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(start);
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState<number | null>(null);
  const [result, setResult] = useState<PasteResult[] | null>(null);
  const read = useMemo(() => readPastedLeads(text), [text]);
  const campaign = picked === OTHER ? campaignName(typed) : picked;
  const tooMany = read.leads.length > PASTE_MAX;
  const busy = done !== null;

  const save = async () => {
    setDone(0);
    const out = await addNotConverted(user, read.leads, campaign, leads, setDone);
    setResult(out);
    setDone(null);
    // What was not saved, or not read, stays in the box.
    setText([...out.filter((r) => r.outcome === "failed").map((r) => r.lead.line), ...read.bad].join("\n"));
  };
  const of = (o: PasteOutcome) => (result ?? []).filter((r) => r.outcome === o);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent data-test="nc-add-box" className="flex max-h-[92dvh] w-[calc(100vw-24px)] max-w-lg flex-col gap-0 overflow-y-auto rounded-2xl border-border bg-card p-5">
        <DialogTitle className="pr-8 font-display text-lg font-bold text-foreground">{result ? "Done" : "Add many"}</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {result ? `${campaign}: ${of("added").length} added, ${of("updated").length} already in your leads and updated.` : "One person on a line: number, name, what happened."}
        </DialogDescription>

        {result ? (
          <div className="mt-4 space-y-4" data-test="nc-result">
            {RESULT.map(([outcome, title]) => of(outcome).length > 0 && (
              <section key={outcome} data-test={`nc-result-${outcome}`}>
                <h4 className="text-sm font-semibold text-foreground">{title} ({of(outcome).length})</h4>
                <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-sm text-muted-foreground">
                  {of(outcome).map((r) => <li key={r.lead.phone} className="break-words">{[formatPhoneDisplay(`+${r.lead.phone}`), r.lead.name, r.who && `with ${r.who}`].filter(Boolean).join(" · ")}</li>)}
                </ul>
              </section>
            ))}
            <div className="flex gap-2">
              {text && <button type="button" onClick={() => setResult(null)} className="h-11 flex-1 rounded-lg border border-border text-sm font-medium text-foreground hover:bg-accent">See what is left</button>}
              <button type="button" data-test="nc-close" onClick={onClose} className="h-11 flex-1 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">Close</button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="block text-sm font-medium text-foreground">Campaign
              <select value={picked} disabled={busy} onChange={(e) => setPicked(e.target.value)} data-test="nc-add-campaign" className={`${SELECT} mt-1 h-11 w-full bg-background`}>
                <option value="">Choose one</option>
                {choices.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value={OTHER}>Another one…</option>
              </select>
            </label>
            {picked === OTHER && (
              <input value={typed} disabled={busy} onChange={(e) => setTyped(e.target.value)} maxLength={60} placeholder="Ugadi 2027" aria-label="Campaign name" data-test="nc-add-typed"
                className="h-11 w-full rounded-lg border border-border bg-background px-3 text-base text-foreground outline-none focus:border-primary sm:text-sm" />
            )}
            <label className="block text-sm font-medium text-foreground">List
              <textarea value={text} disabled={busy} onChange={(e) => setText(e.target.value)} rows={8} data-test="nc-paste"
                placeholder={"9876543210, Ravi Tiles, asked price, no reply\n9876543211, , call later"}
                className="mt-1 w-full resize-y rounded-lg border border-border bg-background p-3 text-base font-normal text-foreground outline-none focus:border-primary sm:text-sm" />
            </label>
            {(read.leads.length > 0 || read.bad.length > 0) && (
              <div role="status" data-test="nc-read" className="text-sm text-muted-foreground">
                <p>{count(read.leads.length, "number")} ready{read.repeated ? `, ${read.repeated} written twice` : ""}.{tooMany ? ` Add ${PASTE_MAX} at a time.` : ""}</p>
                {read.bad.length > 0 && (
                  <div className="mt-1 text-destructive">
                    <p>{count(read.bad.length, "line")} without a correct mobile number, not added:</p>
                    <ul className="max-h-24 overflow-y-auto">{read.bad.slice(0, 50).map((b, i) => <li key={i} className="truncate">{b}</li>)}</ul>
                  </div>
                )}
              </div>
            )}
            <button type="button" data-test="nc-save" disabled={busy || !campaign || !read.leads.length || tooMany} onClick={() => void save()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
              {busy ? <><Loader2 size={15} className="animate-spin" /> {done} of {read.leads.length}</> : !campaign && read.leads.length ? "Choose a campaign first" : `Add ${read.leads.length || ""} to the list`}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
