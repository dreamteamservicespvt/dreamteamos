/**
 * The offer from the salesperson's own WhatsApp (owner, 2026-12-30): the company's number stops at the day's limit, hers does not.
 * The phone's share window takes the picture and the words together to WhatsApp, where she picks the clients. A page cannot see whom she picked.
 */
import { useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { WA_TEMPLATE_IMAGES, waForwardText, type WaTemplate } from "@/utils/waOffers";

export function useWaForward(template: WaTemplate | null, whatsapp: string) {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  // The team's pictures live on this site. Loaded before the tap: a phone opens its share window only straight after one.
  const path = template && WA_TEMPLATE_IMAGES[template.name] ? new URL(WA_TEMPLATE_IMAGES[template.name]).pathname : "";
  useEffect(() => {
    let on = true;
    setFile(null);
    if (path) fetch(path).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (on && b?.type.startsWith("image/")) setFile(new File([b], "offer.jpg", { type: b.type })); }).catch(() => undefined);
    return () => { on = false; };
  }, [path]);
  const forward = async () => {
    if (!template) return;
    const text = waForwardText(template, whatsapp);
    // Some iPhones hand over the picture only: then she pastes the words.
    const copied = navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
    if (file && navigator.canShare?.({ files: [file], text })) {
      try {
        await navigator.share({ files: [file], text });
        if (await copied) toast({ title: "Text missing in WhatsApp?", description: "It is copied. Paste it under the picture." });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return; // she closed the window
      }
    }
    if (file) {
      const a = document.createElement("a");
      a.href = path; a.download = "offer.jpg"; a.click();
      toast({ title: "Picture saved", description: "Add it in WhatsApp. The text is ready there." });
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  return { forward, ready: !path || !!file, picture: !!path };
}
