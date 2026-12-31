/**
 * WhatsApp for the sales team, with WhatsApp's own screen (owner, 2026-12-26: "same interface"): the clients this member sold to
 * are the chats, her leads that did not buy are a second list (by hand or from a photo of the enquiry book), + brings the ready messages, the answers come into the chat.
 *
 * ── Why her own words do not always go ──────────────────────────────────────────────────────────
 * WhatsApp lets a company write first only with an approved message. Her own words go for 24 hours after the client writes;
 * at any other time, and for the ready messages while the company's number is locked, her own WhatsApp opens with the words.
 *
 * The lists are the same as My Clients (her own orders) and My Leads, so nobody else's client can appear. The server checks it
 * again before it sends. The open chat lives in the browser's history, so a phone's Back button closes the chat, not the page;
 * a number never stands in the address.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Inbox, Loader2, Megaphone, MessageSquareReply, RefreshCw } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useMyLeads } from "@/hooks/useMyLeads";
import { useMyOrders } from "@/hooks/useMyOrders";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/hooks/useConfirm";
import { buildSalesClients } from "@/utils/salesClients";
import { buildWaChats, filterWaChats, sortWaChats, waCopiedWhen, waOfferOrder, waWhyNot, type WaFilter, type WaSort } from "@/utils/waChats";
import { formatPhoneDisplay } from "@/utils/phone";
import { waLeadPeople } from "@/utils/waLeads";
import { waLimitText, waPhone, waRenewsIn } from "@/utils/waOffers";
import { loadWaOverview, loadWaToday, loadWaJob, keepWaCopy, markWaSeen, markWaStop, sendWaOffer, sendWaText, startWaOffer, type WaOverview } from "@/services/whatsappOffers";
import WaBookPhoto from "@/components/sales/whatsapp/WaBookPhoto";
import WaChatList from "@/components/sales/whatsapp/WaChatList";
import WaChatPane from "@/components/sales/whatsapp/WaChatPane";
import WaNumber from "@/components/sales/whatsapp/WaNumber";
import WaNumbers from "@/components/sales/whatsapp/WaNumbers";
import type { WaCopies, WaCopy, WaListName } from "@/utils/waRange";
import "@/components/sales/whatsapp/wa.css";

/** While an offer goes out, its count is read this often. */
const JOB_MS = 3_000;
/** The finished offer she closed the line of, on this device. */
const JOB_CLOSED = "wa-offer-closed";
/** Coming back to the page reads again, but not at every glance: each reading costs database reads. */
const REREAD_MS = 60_000;
/** The limit is the whole team's: what colleagues send shows here within a minute. */
const COUNT_MS = 60_000;
/** Whose numbers she copied, for which message, on this device. */
type Copied = Record<string, Record<string, number>>;
const readCopied = (uid: string): Copied => { try { return JSON.parse(localStorage.getItem(`wa-copied-${uid}`) || "{}") ?? {}; } catch { return {}; } };
type Place = { chat?: string; review?: boolean } | null;
const peopleWord = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

export default function WhatsAppOffers() {
  const user = useAuthStore((s) => s.user);
  const { orders, loading } = useMyOrders();
  const { leads, loading: leadsLoading } = useMyLeads();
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
  /** Clients she sold to, or people who asked and did not buy. */
  const [section, setSection] = useState<"clients" | "leads">("clients");
  const [book, setBook] = useState(false);
  const [number, setNumber] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState<Copied>(() => readCopied(user?.uid ?? ""));
  const keepCopied = (c: Copied) => { setCopied(c); try { localStorage.setItem(`wa-copied-${user?.uid ?? ""}`, JSON.stringify(c)); } catch { /* full storage: they stay marked until the page closes */ } };
  const [sort, setSort] = useState<WaSort>("chats");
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

  /** The team's count of today, or null when it could not be read. */
  const recount = useCallback(async () => {
    try {
      const t = await loadWaToday();
      setInfo((i) => i && { ...i, ...t });
      return t;
    } catch {
      return null; // the server counts again before anything goes out
    }
  }, []);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") void recount(); }, COUNT_MS);
    return () => clearInterval(timer);
  }, [recount]);

  /** The server sends by itself; the page only looks how far it is, also right after coming back to it. */
  const [closedJob, setClosedJob] = useState(() => localStorage.getItem(JOB_CLOSED) ?? "");
  const look = useCallback(async () => {
    try {
      const job = await loadWaJob();
      setInfo((i) => i && { ...i, job });
      if (job && !job.going) void load(); // who got it, and what is left for today
    } catch { /* the next look comes in 3 seconds */ }
  }, [load]);
  const going = !!info?.job?.going;
  useEffect(() => {
    if (!going) return;
    const see = () => { if (document.visibilityState === "visible") void look(); };
    const timer = setInterval(see, JOB_MS);
    document.addEventListener("visibilitychange", see);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", see); };
  }, [going, look]);
  const closeJob = () => { const id = info?.job?.id ?? ""; localStorage.setItem(JOB_CLOSED, id); setClosedJob(id); };

  const clients = useMemo(() => {
    const seen = new Set<string>();
    // The oldest client first (owner, 2026-12-29), by the first purchase: a client who buys again keeps their serial number (2026-12-31); chats with messages still stand above, as on WhatsApp.
    return [...(info?.tests ?? []), ...buildSalesClients({ orders, clients: [] }).sort((a, b) => a.firstSoldMs - b.firstSoldMs)
      .map((c) => ({ phone: waPhone(c.phone) ?? waPhone(c.phoneId) ?? "", name: c.name }))]
      .filter((c) => c.phone && !seen.has(c.phone) && !!seen.add(c.phone));
  }, [orders, info?.tests]);
  const people = useMemo(() => waLeadPeople(leads, new Set(clients.map((c) => c.phone))), [leads, clients]);
  /** Everybody she may write to, in the order an offer goes out: old clients, new clients, old leads, new leads. */
  const order = useMemo(() => {
    const tests = new Set((info?.tests ?? []).map((t) => t.phone));
    const buyers = clients.filter((c) => !tests.has(c.phone)), asked = [...people].reverse();
    return [...clients.filter((c) => tests.has(c.phone)), ...(sort === "new" ? [...buyers.reverse(), ...asked.reverse()] : [...buyers, ...asked])].map((c) => c.phone);
  }, [clients, people, sort, info?.tests]);
  const own = useMemo(() => new Set(order), [order]);
  /** Each list by serial number, 1 = the oldest, whatever order the page shows. The owner's test phones have none. */
  const ranked = useMemo(() => {
    const tests = new Set((info?.tests ?? []).map((t) => t.phone)), stopped = new Set(info?.stopped ?? []);
    const list = (all: { phone: string; name: string }[]) => all.filter((c) => !tests.has(c.phone)).map((c) => ({ phone: c.phone, name: c.name, stopped: stopped.has(c.phone) }));
    return { clients: list(clients), leads: list([...people].reverse()) };
  }, [clients, people, info?.tests, info?.stopped]);
  const serials = useMemo(() => new Map([ranked.clients, ranked.leads].flatMap((l) => l.map((p, i) => [p.phone, i + 1] as const))), [ranked]);
  const copies: WaCopies = info?.copies ?? { log: [], phones: {} };
  const copyRange = async (text: string, entry: Omit<WaCopy, "atMs">, phones: string[]): Promise<boolean> => {
    try { await navigator.clipboard.writeText(text); } catch {
      toast({ title: "Not copied", description: "Please try again.", variant: "destructive" });
      return false;
    }
    const at = Date.now();
    setInfo((i) => i && { ...i, copies: { log: [{ ...entry, atMs: at }, ...(i.copies?.log ?? [])], phones: { ...i.copies?.phones, ...Object.fromEntries(phones.map((p) => [p, at])) } } });
    toast({ title: `Copied ${entry.from} to ${entry.to}`, description: `${phones.length} ${phones.length === 1 ? "number" : "numbers"}. Paste them anywhere.` });
    keepWaCopy(entry, phones).catch(() => toast({ title: "The history was not saved", description: `The numbers are copied. Note down ${entry.from} to ${entry.to} yourself.`, variant: "destructive" }));
    return true;
  };
  const chats = useMemo(() => buildWaChats({ tests: (info?.tests ?? []).map((t) => t.phone), clients, leads: people, stopped: info?.stopped, sent: info?.sent ?? [], replies: info?.replies ?? [], seen: info?.seen ?? {} }).map((c) => (copied[c.phone] ? { ...c, copied: copied[c.phone] } : c)), [clients, people, info, copied]);
  const inSection = useMemo(() => chats.filter((c) => c.lead === (section === "leads")), [chats, section]);
  const visible = useMemo(() => {
    const list = filterWaChats(inSection, filter, search);
    return selecting ? waOfferOrder(list, order, chosen) : sortWaChats(list, order, sort);
  }, [inSection, filter, search, selecting, order, chosen, sort]);

  const chat = selecting ? null : chats.find((c) => c.phone === place?.chat) ?? null;
  // In a chat a ready message is there only after + brought it; an offer for many always has one.
  const template = chat && attached !== chat.phone ? null : info?.templates.find((t) => t.name === chosen) ?? null;
  const locked = !info?.live || !info.templates.some((t) => !t.sample);
  // "Select all" stops at what may still go out today: 1,500 ticked leads of which 1,300 are refused would only confuse.
  const room = locked || !info ? Infinity : Math.max(0, info.dailyCap - info.sentToday);
  /** With nothing left to send today people can still be ticked: their numbers are copied (owner, 2026-12-30). */
  const pickRoom = room > 0 ? room : Infinity;
  const free = visible.filter((c) => !waWhyNot(c, chosen));
  const allPicked = free.length > 0 && (picked.size >= pickRoom || free.every((c) => picked.has(c.phone)));
  const chosenChats = waOfferOrder(chats.filter((c) => picked.has(c.phone)), order, chosen);
  const limit = room <= 0 && info ? waLimitText(info.dailyCap, Date.now()) : null;
  /**
   * "50", "75" or her own number (owner, 2026-12-29): that many who may get it are ticked, those of the open list first. When it has too few,
   * the other list fills up, unless she is searching or filtering: then she means these people only.
   */
  const pool = !selecting ? [] : [...visible, ...(filter === "all" && !search.trim() ? waOfferOrder(chats.filter((c) => c.lead !== (section === "leads")), order, chosen) : [])]
    .filter((c) => !c.test && !waWhyNot(c, chosen)).slice(0, pickRoom).map((c) => c.phone);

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
  const toggleAll = () => setPicked((p) => { if (allPicked && p.size >= pickRoom) return new Set(); const n = new Set(p); free.forEach((c) => { if (allPicked) n.delete(c.phone); else if (n.size < pickRoom) n.add(c.phone); }); return n; });
  // Another message has other clients who already got it: they leave the selection.
  const choose = (name: string) => {
    setChosen(name);
    setAttached(chat?.phone ?? "");
    setPicked((p) => new Set([...p].filter((phone) => { const c = chats.find((x) => x.phone === phone); return c && !waWhyNot(c, name); })));
  };
  /** The numbers of a book's photo are leads now: the offer starts with them ticked. */
  const offerTo = (phones: string[]) => {
    setBook(false);
    setSection("leads");
    setFilter("all");
    setSearch("");
    start();
    setPicked(new Set(phones.slice(0, pickRoom)));
  };

  /** Names and numbers of the ticked people, one per line. */
  const copyPicked = async () => {
    if (!chosenChats.length) { toast({ title: "Select people first" }); return; }
    try {
      await navigator.clipboard.writeText(chosenChats.map((c) => (c.name ? `${c.name} - +${c.phone}` : `+${c.phone}`)).join("\n"));
      const at = Date.now(), next = { ...copied };
      chosenChats.forEach((c) => { next[c.phone] = { ...next[c.phone], [chosen]: at }; });
      keepCopied(next);
      setPicked(new Set());
      toast({ title: `Copied ${peopleWord(chosenChats.length)}`, description: "Names and numbers. Paste them anywhere." });
    } catch {
      toast({ title: "Not copied", description: "Please try again.", variant: "destructive" });
    }
  };

  const copiedHere = selecting ? inSection.filter((c) => waCopiedWhen(c, chosen, Date.now())).length : 0;
  /** A wrong copy, or numbers that were not used: those of the open list can be ticked again. */
  const uncopy = () => {
    const next = { ...copied };
    inSection.forEach((c) => { if (waCopiedWhen(c, chosen, Date.now())) delete next[c.phone]; });
    keepCopied(next);
  };

  const changeStop = async (phone: string, on: boolean) => {
    if (on) {
      const { confirmed } = await confirm({ title: "No more offers to this person?", description: "Nobody in the team can send them an offer until you allow it again.", confirmText: "No more offers" });
      if (!confirmed) return;
    }
    try {
      await markWaStop(phone, on);
      setInfo((i) => i && { ...i, stopped: on ? [...(i.stopped ?? []), phone] : (i.stopped ?? []).filter((p) => p !== phone) });
    } catch (e) {
      toast({ title: "Not saved", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    }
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
    let list = (chat ? [chat] : chosenChats).map((c) => ({ phone: c.phone, name: c.name }));
    if (!list.length) return;
    if (locked) {
      toast({ title: `Practice: ${peopleWord(list.length)} would get this`, description: "Sending is locked. Nothing was sent." });
      return;
    }
    if (!chat && going) {
      toast({ title: "Your last offer is still going out", description: "Start the next one after it." });
      return;
    }
    // Colleagues may have sent since the page was read: the question names the number that can really go.
    const t = await recount();
    const left = t ? Math.max(0, t.dailyCap - t.sentToday) : list.length;
    if (t && !left) {
      toast({ title: "Today's limit reached", description: `The team sent all ${t.dailyCap} messages for today. Sending starts again at 12:00 am.`, variant: "destructive" });
      return;
    }
    const over = Math.max(0, list.length - left);
    list = list.slice(0, left);
    const { confirmed } = await confirm({ title: `Send to ${chat ? chat.name || "this client" : peopleWord(list.length)}?`, description: `${over ? `The team has ${left} left for today, so ${over} of your ${list.length + over} wait for tomorrow. ` : ""}The message goes out at once and cannot be taken back.${list.length > 1 ? " You can close the app: sending continues." : ""}`, confirmText: "Send" });
    if (!confirmed) return;
    setProgress({ done: 0, all: list.length });
    try {
      if (chat) {
        const [r] = await sendWaOffer(template.name, list);
        await load();
        setAttached("");
        toast({ title: r?.status === "sent" ? "Sent" : "Not sent", description: r?.error || undefined, variant: r?.status === "sent" ? undefined : "destructive" });
      } else {
        const job = await startWaOffer(template.name, list.map((c) => c.phone));
        setInfo((i) => i && { ...i, job });
        stop();
      }
    } catch (e) {
      toast({ title: "Not sent", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      void look(); // the answer may be lost while the offer goes out
    }
    setProgress(null);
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
  const unreadHere = inSection.filter((c) => c.unread).length;
  const replied = inSection.filter((c) => c.replied).length;
  const paneOnPhone = !!chat || (selecting && !!place?.review);
  const notice = locked ? { bad: false, title: "Practice mode", text: "No message goes to any client." }
    : info.quality !== "GREEN" ? { bad: true, title: "Sending is paused", text: "WhatsApp no longer rates the number as good." }
      : limit ? { bad: true, title: "Today's limit reached", text: `The team sent all ${info.dailyCap} for today. Starts again at 12:00 am, in ${waRenewsIn(Date.now())}.` }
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
          job={info.job && info.job.id !== closedJob ? info.job : null} onJobClose={closeJob}
          chats={visible} total={inSection.length} unread={unreadHere} replied={replied} open={chat?.phone ?? null} notice={notice}
          section={section} setSection={setSection} counts={{ clients: chats.length - chats.filter((c) => c.lead).length, leads: people.length }} unreadThere={unread - unreadHere} loading={section === "leads" && leadsLoading}
          full={selecting && picked.size >= pickRoom} onCopy={() => (picked.size ? void copyPicked() : setNumbers(true))} serials={selecting || sort !== "chats" ? serials : null} copied={copiedHere} onUncopy={uncopy} left={room === Infinity ? null : room} cap={info.dailyCap}
          most={pool.length} onCount={(n) => setPicked(new Set(pool.slice(0, n)))} pickedLeads={chosenChats.filter((c) => c.lead).length}
          templates={info.templates} onTemplate={choose} onPhoto={() => setBook(true)}
          sort={sort} setSort={setSort} whatsapp={info.whatsapp}
          filter={filter} setFilter={setFilter} search={search} setSearch={setSearch}
          selecting={selecting} picked={picked} template={chosen} busy={!!progress}
          onOpen={openChat} onToggle={toggle} onAll={toggleAll} allPicked={allPicked} canPick={free.length}
          onStart={start} onCancel={stop} onReview={() => go({ review: true })} onRefresh={load} onNumber={() => setNumber(true)}
        />
      </div>

      <div className={`${paneOnPhone ? "" : "hidden lg:block"} h-full min-w-0 flex-1`}>
        {chat || selecting ? (
          <WaChatPane chat={chat} many={selecting ? { count: chosenChats.length, names: chosenChats.slice(0, 12).map((c) => c.name || formatPhoneDisplay(c.phone)).join(", ") } : null}
            templates={info.templates} template={template} mediaUrl={info.mediaUrl} salesName={user?.name || ""} whatsapp={info.whatsapp} firstName={chosenChats[0]?.name ?? ""}
            progress={progress} locked={locked} limit={limit} onBack={() => navigate(-1)} onTemplate={choose} onDrop={() => setAttached("")} onSend={send} onText={sendText} onStop={changeStop} onNumber={() => setNumber(true)} />
        ) : (
          <div data-test="wa-start" className="flex h-full flex-col items-center justify-center gap-8 bg-[var(--wa-rail)] p-6">
            <div className="flex w-full max-w-[380px] flex-col items-center rounded-3xl bg-[var(--wa-card)] px-8 py-10 text-center">
              <svg aria-hidden viewBox="0 0 160 100" className="w-40">
                <path d="M22 84V26a8 8 0 0 1 8-8h32v66z" fill="#d9fdd3" /><path d="M52 12a6 6 0 0 1 6-6h26v66H58a6 6 0 0 1-6-6z" fill="#21c063" /><path d="M84 6h50a6 6 0 0 1 6 6v54a6 6 0 0 1-6 6H84z" fill="#fdf6ee" stroke="#0b1f17" strokeWidth="1.5" />
                <path d="M60 24h16M60 33h16M60 42h11" stroke="#0b1f17" strokeWidth="2.5" strokeLinecap="round" /><path d="M98 34h7l17-9v29l-17-9h-7z" fill="#21c063" stroke="#0b1f17" strokeWidth="2" strokeLinejoin="round" /><path d="M103 46l3 11h6l-3-10M128 34c3 3 3 8 0 11" fill="none" stroke="#0b1f17" strokeWidth="2" strokeLinecap="round" />
                <path d="M8 84h144l-6 8H14z" fill="#d9fdd3" stroke="#0b1f17" strokeWidth="1.5" />
              </svg>
              <h2 className="mt-7 text-2xl">Send a festival offer</h2>
              <p className="mt-2 text-sm text-[var(--wa-sub)]">One message to many clients or leads. It gives them your WhatsApp number.</p>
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
      {book && user && <WaBookPhoto user={{ uid: user.uid, name: user.name }} mine={own} onClose={() => setBook(false)} onOffer={offerTo} />}
      {numbers && <WaNumbers people={ranked} start={section as WaListName} copies={copies} onCopy={copyRange} onClose={() => setNumbers(false)} />}
      {number && <WaNumber whatsapp={info.whatsapp} name={user?.name || ""} onClose={() => setNumber(false)} />}
      {ConfirmDialog}
    </div>
  );
}
