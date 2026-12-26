/**
 * WhatsApp offers: one approved message to the clients this member sold to (owner, 2026-12-26).
 *
 * The list is the same customer book as My Clients (their own orders), so nobody else's client can appear. The server checks
 * it again before it sends. A client who already got the message is marked and cannot be picked a second time.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Loader2, Lock, MessageCircle, RefreshCw, Search, Send } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useMyOrders } from "@/hooks/useMyOrders";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { buildSalesClients } from "@/utils/salesClients";
import { formatPhoneDisplay, getWhatsAppUrl, phoneMatchesQuery } from "@/utils/phone";
import { waPhone, waTemplateLabel, waValues, type WaStatus } from "@/utils/waOffers";
import { loadWaOverview, loadWaSent, sendWaOffer, type WaOverview, type WaSent } from "@/services/whatsappOffers";
import WaMessagePreview from "@/components/sales/WaMessagePreview";

const STATUS: Record<WaStatus, string> = { queued: "Sending", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not sent" };
/** The server takes this many at a time. */
const GROUP = 40;
const PAGE = 100;
const when = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function WhatsAppOffers() {
  const user = useAuthStore((s) => s.user);
  const { orders, loading } = useMyOrders();
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const [info, setInfo] = useState<WaOverview | null>(null);
  const [problem, setProblem] = useState("");
  const [tab, setTab] = useState<"clients" | "replies">("clients");
  const [chosen, setChosen] = useState("");
  const [sent, setSent] = useState<Map<string, WaSent>>(new Map());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);

  const load = useCallback(async () => {
    setProblem("");
    try {
      const o = await loadWaOverview();
      setInfo(o);
      setChosen((c) => (o.templates.some((t) => t.name === c) ? c : o.templates[0]?.name ?? ""));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not open WhatsApp offers.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const template = info?.templates.find((t) => t.name === chosen) ?? null;
  const isSample = !!template?.sample;
  const readSent = useCallback(async (name: string) => new Map((await loadWaSent(name)).map((s) => [s.phone, s])), []);
  useEffect(() => {
    setSent(new Map());
    setPicked(new Set());
    if (!chosen || isSample) return;
    let on = true;
    readSent(chosen).then((m) => { if (on) setSent(m); }).catch((e) => { if (on) setProblem(e.message); });
    return () => { on = false; };
  }, [chosen, isSample, readSent]);

  const clients = useMemo(() => {
    const seen = new Set<string>();
    return buildSalesClients({ orders, clients: [] })
      .map((c) => ({ phone: waPhone(c.phone) ?? waPhone(c.phoneId) ?? "", name: c.name }))
      .filter((c) => c.phone && !seen.has(c.phone) && !!seen.add(c.phone));
  }, [orders]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? clients.filter((c) => c.name.toLowerCase().includes(q) || phoneMatchesQuery(c.phone, q)) : clients;
  }, [clients, search]);

  const got = (phone: string) => { const s = sent.get(phone); return s && s.status !== "failed" ? s : null; };
  const open = visible.filter((c) => !got(c.phone));
  const allPicked = open.length > 0 && open.every((c) => picked.has(c.phone));
  const toggle = (phone: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(phone)) n.add(phone); return n; });
  const toggleAll = () => setPicked((p) => { const n = new Set(p); open.forEach((c) => (allPicked ? n.delete(c.phone) : n.add(c.phone))); return n; });
  const locked = !info?.live || isSample;

  const send = async () => {
    if (!template || progress) return;
    const list = clients.filter((c) => picked.has(c.phone));
    if (!list.length) return;
    if (locked) {
      toast({ title: `Practice: ${list.length} ${list.length === 1 ? "client" : "clients"} would get this`, description: "Sending is locked. Nothing was sent." });
      return;
    }
    const { confirmed } = await confirm({ title: `Send to ${list.length} ${list.length === 1 ? "client" : "clients"}?`, description: "The message goes out at once and cannot be taken back.", confirmText: "Send" });
    if (!confirmed) return;
    let ok = 0;
    let stopped = "";
    setProgress({ done: 0, all: list.length });
    for (let i = 0; i < list.length && !stopped; i += GROUP) {
      try {
        ok += (await sendWaOffer(template.name, list.slice(i, i + GROUP))).filter((r) => r.status === "sent").length;
        setProgress({ done: Math.min(i + GROUP, list.length), all: list.length });
      } catch (e) {
        stopped = e instanceof Error ? e.message : "Sending stopped.";
      }
    }
    setProgress(null);
    setPicked(new Set());
    toast({ title: `Sent to ${ok} of ${list.length}`, description: stopped || undefined, variant: stopped ? "destructive" : undefined });
    try { setSent(await readSent(template.name)); } catch { /* the next refresh shows it */ }
    void load();
  };

  if (problem && !info) {
    return (
      <div className="py-16 text-center" data-test="wa-problem">
        <p className="text-sm text-muted-foreground">{problem}</p>
        <button type="button" onClick={load} className="mt-3 h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button>
      </div>
    );
  }
  if (!info || loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground md:text-2xl">WhatsApp offers</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Send one message to the clients you sold to.</p>
        </div>
        <button type="button" onClick={load} aria-label="Refresh" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-foreground"><RefreshCw className="h-4 w-4" /></button>
      </div>

      {locked && (
        <p data-test="wa-locked" className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm text-foreground"><Lock className="h-4 w-4 shrink-0" />Practice mode. No message goes to any client.</p>
      )}
      {!locked && info.quality !== "GREEN" && <p className="rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">Sending is paused: WhatsApp no longer rates the number as good.</p>}
      {problem && <p className="text-sm text-destructive">{problem}</p>}

      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:max-w-sm">
        {(["clients", "replies"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} data-test={`wa-tab-${t}`} onClick={() => setTab(t)}
            className={`h-10 rounded-lg text-sm font-semibold ${tab === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
            {t === "clients" ? "Clients" : `Replies${info.replies.length ? ` (${info.replies.length})` : ""}`}
          </button>
        ))}
      </div>

      {tab === "replies" ? (
        info.replies.length === 0 ? <p className="py-14 text-center text-sm text-muted-foreground">No replies yet. When a client answers, it shows here.</p> : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {info.replies.map((r) => (
              <li key={r.id} data-test="wa-reply" className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{r.name}</p>
                  <p className="break-words text-sm text-foreground">{r.text}</p>
                  <p className="text-xs text-muted-foreground">{formatPhoneDisplay(r.phone)} · {when(r.atMs)}</p>
                </div>
                <a href={getWhatsAppUrl(r.phone)} target="_blank" rel="noreferrer" className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground"><MessageCircle className="h-4 w-4" />Chat</a>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
          <section className="min-w-0 space-y-3">
            <label className="block text-sm font-semibold text-foreground">Message
              <select data-test="wa-template" value={chosen} disabled={!!progress} onChange={(e) => setChosen(e.target.value)} className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground">
                {info.templates.map((t) => <option key={t.name} value={t.name}>{waTemplateLabel(t.name)}</option>)}
              </select>
            </label>
            {template && <WaMessagePreview template={template} mediaUrl={info.mediaUrl} values={waValues(clients.find((c) => picked.has(c.phone))?.name ?? "Client name", user?.name || "")} />}
          </section>

          <section className="min-w-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input data-test="wa-search" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} placeholder="Search name or number" aria-label="Search clients" className="h-11 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-base text-foreground" />
            </div>
            <div className="flex min-h-11 items-center justify-between gap-2 py-1 text-sm">
              <span className="text-muted-foreground">{visible.length} {visible.length === 1 ? "client" : "clients"}</span>
              {open.length > 0 && <button type="button" data-test="wa-all" disabled={!!progress} onClick={toggleAll} className="h-10 px-2 font-semibold text-primary">{allPicked ? "Clear" : `Select all ${open.length}`}</button>}
            </div>
            {visible.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">{clients.length ? "No client matches." : "Clients you sell to will show here."}</p> : (
              <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
                {visible.slice(0, shown).map((c) => {
                  const s = sent.get(c.phone);
                  const done = got(c.phone);
                  const on = picked.has(c.phone);
                  return (
                    <li key={c.phone}>
                      <button type="button" role="checkbox" aria-checked={on} data-test="wa-client" disabled={!!done || !!progress} onClick={() => toggle(c.phone)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left disabled:cursor-default">
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"} ${done ? "opacity-30" : ""}`}>{on && <Check className="h-4 w-4" />}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">{c.name || "Client"}</span>
                          <span className="block text-xs text-muted-foreground">{formatPhoneDisplay(c.phone)}</span>
                          {s?.status === "failed" && s.error && <span className="block break-words text-xs text-destructive">{s.error}</span>}
                        </span>
                        {s && <span className={`shrink-0 text-xs font-semibold ${s.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{STATUS[s.status]}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {visible.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-3 h-11 w-full rounded-xl border border-border text-sm font-semibold text-foreground">Show more</button>}
          </section>
        </div>
      )}

      {tab === "clients" && (picked.size > 0 || progress) && (
        <div className="sticky bottom-3 z-10 flex justify-center">
          <button type="button" data-test="wa-send" onClick={send} disabled={!!progress} className="flex h-12 w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground shadow-lg disabled:opacity-80">
            {progress ? <><Loader2 className="h-4 w-4 animate-spin" />{progress.done} of {progress.all}</> : <><Send className="h-4 w-4" />{locked ? "Practice with" : "Send to"} {picked.size}</>}
          </button>
        </div>
      )}
      {ConfirmDialog}
    </div>
  );
}
