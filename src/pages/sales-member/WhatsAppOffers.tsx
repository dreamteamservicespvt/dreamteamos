/**
 * WhatsApp for the sales team, with WhatsApp's own screen (owner, 2026-12-26: "same interface"): the clients this member sold to
 * are the chats, + brings the ready messages, the answers come into the chat.
 *
 * ── Why her own words do not always go ──────────────────────────────────────────────────────────
 * WhatsApp lets a company write first only with an approved message. Her own words go for 24 hours after the client writes;
 * at any other time, and for the ready messages while the company's number is locked, her own WhatsApp opens with the words.
 *
 * The list is the same customer book as My Clients (her own orders), so nobody else's client can appear. The server checks it
 * again before it sends. The open chat lives in the browser's history, so a phone's Back button closes the chat, not the page;
 * a number never stands in the address.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Inbox, Loader2, Megaphone, MessageSquareReply, RefreshCw } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useMyOrders } from "@/hooks/useMyOrders";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { buildSalesClients } from "@/utils/salesClients";
import { buildWaChats, filterWaChats, waHasGot, type WaFilter } from "@/utils/waChats";
import { waPhone } from "@/utils/waOffers";
import { loadWaOverview, markWaSeen, sendWaOffer, sendWaText, type WaOverview } from "@/services/whatsappOffers";
import WaChatList from "@/components/sales/whatsapp/WaChatList";
import WaChatPane from "@/components/sales/whatsapp/WaChatPane";
import "@/components/sales/whatsapp/wa.css";

/** The server takes this many at a time. */
const GROUP = 40;
/** Coming back to the page reads again, but not at every glance: each reading costs database reads. */
const REREAD_MS = 60_000;
type Place = { chat?: string; review?: boolean } | null;
const clientsWord = (n: number) => `${n} ${n === 1 ? "client" : "clients"}`;

export default function WhatsAppOffers() {
  const user = useAuthStore((s) => s.user);
  const { orders, loading } = useMyOrders();
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const navigate = useNavigate();
  const location = useLocation();
  const place = location.state as Place;
  const [info, setInfo] = useState<WaOverview | null>(null);
  const [problem, setProblem] = useState("");
  const [chosen, setChosen] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<WaFilter>("all");
  const [search, setSearch] = useState("");
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);
  /** The number of the chat that has a ready message in its bar. */
  const [attached, setAttached] = useState("");
  const readAt = useRef(0);

  const load = useCallback(async () => {
    readAt.current = Date.now();
    try {
      const o = await loadWaOverview();
      setInfo(o);
      setProblem("");
      setChosen((c) => (o.templates.some((t) => t.name === c) ? c : o.templates[0]?.name ?? ""));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not open WhatsApp.");
    }
  }, []);
  useEffect(() => {
    void load();
    const back = () => { if (document.visibilityState === "visible" && Date.now() - readAt.current > REREAD_MS) void load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const clients = useMemo(() => {
    const seen = new Set<string>();
    return [...(info?.tests ?? []), ...buildSalesClients({ orders, clients: [] })
      .map((c) => ({ phone: waPhone(c.phone) ?? waPhone(c.phoneId) ?? "", name: c.name }))]
      .filter((c) => c.phone && !seen.has(c.phone) && !!seen.add(c.phone));
  }, [orders, info?.tests]);
  const own = useMemo(() => new Set(clients.map((c) => c.phone)), [clients]);
  const chats = useMemo(() => buildWaChats({ clients, sent: info?.sent ?? [], replies: info?.replies ?? [], seen: info?.seen ?? {} }), [clients, info]);
  const visible = useMemo(() => {
    const list = filterWaChats(chats, filter, search);
    return selecting ? list.filter((c) => own.has(c.phone)) : list;
  }, [chats, filter, search, selecting, own]);

  const chat = selecting ? null : chats.find((c) => c.phone === place?.chat) ?? null;
  // In a chat a ready message is there only after + brought it; an offer for many always has one.
  const template = chat && attached !== chat.phone ? null : info?.templates.find((t) => t.name === chosen) ?? null;
  const locked = !info?.live || !info.templates.some((t) => !t.sample);
  const free = visible.filter((c) => !waHasGot(c, chosen));
  const allPicked = free.length > 0 && free.every((c) => picked.has(c.phone));
  const chosenChats = chats.filter((c) => picked.has(c.phone));

  // An opened chat has no new answers any more: here at once, on her other devices through the server.
  const newest = chat?.unread ? chat.phone : null;
  useEffect(() => {
    if (!newest) return;
    setInfo((i) => i && { ...i, seen: { ...i.seen, [newest]: Date.now() } });
    markWaSeen(newest).catch(() => undefined); // it only stays "unread" elsewhere
  }, [newest]);

  const go = (to: Place, replace = false) => navigate(location.pathname, { state: to, replace });
  const openChat = (phone: string) => go({ chat: phone }, !!place);
  const start = () => { if (place) go(null, true); setSelecting(true); };
  const stop = () => { if (place) go(null, true); setSelecting(false); setPicked(new Set()); };
  const toggle = (phone: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(phone)) n.add(phone); return n; });
  const toggleAll = () => setPicked((p) => { const n = new Set(p); free.forEach((c) => (allPicked ? n.delete(c.phone) : n.add(c.phone))); return n; });
  // Another message has other clients who already got it: they leave the selection.
  const choose = (name: string) => {
    setChosen(name);
    setAttached(chat?.phone ?? "");
    setPicked((p) => new Set([...p].filter((phone) => { const c = chats.find((x) => x.phone === phone); return c && !waHasGot(c, name); })));
  };

  /** Her own words. True when they went, so the box is emptied; otherwise they stay to be sent again. */
  const sendText = async (text: string, key: string): Promise<boolean> => {
    if (!chat) return false;
    if (locked) {
      toast({ title: "Practice: 1 client would get this", description: "Sending is locked. Nothing was sent." });
      return false;
    }
    try {
      const r = await sendWaText(chat.phone, text, key);
      await load();
      if (r.error) toast({ title: r.status === "queued" ? "Not confirmed yet" : "Not sent", description: r.error, variant: "destructive" });
      return r.status !== "failed";
    } catch (e) {
      toast({ title: "Not sent", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      return false;
    }
  };

  const send = async () => {
    if (!template || progress) return;
    const list = (chat ? [chat] : chosenChats).map((c) => ({ phone: c.phone, name: c.name }));
    if (!list.length) return;
    if (locked) {
      toast({ title: `Practice: ${clientsWord(list.length)} would get this`, description: "Sending is locked. Nothing was sent." });
      return;
    }
    const { confirmed } = await confirm({ title: `Send to ${chat ? chat.name || "this client" : clientsWord(list.length)}?`, description: "The message goes out at once and cannot be taken back.", confirmText: "Send" });
    if (!confirmed) return;
    let ok = 0;
    let stopped = "";
    setProgress({ done: 0, all: list.length });
    for (let i = 0; i < list.length && !stopped; i += GROUP) {
      try {
        const results = await sendWaOffer(template.name, list.slice(i, i + GROUP));
        ok += results.filter((r) => r.status === "sent").length;
        if (list.length === 1 && results[0]?.error) stopped = results[0].error;
        setProgress({ done: Math.min(i + GROUP, list.length), all: list.length });
      } catch (e) {
        stopped = e instanceof Error ? e.message : "Sending stopped.";
      }
    }
    await load();
    setProgress(null);
    if (chat) setAttached(""); else stop();
    toast({ title: list.length === 1 && ok ? "Sent" : `Sent to ${ok} of ${list.length}`, description: stopped || undefined, variant: stopped ? "destructive" : undefined });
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

  const unread = chats.filter((c) => c.unread).length;
  const replied = chats.filter((c) => c.replied).length;
  const paneOnPhone = !!chat || (selecting && !!place?.review);
  const notice = locked ? { bad: false, title: "Practice mode", text: "No message goes to any client." }
    : info.quality !== "GREEN" ? { bad: true, title: "Sending is paused", text: "WhatsApp no longer rates the number as good." }
      : problem ? { bad: true, title: "Not up to date", text: problem } : null;
  const rail = "relative flex h-10 w-10 items-center justify-center rounded-full";

  return (
    <div data-test="wa-page" className="wa wa-frame -m-4 flex overflow-hidden bg-[var(--wa-panel)] md:-m-6">
      <nav aria-label="WhatsApp" className="hidden w-16 shrink-0 flex-col items-center gap-1.5 border-r border-[var(--wa-line)] bg-[var(--wa-rail)] py-3 text-[var(--wa-sub)] lg:flex">
        <button type="button" data-test="wa-rail-chats" aria-label="Chats" title="Chats" aria-pressed={!selecting} disabled={!!progress} onClick={() => { stop(); setFilter("all"); }} className={`${rail} ${selecting ? "hover:bg-[var(--wa-on)]" : "bg-[var(--wa-on)] text-[var(--wa-text)]"}`}>
          <svg viewBox="0 0 24 24" className="h-6 w-6"><path fill="currentColor" fillRule="evenodd" d="M4.5 4h15A2.5 2.5 0 0 1 22 6.5v11a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 17.5V8L1.6 5.3C1 4.7 1.5 4 2.3 4zM8 8.5v1.8h10V8.5zM8 13v1.8h7V13z" /></svg>
          {unread > 0 && <span data-test="wa-rail-unread" className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--wa-green)] px-1 text-[11px] font-semibold text-[var(--wa-on-green)]">{unread}</span>}
        </button>
        <button type="button" data-test="wa-rail-offer" aria-label="New offer" title="New offer" aria-pressed={selecting} disabled={!!progress} onClick={start} className={`${rail} ${selecting ? "bg-[var(--wa-on)] text-[var(--wa-text)]" : "hover:bg-[var(--wa-on)]"}`}><Megaphone className="h-[22px] w-[22px]" /></button>
        <span className="mt-auto flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[var(--wa-chip)] text-sm font-medium text-[var(--wa-chip-text)]" title={user?.name}>
          {user?.avatar ? <img src={user.avatar} alt="" className="h-full w-full object-cover" /> : (user?.name || "?").charAt(0).toUpperCase()}
        </span>
      </nav>

      <div className={`${paneOnPhone ? "hidden lg:block" : ""} h-full w-full min-w-0 border-[var(--wa-line)] lg:w-[38%] lg:min-w-[320px] lg:max-w-[470px] lg:shrink-0 lg:border-r`}>
        <WaChatList
          chats={visible} total={chats.length} unread={unread} replied={replied} open={chat?.phone ?? null} notice={notice}
          filter={filter} setFilter={setFilter} search={search} setSearch={setSearch}
          selecting={selecting} picked={picked} template={chosen} busy={!!progress}
          onOpen={openChat} onToggle={toggle} onAll={toggleAll} allPicked={allPicked} canPick={free.length}
          onStart={start} onCancel={stop} onReview={() => go({ review: true })} onRefresh={load}
        />
      </div>

      <div className={`${paneOnPhone ? "" : "hidden lg:block"} h-full min-w-0 flex-1`}>
        {chat || selecting ? (
          <WaChatPane chat={chat} many={selecting ? { count: chosenChats.length, names: chosenChats.slice(0, 12).map((c) => c.name || "Client").join(", ") } : null}
            templates={info.templates} template={template} mediaUrl={info.mediaUrl} salesName={user?.name || ""} whatsapp={info.whatsapp} firstName={chosenChats[0]?.name ?? ""}
            progress={progress} locked={locked} onBack={() => navigate(-1)} onTemplate={choose} onDrop={() => setAttached("")} onSend={send} onText={sendText} />
        ) : (
          <div data-test="wa-start" className="flex h-full flex-col items-center justify-center gap-8 bg-[var(--wa-rail)] p-6">
            <div className="flex w-full max-w-[380px] flex-col items-center rounded-3xl bg-[var(--wa-card)] px-8 py-10 text-center">
              <svg aria-hidden viewBox="0 0 160 100" className="w-40">
                <path d="M22 84V26a8 8 0 0 1 8-8h32v66z" fill="#d9fdd3" /><path d="M52 12a6 6 0 0 1 6-6h26v66H58a6 6 0 0 1-6-6z" fill="#21c063" /><path d="M84 6h50a6 6 0 0 1 6 6v54a6 6 0 0 1-6 6H84z" fill="#fdf6ee" stroke="#0b1f17" strokeWidth="1.5" />
                <path d="M60 24h16M60 33h16M60 42h11" stroke="#0b1f17" strokeWidth="2.5" strokeLinecap="round" /><path d="M98 34h7l17-9v29l-17-9h-7z" fill="#21c063" stroke="#0b1f17" strokeWidth="2" strokeLinejoin="round" /><path d="M103 46l3 11h6l-3-10M128 34c3 3 3 8 0 11" fill="none" stroke="#0b1f17" strokeWidth="2" strokeLinecap="round" />
                <path d="M8 84h144l-6 8H14z" fill="#d9fdd3" stroke="#0b1f17" strokeWidth="1.5" />
              </svg>
              <h2 className="mt-7 text-2xl">Send a festival offer</h2>
              <p className="mt-2 text-sm text-[var(--wa-sub)]">One message to the clients you sold to. It gives them your WhatsApp number.</p>
              <button type="button" data-test="wa-start-offer" onClick={start} className="mt-6 h-10 rounded-full bg-[var(--wa-chip)] px-5 text-[15px] font-medium text-[var(--wa-chip-text)]">New offer</button>
            </div>
            <div className="flex gap-8 text-[13px]">
              {([["Unread", Inbox, () => setFilter("unread")], ["Replied", MessageSquareReply, () => setFilter("replied")], ["Refresh", RefreshCw, load]] as const).map(([label, Icon, act]) => (
                <button key={label} type="button" onClick={() => void act()} className="flex w-16 flex-col items-center gap-2"><span className="flex h-12 w-16 items-center justify-center rounded-full bg-[var(--wa-on)]"><Icon className="h-5 w-5" /></span>{label}</button>
              ))}
            </div>
          </div>
        )}
      </div>
      {ConfirmDialog}
    </div>
  );
}
