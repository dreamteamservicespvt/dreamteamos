/**
 * The bar at the bottom of a chat, as in WhatsApp (owner, 2026-12-26): + brings the ready messages, the rest is "Type a message".
 *
 * WhatsApp takes the salesperson's own words from the company's number only within 24 hours of the client's last answer. Outside
 * that time the words are not lost: they go from her own WhatsApp. An offer for many clients is always a ready message.
 */
import { DropdownMenuRadioItem as RadioItem } from "@radix-ui/react-dropdown-menu";
import { Check, Loader2, Plus, SendHorizontal, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getWhatsAppUrl } from "@/utils/phone";
import { waPlain } from "@/utils/waChats";
import { WA_TEXT_MAX, waTemplateLabel, type WaTemplate } from "@/utils/waOffers";
import { WA_ICON_BUTTON } from "./WaParts";

interface Props {
  /** The client's number, or null for an offer to many: then nothing can be typed. */
  phone: string | null; mayType: boolean;
  templates: WaTemplate[]; template: WaTemplate | null; got: string | null; salesName: string; count: number; canSend: boolean; limit: string | null;
  progress: { done: number; all: number } | null;
  /** The ready message in words for this client, while the company's number does not send yet: it can go from her own WhatsApp. */
  ownWords: string | null;
  onTemplate: (name: string) => void; onDrop: () => void; onSend: () => void; onText: (text: string, key: string) => Promise<boolean>;
}

const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, "0")}`;

export default function WaComposer({ phone, mayType, templates, template, got, salesName, count, canSend, limit, progress, ownWords, onTemplate, onDrop, onSend, onText }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  /** One per message: it changes only when the words change, so pressing twice is the same message. */
  const key = useRef(newKey());
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const b = box.current; if (b) { b.style.height = "0"; b.style.height = `${Math.min(b.scrollHeight, 132)}px`; } }, [text, template]);

  const words = text.trim();
  const typing = !!phone && !template;
  const ready = typing ? !!words && mayType && !busy : canSend;
  const closed = typing && !!words && !mayType;

  const go = async () => {
    if (!ready) return;
    if (!typing) return onSend();
    setBusy(true);
    const went = await onText(words, key.current);
    setBusy(false);
    if (went) { setText(""); key.current = newKey(); }
  };

  return (
    <footer className="shrink-0 bg-[var(--wa-wall)] px-3 pb-3 pt-1">
      {closed && (
        <div data-test="wa-closed" role="status" className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-[var(--wa-pop)] px-4 py-3 text-sm">
          <p className="min-w-[200px] flex-1 text-[var(--wa-sub)]">WhatsApp allows your own words here for 24 hours after the client writes. Send a ready message with +, or send this from your WhatsApp.</p>
          <a data-test="wa-own-text" href={getWhatsAppUrl(phone!, words)} target="_blank" rel="noreferrer" className="flex h-10 shrink-0 items-center rounded-full bg-[var(--wa-chip)] px-4 font-medium text-[var(--wa-chip-text)]">Send from my WhatsApp</a>
        </div>
      )}
      {limit && <p data-test="wa-limit" role="status" className="mb-2 rounded-2xl bg-[var(--wa-pop)] px-4 py-3 text-sm text-[var(--wa-bad)]">{limit}</p>}
      {phone && ownWords && (
        <div data-test="wa-own-ready" role="status" className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-[var(--wa-pop)] px-4 py-3 text-sm">
          <p className="min-w-[200px] flex-1 text-[var(--wa-sub)]">The company number does not send yet. This opens your WhatsApp with the words ready. Add the video there, then press Send.</p>
          <a data-test="wa-own-ready-link" href={getWhatsAppUrl(phone, ownWords)} target="_blank" rel="noreferrer" className="flex h-10 shrink-0 items-center rounded-full bg-[var(--wa-chip)] px-4 font-medium text-[var(--wa-chip-text)]">Send from my WhatsApp</a>
        </div>
      )}
      <div className="flex min-h-[52px] items-end gap-1 rounded-[26px] bg-[var(--wa-field)] p-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" data-test="wa-template" disabled={!!progress || busy} aria-label="Ready messages" title="Ready messages" className={WA_ICON_BUTTON}><Plus className="h-6 w-6" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="wa wa-scroll max-h-[50vh] w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-2xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-2">
            <DropdownMenuRadioGroup value={template?.name ?? ""} onValueChange={onTemplate}>
              {templates.map((t) => (
                <RadioItem key={t.name} value={t.name} data-test="wa-template-item" className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 outline-none data-[highlighted]:bg-[var(--wa-on)]">
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px]">{waTemplateLabel(t.name)}</span><span className="block truncate text-[13px] text-[var(--wa-sub)]">{waPlain(t.body).replace(/\{\{1\}\}/g, "client").replace(/\{\{2\}\}/g, () => salesName || "you").replace(/\{\{3\}\}/g, "your number")}</span></span>
                  {t.name === template?.name && <Check className="h-5 w-5 shrink-0 text-[var(--wa-fresh)]" />}
                </RadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {typing ? (
          <textarea ref={box} data-test="wa-text" rows={1} value={text} maxLength={WA_TEXT_MAX} disabled={busy} placeholder="Type a message" aria-label="Type a message"
            onChange={(e) => { setText(e.target.value); key.current = newKey(); }}
            onKeyDown={(e) => {
              // Enter sends on a computer, as WhatsApp Web does; on a phone it is a new line.
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !window.matchMedia("(pointer: fine)").matches) return;
              e.preventDefault();
              void go();
            }}
            className="wa-scroll min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-2 text-base leading-6 outline-none placeholder:text-[var(--wa-sub)] lg:text-[15px]" />
        ) : (
          <div className="flex h-10 min-w-0 flex-1 items-center gap-1 pl-1">
            <span data-test="wa-chosen" className="min-w-0 truncate text-[15px]">{template ? waTemplateLabel(template.name) : "Choose a message"}{got && <span className="text-[var(--wa-sub)]"> · {got}</span>}</span>
            {phone && <button type="button" data-test="wa-drop" aria-label="Remove this message" title="Remove" disabled={!!progress} onClick={onDrop} className={WA_ICON_BUTTON}><X className="h-5 w-5" /></button>}
          </div>
        )}
        {progress && <span data-test="wa-progress" className="shrink-0 self-center px-2 text-sm text-[var(--wa-sub)]">{progress.done} of {progress.all}</span>}
        <button type="button" data-test="wa-send" aria-label={count > 1 ? `Send to ${count} people` : "Send"} onClick={() => void go()} disabled={!ready}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${ready || progress || busy ? "bg-[var(--wa-green)] text-[var(--wa-on-green)]" : "text-[var(--wa-sub)]"}`}>
          {progress || busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal className="h-5 w-5" />}
        </button>
      </div>
    </footer>
  );
}
