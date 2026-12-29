/** Small pieces of the WhatsApp page: the client's picture, the ticks, a message as WhatsApp draws it. */
import { AlertCircle, Check, CheckCheck, Clock3, ExternalLink, ImageIcon, Play, Reply } from "lucide-react";
import { waBold } from "@/utils/waChats";
import { waMediaFor, type WaStatus, type WaTemplate } from "@/utils/waOffers";

export const WA_ICON_BUTTON = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--wa-on)]";

export function WaAvatar({ phone, size = 49 }: { phone: string; size?: number }) {
  return (
    <span aria-hidden className={`wa-tint-${Number(phone.slice(-2)) % 6 || 0} flex shrink-0 items-center justify-center rounded-full`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: size * 0.45 }}><circle cx="12" cy="8" r="4.2" /><path d="M12 13.6c-4.3 0-8 2.2-8 5.1V20h16v-1.3c0-2.9-3.7-5.1-8-5.1z" /></svg>
    </span>
  );
}

const SAYS: Record<WaStatus, string> = { queued: "Sending", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not sent" };
export function WaTicks({ status, className = "h-4 w-4" }: { status: WaStatus; className?: string }) {
  const Icon = status === "queued" ? Clock3 : status === "failed" ? AlertCircle : status === "sent" ? Check : CheckCheck;
  const colour = status === "read" ? "text-[var(--wa-tick)]" : status === "failed" ? "text-[var(--wa-bad)]" : "";
  return <Icon role="img" aria-label={SAYS[status]} className={`inline-block shrink-0 ${colour} ${className}`} />;
}

export const WaText = ({ text }: { text: string }) => <>{waBold(text).map((p, i) => (p.bold ? <strong key={i} className="font-semibold">{p.text}</strong> : p.text))}</>;

interface BubbleProps { out: boolean; text: string; time?: string; status?: WaStatus | null; error?: string | null; template?: WaTemplate | null; mediaUrl?: string; test?: string }

export function WaBubble({ out, text, time, status, error, template, mediaUrl, test }: BubbleProps) {
  const media = template?.header === "VIDEO" || template?.header === "IMAGE";
  const Icon = template?.header === "IMAGE" ? ImageIcon : Play;
  const back = out ? "bg-[var(--wa-out)]" : "bg-[var(--wa-in)]";
  // The picture or video the client gets: the message's own picture first, else the member's link (as the send does).
  const link = media && template ? waMediaFor(template.name, mediaUrl ?? "") : null;
  return (
    <div data-test={test} className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div className={`relative max-w-[85%] sm:max-w-[340px] ${media ? "w-[340px]" : ""}`}>
        <svg aria-hidden viewBox="0 0 8 13" className={`absolute top-0 h-[13px] w-2 ${out ? "-right-2 text-[var(--wa-out)]" : "-left-2 -scale-x-100 text-[var(--wa-in)]"}`}><path fill="currentColor" d="M0 0h6.5c1.3 0 2 1.5 1.1 2.5L0 12z" /></svg>
        <div className={`overflow-hidden rounded-lg shadow-[0_1px_.5px_rgba(11,20,26,.13)] ${back} ${out ? "rounded-tr-none" : "rounded-tl-none"}`}>
          {media && (
            <div className="p-[3px] pb-0">
              {template?.header === "IMAGE" && link
                ? <img data-test="wa-picture" src={link} alt="" loading="lazy" className="block w-full rounded-md bg-black/10" />
                : template?.header === "VIDEO" && link
                ? <video src={link} controls playsInline preload="metadata" className="aspect-video w-full rounded-md bg-black" />
                : <div className="flex aspect-video w-full items-center justify-center rounded-md bg-black/20"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white"><Icon className="h-6 w-6" /></span></div>}
            </div>
          )}
          <div className="px-[9px] pb-[7px] pt-1.5 text-[14.2px] leading-[19px]">
            {template?.headerText && <p className="mb-1 font-semibold">{template.headerText}</p>}
            <p className="whitespace-pre-line break-words"><WaText text={text} /></p>
            {template?.footer && <p className="mt-1 text-[13px] text-[var(--wa-meta)]">{template.footer}</p>}
            {(time || status) && <p className="-mb-0.5 mt-0.5 flex items-center justify-end gap-1 text-[11px] leading-[15px] text-[var(--wa-meta)]">{time}{status && <WaTicks status={status} className="h-[15px] w-[15px]" />}</p>}
          </div>
          {out && template?.buttons.map((b, i) => {
            const Mark = i === template.linkButton ? ExternalLink : Reply;
            return <p key={b} className="flex items-center justify-center gap-1.5 border-t border-[var(--wa-line)] py-2.5 text-[14.2px] text-[var(--wa-link)]"><Mark className="h-4 w-4" />{b}</p>;
          })}
        </div>
        {status === "failed" && error && <p className="mt-1 break-words text-right text-xs text-[var(--wa-bad)]">{error}</p>}
      </div>
    </div>
  );
}

export const WaChip = ({ children }: { children: React.ReactNode }) => (
  <p className="mx-auto my-3 w-fit rounded-lg bg-[var(--wa-in)] px-3 py-1.5 text-[12.5px] leading-[17px] text-[var(--wa-sub)] shadow-[0_1px_.5px_rgba(11,20,26,.13)]">{children}</p>
);
