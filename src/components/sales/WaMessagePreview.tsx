import { ImageIcon, Play, Reply } from "lucide-react";
import { fillWaBody, type WaTemplate } from "@/utils/waOffers";

/** The message as the client sees it in WhatsApp. WhatsApp's own colours, in both themes: it is a picture of another app. */
export default function WaMessagePreview({ template, values, mediaUrl }: { template: WaTemplate; values: string[]; mediaUrl: string }) {
  const Icon = template.header === "IMAGE" ? ImageIcon : Play;
  return (
    <div data-test="wa-preview" className="rounded-2xl bg-[#efeae2] p-3 text-[#111b21]">
      <p className="mb-2 text-center text-xs font-semibold">Dream Team Services</p>
      <div className="max-w-[300px] overflow-hidden rounded-xl bg-white shadow-sm">
        {(template.header === "VIDEO" || template.header === "IMAGE") && (
          template.header === "VIDEO" && mediaUrl
            ? <video src={mediaUrl} controls preload="metadata" className="aspect-video w-full bg-black" />
            : (
              <div className="flex aspect-video w-full items-center justify-center bg-[#d1d7db]">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white"><Icon className="h-5 w-5" /></span>
              </div>
            )
        )}
        <div className="space-y-1.5 p-3 text-sm leading-snug">
          {template.headerText && <p className="font-semibold">{template.headerText}</p>}
          <p className="whitespace-pre-line break-words">{fillWaBody(template.body, values)}</p>
          {template.footer && <p className="text-xs text-[#667781]">{template.footer}</p>}
        </div>
        {template.buttons.map((b) => (
          <p key={b} className="flex items-center justify-center gap-1.5 border-t border-[#e9edef] py-2.5 text-sm font-medium text-[#027eb5]"><Reply className="h-4 w-4" />{b}</p>
        ))}
      </div>
    </div>
  );
}
