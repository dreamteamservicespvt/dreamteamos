/** The left side of WhatsApp: title, search, filters, the chats. In "New offer" the same list is ticked. */
import { ArrowLeft, ArrowRight, Camera, Check, Copy, Loader2, Lock, Megaphone, MoreVertical, RefreshCw, Search, Smartphone, X } from "lucide-react";
import { useEffect, useState } from "react";
import { waTemplateLabel, type WaTemplate } from "@/utils/waOffers";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatPhoneDisplay } from "@/utils/phone";
import { waListTime, waWhyNot, waPlain, type WaChat, type WaFilter, type WaSort } from "@/utils/waChats";
import type { WaJob } from "@/services/whatsappOffers";
import WaForward from "./WaForward";
import { WaAvatar, WaTicks, WA_ICON_BUTTON } from "./WaParts";

/** Rows drawn at a time; the next ones come while scrolling. A book of 1,000 clients would freeze a phone otherwise. */
const PAGE = 60;
/** Groups offered with one tap in a new offer; what is left for today comes after them. */
const COUNTS = [50, 75, 100];

/** A chat bubble with a plus, as on WhatsApp's own "new chat" button. */
const NewOfferIcon = () => (
  <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]"><path fill="currentColor" fillRule="evenodd" d="M4.5 4h15A2.5 2.5 0 0 1 22 6.5v11a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 17.5V8L1.6 5.3C1 4.7 1.5 4 2.3 4zM12 8v3H9v2h3v3h2v-3h3v-2h-3V8z" /></svg>
);

interface Props {
  /** The offer that goes out now, or the last one until she closes its line. */
  job: WaJob | null; onJobClose: () => void;
  chats: WaChat[]; total: number; unread: number; replied: number; open: string | null; notice: { bad: boolean; title: string; text: string } | null;
  section: "clients" | "leads"; setSection: (s: "clients" | "leads") => void; counts: { clients: number; leads: number };
  /** New answers in the list that is not open. */
  unreadThere: number; loading: boolean;
  /** As many are ticked as may still go out today. */
  full: boolean; onCopy: () => void; copied: number; onUncopy: () => void; onPhoto: () => void;
  /** What the whole team may still send today, or null while nothing is sent for real. */
  left: number | null; cap: number;
  /** She says how many; `most` is how many may still get it today. */
  most: number; onCount: (n: number) => void; pickedLeads: number;
  templates: WaTemplate[]; onTemplate: (name: string) => void;
  sort: WaSort; setSort: (s: WaSort) => void;
  /** Her own number, for the words of a forwarded offer. */
  whatsapp: string;
  filter: WaFilter; setFilter: (f: WaFilter) => void; search: string; setSearch: (s: string) => void;
  selecting: boolean; picked: ReadonlySet<string>; template: string; busy: boolean;
  onOpen: (phone: string) => void; onToggle: (phone: string) => void; onAll: () => void; allPicked: boolean; canPick: number;
  onStart: () => void; onCancel: () => void; onReview: () => void; onRefresh: () => void;
  /** Phone → serial number while the list stands old to new or new to old, else null. */
  serials: ReadonlyMap<string, number> | null;
  /** Shows the number a client reaches from her offers. */
  onNumber: () => void;
}

/** How far an offer is: small, above the chats, on every device of hers (owner, 2026-12-29). */
function OfferLine({ job, onClose }: { job: WaJob; onClose: () => void }) {
  const share = job.all ? Math.round((100 * (job.going ? job.done : job.sent)) / job.all) : 0;
  const bad = !job.going && job.sent < job.all;
  return (
    <div data-test="wa-job" role="status" className="mx-4 mb-2 shrink-0 rounded-xl bg-[var(--wa-field)] px-3.5 py-2">
      <div className="flex min-h-6 items-center gap-2 text-sm">
        {job.going ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--wa-fresh)]" /> : <Check className={`h-4 w-4 shrink-0 ${bad ? "text-[var(--wa-sub)]" : "text-[var(--wa-fresh)]"}`} />}
        <span data-test="wa-job-count" className="min-w-0 flex-1 font-medium tabular-nums">{job.going ? `Sending: ${job.sent} of ${job.all} sent` : `Sent to ${job.sent} of ${job.all}`}</span>
        {!job.going && <button type="button" data-test="wa-job-close" aria-label="Close" onClick={onClose} className="-my-2 -mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--wa-sub)] hover:bg-[var(--wa-hover)]"><X className="h-4 w-4" /></button>}
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--wa-line)]"><div className="h-full rounded-full bg-[var(--wa-green)] transition-[width] duration-500" style={{ width: `${share}%` }} /></div>
      {(job.going || (bad && job.why)) && <p className="mt-1 text-xs text-[var(--wa-sub)]">{job.going ? "You can close the app. Sending continues." : job.why}</p>}
    </div>
  );
}

export default function WaChatList(p: Props) {
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [p.filter, p.search, p.section, p.sort]);
  /** Her own number stands in the box only while that many are ticked. */
  const [typed, setTyped] = useState("");
  const counts = [...COUNTS.filter((n) => n < p.most), p.most];
  const now = Date.now();
  const chips: [WaFilter, string, number][] = [["all", "All", 0], ["unread", "Unread", p.unread], ["replied", "Replied", p.replied]];
  return (
    <section aria-label="Chats" className="relative flex h-full min-h-0 flex-col bg-[var(--wa-panel)]">
      {p.selecting ? (
        <header className="flex h-16 shrink-0 items-center gap-3 px-3">
          <button type="button" data-test="wa-cancel" aria-label="Close" disabled={p.busy} onClick={p.onCancel} className={WA_ICON_BUTTON}><X className="h-6 w-6" /></button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-medium">New offer</h1>
            <p data-test="wa-picked" className="text-[13px] text-[var(--wa-sub)]">{p.picked.size ? `${p.picked.size} selected${p.full ? ". That is today's limit" : p.pickedLeads && p.pickedLeads < p.picked.size ? `: ${p.picked.size - p.pickedLeads} clients, ${p.pickedLeads} leads` : ""}` : p.left ? `${p.left} of ${p.cap} left today for the team` : "Select people"}</p>
          </div>
          {p.canPick > 0 && <button type="button" data-test="wa-all" disabled={p.busy} onClick={p.onAll} className="h-10 shrink-0 rounded-full px-3 text-sm font-medium text-[var(--wa-fresh)] hover:bg-[var(--wa-hover)]">{p.allPicked ? "Clear" : p.left && p.canPick > p.left ? `Select ${p.left}` : `Select all ${p.canPick}`}</button>}
          <button type="button" data-test="wa-copy" aria-label="Copy numbers" title="Copy numbers" onClick={p.onCopy} className={`${WA_ICON_BUTTON} ${p.picked.size ? "text-[var(--wa-fresh)]" : "text-[var(--wa-sub)]"}`}><Copy className="h-5 w-5" /></button>
        </header>
      ) : (
        <header className="flex h-16 shrink-0 items-center gap-1 pl-5 pr-4">
          <h1 className="min-w-0 flex-1 truncate text-[22px] font-bold tracking-tight">WhatsApp</h1>
          <button type="button" data-test="wa-numbers-open" aria-label="Copy numbers" title="Copy numbers" onClick={p.onCopy} className={WA_ICON_BUTTON}><Copy className="h-5 w-5" /></button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" data-test="wa-menu" aria-label="Menu" className={WA_ICON_BUTTON}><MoreVertical className="h-6 w-6" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="wa min-w-48 rounded-2xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-2">
              <DropdownMenuItem onSelect={p.onStart} className="h-10 gap-3 rounded-lg text-[15px] focus:bg-[var(--wa-on)] focus:text-[var(--wa-text)]"><Megaphone className="h-5 w-5" />New offer</DropdownMenuItem>
              <DropdownMenuItem data-test="wa-number-open" onSelect={p.onNumber} className="h-10 gap-3 rounded-lg text-[15px] focus:bg-[var(--wa-on)] focus:text-[var(--wa-text)]"><Smartphone className="h-5 w-5" />Client chat number</DropdownMenuItem>
              <DropdownMenuItem onSelect={p.onRefresh} className="h-10 gap-3 rounded-lg text-[15px] focus:bg-[var(--wa-on)] focus:text-[var(--wa-text)]"><RefreshCw className="h-5 w-5" />Refresh</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" data-test="wa-new" aria-label="New offer" title="New offer" onClick={p.onStart} className="ml-1 hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--wa-green)] text-[var(--wa-on-green)] lg:flex">
            <NewOfferIcon />
          </button>
        </header>
      )}

      {p.job && <OfferLine job={p.job} onClose={p.onJobClose} />}

      {/* A phone shows the message on the next screen only, and who may be ticked depends on it: it is chosen here first. */}
      {p.selecting && (
        <label className="mx-4 mb-2 flex h-11 shrink-0 items-center gap-2 rounded-xl bg-[var(--wa-field)] pl-4 pr-2 text-sm text-[var(--wa-sub)] focus-within:ring-2 focus-within:ring-[var(--wa-green)] lg:hidden">
          Message
          <select data-test="wa-message" value={p.template} disabled={p.busy} onChange={(e) => p.onTemplate(e.target.value)} className="h-full min-w-0 flex-1 appearance-none truncate bg-[var(--wa-field)] text-base text-[var(--wa-text)] outline-none">
            {p.templates.map((t) => <option key={t.name} value={t.name}>{waTemplateLabel(t.name)} ▾</option>)}
          </select>
        </label>
      )}

      {p.selecting && <WaForward template={p.templates.find((t) => t.name === p.template) ?? null} whatsapp={p.whatsapp} />}

      <div role="tablist" aria-label="Whose chats" className="flex shrink-0 px-4">
        {(["clients", "leads"] as const).map((key) => (
          <button key={key} type="button" role="tab" data-test={`wa-section-${key}`} aria-selected={p.section === key} disabled={p.busy} onClick={() => p.setSection(key)}
            className={`mb-2.5 flex h-10 flex-1 items-center justify-center gap-1.5 border-b-2 text-[15px] font-medium ${p.section === key ? "border-[var(--wa-green)] text-[var(--wa-fresh)]" : "border-[var(--wa-line)] text-[var(--wa-sub)]"}`}>
            {key === "clients" ? "Clients" : "Leads"}<span className="text-[13px] font-normal">{p.counts[key]}</span>
            {p.section !== key && p.unreadThere > 0 && <span aria-label="New answers" className="h-2 w-2 rounded-full bg-[var(--wa-green)]" />}
          </button>
        ))}
      </div>
      <div className="shrink-0 px-4">
        <label className="flex h-10 items-center gap-3 rounded-full bg-[var(--wa-field)] px-4 text-[var(--wa-sub)] focus-within:ring-2 focus-within:ring-[var(--wa-green)]">
          {p.search ? <button type="button" aria-label="Clear search" onClick={() => p.setSearch("")} className="-ml-1 flex h-7 w-7 shrink-0 items-center justify-center"><ArrowLeft className="h-5 w-5 text-[var(--wa-fresh)]" /></button> : <Search className="h-[18px] w-[18px] shrink-0" />}
          <input data-test="wa-search" value={p.search} onChange={(e) => p.setSearch(e.target.value)} placeholder="Search name or number" aria-label="Search clients" className="h-full min-w-0 flex-1 bg-transparent text-base text-[var(--wa-text)] outline-none placeholder:text-[var(--wa-sub)] md:text-[15px]" />
        </label>
        <div role="group" aria-label="Filter chats" className="flex flex-wrap items-center gap-2 py-2.5">
          {chips.map(([key, label, count]) => (
            <button key={key} type="button" data-test={`wa-filter-${key}`} aria-pressed={p.filter === key} onClick={() => p.setFilter(key)}
              className={`h-8 rounded-full border px-3 text-sm font-medium ${p.filter === key ? "border-transparent bg-[var(--wa-chip)] text-[var(--wa-chip-text)]" : "border-[var(--wa-line)] text-[var(--wa-sub)] hover:bg-[var(--wa-hover)]"}`}>
              {label}{count > 0 && <span className="ml-1 text-xs">{count}</span>}
            </button>
          ))}
          <select data-test="wa-sort" aria-label="Order of the list" value={p.selecting && p.sort === "chats" ? "old" : p.sort} disabled={p.busy} onChange={(e) => p.setSort(e.target.value as WaSort)}
            className="ml-auto h-8 appearance-none rounded-full border border-[var(--wa-line)] bg-[var(--wa-panel)] px-3 text-base text-[var(--wa-sub)] outline-none focus:ring-2 focus:ring-[var(--wa-green)] md:text-sm">
            {!p.selecting && <option value="chats">Latest chats ▾</option>}
            <option value="old">Old to new ▾</option>
            <option value="new">New to old ▾</option>
          </select>
        </div>
      </div>

      {p.selecting && p.most > 0 && (
        <div role="group" aria-label="How many people" className="flex shrink-0 flex-wrap gap-1.5 px-4 pb-2.5">
          <input data-test="wa-count" inputMode="numeric" value={typed !== "" && Number(typed) === p.picked.size ? typed : ""} disabled={p.busy} placeholder="How many?" aria-label="How many people to select"
            onChange={(e) => { const digits = e.target.value.replace(/\D/g, ""); const n = Math.min(Number(digits), p.most); setTyped(digits && String(n)); p.onCount(n); }}
            className="h-10 w-[104px] rounded-full bg-[var(--wa-field)] px-4 text-base outline-none placeholder:text-sm placeholder:text-[var(--wa-sub)] focus:ring-2 focus:ring-[var(--wa-green)]" />
          {counts.map((n) => (
            <button key={n} type="button" data-test={`wa-count-${n}`} aria-pressed={p.picked.size === n} disabled={p.busy} onClick={() => { setTyped(""); p.onCount(n); }}
              className={`h-10 min-w-11 rounded-full border px-3 text-sm font-medium ${p.picked.size === n ? "border-transparent bg-[var(--wa-chip)] text-[var(--wa-chip-text)]" : "border-[var(--wa-line)] text-[var(--wa-sub)] hover:bg-[var(--wa-hover)]"}`}>{n}</button>
          ))}
        </div>
      )}

      {p.selecting && p.copied > 0 && (
        <div data-test="wa-copied" className="flex shrink-0 items-center gap-2 px-5 pb-1 text-sm text-[var(--wa-sub)]">
          <span className="min-w-0 flex-1">{p.copied} already copied</span>
          <button type="button" data-test="wa-uncopy" onClick={p.onUncopy} className="h-10 rounded-full px-3 font-medium text-[var(--wa-fresh)] hover:bg-[var(--wa-hover)]">Allow again</button>
        </div>
      )}

      <div data-test="wa-list" className="wa-scroll min-h-0 flex-1 overflow-y-auto px-2.5 pb-24 lg:pb-3" onScroll={(e) => { const t = e.currentTarget; if (t.scrollHeight - t.scrollTop - t.clientHeight < 600 && shown < p.chats.length) setShown((n) => n + PAGE); }}>
        {p.notice && (
          <div data-test="wa-locked" className="mb-1 flex items-center gap-3.5 rounded-xl px-2.5 py-2.5">
            <span className={`flex h-[49px] w-[49px] shrink-0 items-center justify-center rounded-full ${p.notice.bad ? "bg-[var(--wa-bad)] text-[var(--wa-panel)]" : "bg-[var(--wa-chip)] text-[var(--wa-chip-text)]"}`}><Lock className="h-5 w-5" /></span>
            <div className="min-w-0"><p className="text-base">{p.notice.title}</p><p className="text-sm text-[var(--wa-sub)]">{p.notice.text}</p></div>
          </div>
        )}
        {p.section === "leads" && !p.selecting && !p.search && (
          <button type="button" data-test="wa-photo" onClick={p.onPhoto} className="flex h-[72px] w-full items-center gap-3.5 rounded-xl px-2.5 text-left hover:bg-[var(--wa-hover)]">
            <span className="flex h-[49px] w-[49px] shrink-0 items-center justify-center rounded-full bg-[var(--wa-green)] text-[var(--wa-on-green)]"><Camera className="h-6 w-6" /></span>
            <span className="min-w-0"><span className="block text-base">Add leads from a photo</span><span className="block truncate text-sm text-[var(--wa-sub)]">A page of your enquiry book</span></span>
          </button>
        )}
        {p.loading && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-[var(--wa-sub)]" />}
        {p.chats.length === 0 && !p.loading && (
          <p className="px-6 py-14 text-center text-sm text-[var(--wa-sub)]">
            {p.total === 0 ? (p.section === "leads" ? "Leads who have not bought yet will show here." : "Clients you sell to will show here.") : p.search ? "No chats found." : p.filter === "unread" ? "No unread chats." : "No replies yet."}
          </p>
        )}
        <ul>
          {p.chats.slice(0, shown).map((c) => {
            const got = p.selecting ? waWhyNot(c, p.template) : null;
            const on = p.picked.has(c.phone);
            const last = c.last;
            return (
              <li key={c.phone}>
                <button type="button" data-test="wa-client" {...(p.selecting ? { role: "checkbox", "aria-checked": on } : { "aria-current": p.open === c.phone })} disabled={p.selecting && (!!got || p.busy || (p.full && !on))}
                  onClick={() => (p.selecting ? p.onToggle(c.phone) : p.onOpen(c.phone))}
                  className={`flex h-[72px] w-full items-center gap-3.5 rounded-xl px-2.5 text-left disabled:cursor-default ${got ? "opacity-60" : ""} ${!p.selecting && p.open === c.phone ? "bg-[var(--wa-on)]" : "enabled:hover:bg-[var(--wa-hover)]"}`}>
                  {p.selecting && <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border-2 ${on ? "border-[var(--wa-green)] bg-[var(--wa-green)] text-[var(--wa-on-green)]" : "border-[var(--wa-sub)]"}`}>{on && <Check className="h-4 w-4" strokeWidth={3} />}</span>}
                  <WaAvatar phone={c.phone} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      {p.serials?.has(c.phone) && <span data-test="wa-serial" className="shrink-0 text-sm tabular-nums text-[var(--wa-sub)]">{p.serials.get(c.phone)}</span>}
                      <span className="min-w-0 flex-1 truncate text-base">{c.name || (c.lead ? formatPhoneDisplay(c.phone) : "Client")}</span>
                      {last && <span className={`shrink-0 text-xs ${c.unread ? "font-medium text-[var(--wa-fresh)]" : "text-[var(--wa-sub)]"}`}>{waListTime(last.atMs, now)}</span>}
                    </span>
                    <span className="mt-0.5 flex h-5 items-center gap-1 text-sm text-[var(--wa-sub)]">
                      {last?.status && <WaTicks status={last.status} />}
                      <span className="min-w-0 flex-1 truncate">{got ? got : last?.status === "failed" ? "Not sent" : last ? waPlain(last.text) : c.lead && !c.name ? "No message yet" : formatPhoneDisplay(c.phone)}</span>
                      {c.unread > 0 && <span data-test="wa-unread" className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--wa-green)] px-1.5 text-xs font-semibold text-[var(--wa-on-green)]">{c.unread}</span>}
                    </span>
                  </span>
                </button>

              </li>
            );
          })}
        </ul>
      </div>

      {/* On a phone the button sits at the thumb, bottom right, as on WhatsApp itself (owner, 2026-12-29). */}
      {!p.selecting && (
        <button type="button" data-test="wa-new-phone" aria-label="New offer" onClick={p.onStart} className="absolute bottom-5 right-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--wa-green)] text-[var(--wa-on-green)] shadow-lg lg:hidden"><NewOfferIcon /></button>
      )}
      {p.selecting && p.picked.size > 0 && (
        <button type="button" data-test="wa-next" aria-label="See the message" onClick={p.onReview} className="absolute bottom-5 right-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--wa-green)] text-[var(--wa-on-green)] shadow-lg lg:hidden"><ArrowRight className="h-6 w-6" /></button>
      )}
    </section>
  );
}
