/** A published new ID card, inside the app: the same 3D card the scan opens, and its downloads. */
import { useState } from "react";
import { Copy, ExternalLink, FileImage, FileText, Loader2 } from "lucide-react";
import IdCard3D from "@/components/idcard/IdCard3D";
import { useToast } from "@/hooks/use-toast";
import { ID_VERIFY_ORIGIN } from "@/utils/idCard";
import { CARD_ART_MM, drawCardBack, drawCardFront } from "@/utils/idCardArt";
import { savePdf, savePng } from "@/utils/idCardExport";
import { cardPath, indiaToday, isCardValid, type PublicIdCard } from "@/utils/publicIdCard";

const secondary = "inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-40";

export default function NewIdCardPanel({ card }: { card: PublicIdCard }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"png" | "pdf" | null>(null);
  const url = `${ID_VERIFY_ORIGIN}${cardPath(card.employeeId)}`;
  const valid = isCardValid(card, indiaToday());

  const download = async (kind: "png" | "pdf") => {
    setBusy(kind);
    try {
      // 3 times the template: about 900 dots per inch on the printed card.
      const [front, back] = [document.createElement("canvas"), document.createElement("canvas")];
      await Promise.all([drawCardFront(front, card, 3), drawCardBack(back, card, 3)]);
      if (kind === "png") savePng(front, back, card.name, 3); else savePdf(front, back, card.name, CARD_ART_MM);
      toast({ title: "Downloaded", description: `${card.name}'s ID card saved as ${kind.toUpperCase()}.` });
    } catch {
      toast({ title: "Error", description: `Could not make the ${kind.toUpperCase()}. Upload the photo again and retry.`, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-test="new-id-card-panel">
      <div className="flex flex-col items-center gap-3 overflow-hidden rounded-xl bg-muted/40 px-4 py-8">
        <IdCard3D card={card} ended={!valid} />
        <p className="text-xs text-muted-foreground" aria-hidden>Tap the card to turn it</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button onClick={() => download("png")} disabled={!!busy} data-test="download-id-png"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
          {busy === "png" ? <Loader2 size={15} className="animate-spin" /> : <FileImage size={15} />} Download PNG
        </button>
        <button onClick={() => download("pdf")} disabled={!!busy} data-test="download-id-pdf" className={secondary}>
          {busy === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} Download PDF
        </button>
        <a href={url} target="_blank" rel="noreferrer" className={secondary} data-test="open-public-card"><ExternalLink size={15} /> Open the public card</a>
        <button className={secondary} onClick={() => {
          navigator.clipboard.writeText(url)
            .then(() => toast({ title: "Link copied" }))
            .catch(() => toast({ title: "Could not copy the link", variant: "destructive" }));
        }}><Copy size={15} /> Copy link</button>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        Anyone can open this card without a login: point a phone camera at the QR on the back. They see everything printed on it, the phone numbers too. The PDF prints at the real card size (54 × 90 mm).
      </p>
    </div>
  );
}
