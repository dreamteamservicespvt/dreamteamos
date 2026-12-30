import { useEffect, useRef, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { ART, downloadCertificate, drawCertificate, weekWords } from "@/utils/certificateArt";
import type { Certificate } from "@/utils/dailyStreak";

/** One certificate, seen and downloaded (2026-12-30). The picture on screen and the file are the same drawing. */
export default function CertificateDialog({ cert, photo = null, onClose, preview = false }: { cert: Certificate; photo?: string | null; onClose: () => void; preview?: boolean }) {
  const { toast } = useToast();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"drawing" | "ready" | "failed">("drawing");
  const [saving, setSaving] = useState<"png" | "pdf" | null>(null);

  useEffect(() => {
    let live = true;
    // Drawn apart and copied when whole, so a second opening never paints over the first.
    const own = document.createElement("canvas");
    drawCertificate(own, cert, photo, 1.5, preview).then(() => {
      const el = canvas.current;
      if (!live || !el) return;
      el.width = own.width;
      el.height = own.height;
      el.getContext("2d")?.drawImage(own, 0, 0);
      setState("ready");
    }).catch(() => live && setState("failed"));
    return () => { live = false; };
  }, [cert, photo, preview]);

  const get = async (as: "png" | "pdf") => {
    setSaving(as);
    try { await downloadCertificate(cert, as, photo); } catch { toast({ title: "Not downloaded", description: "Please try again.", variant: "destructive" }); } finally { setSaving(null); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-4xl gap-3 overflow-y-auto rounded-2xl p-4 sm:p-5" data-test="certificate-dialog">
        <div className="pr-8">
          <DialogTitle className="font-display text-lg">{cert.name}</DialogTitle>
          <DialogDescription>{preview ? cert.kind === "month" ? "Preview. First place on the month's board receives this one." : "Preview. Complete all 6 working days this week to receive yours. Only a company holiday makes it fewer." : `Certificate of ${cert.kind === "month" ? "Excellence" : "Discipline"}, ${weekWords(cert.from, cert.to)}`}</DialogDescription>
        </div>
        <div className="relative overflow-hidden rounded-lg border border-border" style={{ aspectRatio: `${ART.w} / ${ART.h}` }}>
          <canvas ref={canvas} role="img" className="block h-full w-full"
            aria-label={`${preview ? "Preview of the " : ""}Certificate of Discipline for ${cert.name}: ${cert.days} working days and ${cert.tasks} tasks completed, number ${cert.number}`} />
          {state !== "ready" && (
            <div className="absolute inset-0 flex items-center justify-center bg-muted text-sm text-muted-foreground">
              {state === "failed" ? "The certificate could not be drawn. Close and open it again." : <Loader2 className="animate-spin" />}
            </div>
          )}
        </div>
        {!preview && <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => get("png")} disabled={!!saving || state !== "ready"}
            className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            {saving === "png" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Picture
          </button>
          <button type="button" onClick={() => get("pdf")} disabled={!!saving || state !== "ready"}
            className="flex h-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50">
            {saving === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} PDF
          </button>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
