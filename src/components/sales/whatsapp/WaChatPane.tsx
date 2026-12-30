/** The right side of WhatsApp: the chat with one client, or the new offer for many. */
import { ArrowLeft, BellOff, Image as ImageIcon, Megaphone, MessageCircle, MoreVertical, Phone, Smartphone } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatPhoneDisplay, getCallUrl, getWhatsAppUrl } from "@/utils/phone";
import { waCanType, waDay, waTime, waWhyNot, type WaChat } from "@/utils/waChats";
import { fillWaBody, WA_TEMPLATE_IMAGES, waForwardText, waValues, type WaTemplate } from "@/utils/waOffers";
import { useWaForward } from "@/hooks/useWaForward";
import WaComposer from "./WaComposer";
import { WaAvatar, WaBubble, WaChip, WA_ICON_BUTTON } from "./WaParts";

const OWN_ITEM = "min-h-12 cursor-pointer gap-3 rounded-lg text-[15px] focus:bg-[var(--wa-on)] focus:text-[var(--wa-text)]";

interface Props {
  /** One client's chat, or null while an offer for many is made. */
  chat: WaChat | null;
  many: { count: number; names: string } | null;
  templates: WaTemplate[]; template: WaTemplate | null; mediaUrl: string; salesName: string; whatsapp: string; firstName: string;
  progress: { done: number; all: number } | null;
  /** The company's number does not send yet. */
  locked: boolean;
  /** Why no ready message goes out any more today, or null. Her own words still go. */
  limit: string | null;
  onBack: () => void; onTemplate: (name: string) => void; onDrop: () => void; onSend: () => void;
  onText: (text: string, key: string) => Promise<boolean>;
  onStop: (phone: string, on: boolean) => void;
  /** Shows the number a client reaches from her offers. */
  onNumber: () => void;
}

export default function WaChatPane({ chat, many, templates, template, mediaUrl, salesName, whatsapp, firstName, progress, locked, limit, onBack, onTemplate, onDrop, onSend, onText, onStop, onNumber }: Props) {
  const now = Date.now();
  const messages = chat?.messages ?? [];
  const got = chat && template ? waWhyNot(chat, template.name) : null;
  const count = chat ? 1 : many?.count ?? 0;
  const canSend = !!template && !got && count > 0 && !progress && !limit;

  // From her own WhatsApp: the message she attached, else the one with the team's picture, else the first.
  const offer = !chat ? null : template ?? templates.find((t) => WA_TEMPLATE_IMAGES[t.name]) ?? templates[0] ?? null;
  const { forward, ready, picture } = useWaForward(offer, whatsapp);

  // A chat opens at its newest message, as WhatsApp does.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [chat?.phone, messages.length, template?.name]);

  return (
    <section aria-label={chat ? `Chat with ${chat.name || "client"}` : "New offer"} data-test="wa-pane" className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--wa-panel)]">
      <header className="flex h-16 shrink-0 items-center gap-2 px-2 sm:gap-3 lg:px-4">
        <button type="button" data-test="wa-back" aria-label="Back" onClick={onBack} disabled={!!progress} className={`${WA_ICON_BUTTON} lg:hidden`}><ArrowLeft className="h-6 w-6" /></button>
        {chat ? <WaAvatar phone={chat.phone} size={40} /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--wa-chip)] text-[var(--wa-chip-text)]"><Megaphone className="h-5 w-5" /></span>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-medium">{chat ? chat.name || (chat.lead ? "Lead" : "Client") : count === 0 ? "New offer" : `${count} ${count === 1 ? "person" : "people"}`}</h2>
          <p className="truncate text-[13px] text-[var(--wa-sub)]">{chat ? formatPhoneDisplay(chat.phone) : many?.names || "Select people from the list"}</p>
        </div>
        {chat && (
          <div className="flex shrink-0 items-center text-[var(--wa-text)]">
            <a data-test="wa-call" href={getCallUrl(chat.phone)} aria-label="Call" title="Call" className={WA_ICON_BUTTON}><Phone className="h-[22px] w-[22px]" /></a>
            {offer && !chat.stopped ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><button type="button" data-test="wa-own" aria-label="Send from my WhatsApp" title="Send from my WhatsApp" className={WA_ICON_BUTTON}><MessageCircle className="h-[22px] w-[22px]" /></button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="wa w-[min(300px,calc(100vw-24px))] rounded-2xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-2">
                  {picture && <DropdownMenuItem data-test="wa-own-picture" disabled={!ready} onSelect={() => void forward()} className={OWN_ITEM}><ImageIcon className="h-5 w-5 shrink-0" /><span>Picture and text<span className="block text-[13px] text-[var(--wa-sub)]">Choose this client in WhatsApp</span></span></DropdownMenuItem>}
                  <DropdownMenuItem asChild className={OWN_ITEM}><a data-test="wa-own-text-link" href={getWhatsAppUrl(chat.phone, waForwardText(offer, whatsapp, chat.name || "Sir/Madam"))} target="_blank" rel="noreferrer"><MessageCircle className="h-5 w-5 shrink-0" /><span>Text only<span className="block text-[13px] text-[var(--wa-sub)]">Opens this client's chat</span></span></a></DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <a data-test="wa-own" href={getWhatsAppUrl(chat.phone)} target="_blank" rel="noreferrer" aria-label="Open in my WhatsApp" title="Open in my WhatsApp" className={WA_ICON_BUTTON}><MessageCircle className="h-[22px] w-[22px]" /></a>
            )}
          </div>
        )}
        {chat && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" data-test="wa-chat-menu" aria-label="More" className={WA_ICON_BUTTON}><MoreVertical className="h-6 w-6" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="wa min-w-52 rounded-2xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-2">
              <DropdownMenuItem data-test="wa-number-open" onSelect={onNumber} className="h-10 gap-3 rounded-lg text-[15px] focus:bg-[var(--wa-on)] focus:text-[var(--wa-text)]"><Smartphone className="h-5 w-5" />Client chat number</DropdownMenuItem>
              <DropdownMenuItem data-test="wa-stop" onSelect={() => onStop(chat.phone, !chat.stopped)} className="h-10 gap-3 rounded-lg text-[15px] focus:bg-[var(--wa-on)] focus:text-[var(--wa-text)]"><BellOff className="h-5 w-5" />{chat.stopped ? "Allow offers again" : "No more offers"}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      <div className="wa-wall min-h-0 flex-1">
        <div ref={box} data-test="wa-messages" className="wa-scroll h-full overflow-y-auto px-5 pb-5 pt-2 lg:px-[6%]">
          {messages.map((m, i) => (
            <Fragment key={m.id}>
              {(i === 0 || waDay(messages[i - 1].atMs, now) !== waDay(m.atMs, now)) && <WaChip>{waDay(m.atMs, now)}</WaChip>}
              <div className="mt-2"><WaBubble test={m.out ? "wa-out" : "wa-in"} out={m.out} text={m.text} time={waTime(m.atMs)} status={m.status} error={m.error} template={templates.find((t) => t.name === m.template)} mediaUrl={mediaUrl} /></div>
            </Fragment>
          ))}
          {chat?.stopped && <div data-test="wa-stopped"><WaChip>No more offers go to this person.</WaChip></div>}
          {template && !got && (
            <>
              <WaChip>Preview. Not sent yet.</WaChip>
              <WaBubble test="wa-preview" out text={fillWaBody(template.body, waValues(chat ? chat.name : firstName || "Client name", salesName, whatsapp))} template={template} mediaUrl={mediaUrl} />
            </>
          )}
        </div>
      </div>

      <WaComposer key={chat?.phone ?? "many"} phone={chat?.phone ?? null} mayType={!!chat && waCanType(chat, now)} templates={templates} template={template} got={got} salesName={salesName}
        count={count} canSend={canSend} limit={template && !got && !progress ? limit : null} progress={progress}
        ownWords={locked && chat && template ? fillWaBody(template.body, waValues(chat.name, salesName, whatsapp)) : null} onTemplate={onTemplate} onDrop={onDrop} onSend={onSend} onText={onText} />
    </section>
  );
}
