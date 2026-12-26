/** The right side of WhatsApp: the chat with one client, or the new offer for many. The bar at the bottom picks one approved message: WhatsApp allows no other first word. */
import { ArrowLeft, Check, ChevronDown, Loader2, Megaphone, MessageCircle, Plus, SendHorizontal } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DropdownMenuRadioItem as RadioItem } from "@radix-ui/react-dropdown-menu";
import { formatPhoneDisplay, getWhatsAppUrl } from "@/utils/phone";
import { waDay, waHasGot, waPlain, waTime, type WaChat } from "@/utils/waChats";
import { fillWaBody, waTemplateLabel, waValues, type WaTemplate } from "@/utils/waOffers";
import { WaAvatar, WaBubble, WaChip, WA_ICON_BUTTON } from "./WaParts";

interface Props {
  /** One client's chat, or null while an offer for many is made. */
  chat: WaChat | null;
  many: { count: number; names: string } | null;
  templates: WaTemplate[]; template: WaTemplate | null; mediaUrl: string; salesName: string; firstName: string;
  progress: { done: number; all: number } | null;
  onBack: () => void; onTemplate: (name: string) => void; onSend: () => void;
}

export default function WaChatPane({ chat, many, templates, template, mediaUrl, salesName, firstName, progress, onBack, onTemplate, onSend }: Props) {
  const now = Date.now();
  const messages = chat?.messages ?? [];
  const got = !!chat && !!template && waHasGot(chat, template.name);
  const count = chat ? 1 : many?.count ?? 0;
  const canSend = !!template && !got && count > 0 && !progress;

  // A chat opens at its newest message, as WhatsApp does.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [chat?.phone, messages.length, template?.name]);

  return (
    <section aria-label={chat ? `Chat with ${chat.name || "client"}` : "New offer"} data-test="wa-pane" className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--wa-panel)]">
      <header className="flex h-16 shrink-0 items-center gap-3 px-2 lg:px-4">
        <button type="button" data-test="wa-back" aria-label="Back" onClick={onBack} disabled={!!progress} className={`${WA_ICON_BUTTON} lg:hidden`}><ArrowLeft className="h-6 w-6" /></button>
        {chat ? <WaAvatar phone={chat.phone} size={40} /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--wa-chip)] text-[var(--wa-chip-text)]"><Megaphone className="h-5 w-5" /></span>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-medium">{chat ? chat.name || "Client" : count === 0 ? "New offer" : `${count} ${count === 1 ? "client" : "clients"}`}</h2>
          <p className="truncate text-[13px] text-[var(--wa-sub)]">{chat ? formatPhoneDisplay(chat.phone) : many?.names || "Select clients from the list"}</p>
        </div>
        {chat && (
          <a data-test="wa-own" href={getWhatsAppUrl(chat.phone)} target="_blank" rel="noreferrer" aria-label="Open in my WhatsApp" title="Open in my WhatsApp" className="flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-full px-2.5 text-sm font-medium text-[var(--wa-fresh)] hover:bg-[var(--wa-hover)]">
            <MessageCircle className="h-5 w-5" /><span className="hidden sm:inline">Open in my WhatsApp</span>
          </a>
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
          {template && !got && (
            <>
              <WaChip>Preview. Not sent yet.</WaChip>
              <WaBubble test="wa-preview" out text={fillWaBody(template.body, waValues(chat ? chat.name : firstName || "Client name", salesName))} template={template} mediaUrl={mediaUrl} />
            </>
          )}
        </div>
      </div>

      <footer className="shrink-0 bg-[var(--wa-wall)] px-3 pb-3 pt-1">
        <div className="flex min-h-[52px] items-center gap-1 rounded-full bg-[var(--wa-field)] p-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" data-test="wa-template" disabled={!!progress} aria-label="Choose a message" className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full pl-2 pr-3 text-left hover:bg-[var(--wa-hover)]">
                <Plus className="h-6 w-6 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-[15px]">{template ? waTemplateLabel(template.name) : "Choose a message"}{got && <span className="text-[var(--wa-sub)]"> · Already sent</span>}</span>
                <ChevronDown className="h-5 w-5 shrink-0 text-[var(--wa-sub)]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="wa wa-scroll max-h-[50vh] w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-2xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-2">
              <DropdownMenuRadioGroup value={template?.name ?? ""} onValueChange={onTemplate}>
                {templates.map((t) => (
                  <RadioItem key={t.name} value={t.name} data-test="wa-template-item" className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-[var(--wa-on)]">
                    <span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{waTemplateLabel(t.name)}</span><span className="block truncate text-[13px] text-[var(--wa-sub)]">{waPlain(t.body).replace(/\{\{1\}\}/g, "client").replace(/\{\{2\}\}/g, () => salesName || "you")}</span></span>
                    {t.name === template?.name && <Check className="h-5 w-5 shrink-0 text-[var(--wa-fresh)]" />}
                  </RadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {progress && <span data-test="wa-progress" className="shrink-0 px-2 text-sm text-[var(--wa-sub)]">{progress.done} of {progress.all}</span>}
          <button type="button" data-test="wa-send" aria-label={count > 1 ? `Send to ${count} clients` : "Send"} onClick={onSend} disabled={!canSend}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${canSend || progress ? "bg-[var(--wa-green)] text-[var(--wa-on-green)]" : "text-[var(--wa-sub)]"}`}>
            {progress ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal className="h-5 w-5" />}
          </button>
        </div>
      </footer>
    </section>
  );
}
