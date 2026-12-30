/**
 * An employee's ID card, on screen before it is anywhere else.
 *
 * One component for both readers — the admin looking at a member, and the member looking at
 * themselves. A card should not differ by who opened it, least of all one people are asked to
 * carry. Both sides are shown at once rather than behind a flip, because the thing anyone
 * actually checks on an ID card is usually printed on the back.
 *
 * Downloads offer PNG and PDF side by side: one is for sending, the other for printing, and
 * making somebody guess which of the two a single "Download" button produces is exactly how a
 * card ends up printed at the wrong size.
 */
import { useEffect, useRef, useState } from "react";
import { Download, FileImage, FileText, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { buildIdCard, idCardVerifyUrl, CARD_HEIGHT, CARD_WIDTH, PHOTO_BOX } from "@/utils/idCard";
import { cropToAspect, downloadIdCardPdf, downloadIdCardPng, inlineImage, naturalSize } from "@/utils/idCardExport";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";
import QRCode from "qrcode";
import { watchCompanyAssets, type CompanyAssets } from "@/services/companyAssets";
import { watchCardOf } from "@/services/publicIdCard";
import type { PublicIdCard } from "@/utils/publicIdCard";
import { IdCardBack, IdCardFront, type CardMarks } from "./IdCardView";
import NewIdCardPanel from "./NewIdCardPanel";

/**
 * The new card (2026-12-30) where an admin has published this person's, the old one until then. The
 * published document itself is the switch, so nobody's card changes before their details are checked.
 */
export default function IdCardPanel(props: Parameters<typeof OldIdCardPanel>[0]) {
  const { uid, employeeId } = props.member;
  /** undefined = still asking: showing the old card for a moment first would look like a fault. */
  const [card, setCard] = useState<PublicIdCard | null | undefined>(undefined);
  useEffect(() => watchCardOf({ uid, employeeId }, setCard), [uid, employeeId]);

  if (card === undefined) {
    return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-primary" size={22} /></div>;
  }
  return card ? <NewIdCardPanel card={card} /> : <OldIdCardPanel {...props} />;
}

function OldIdCardPanel({ member, profile, provisionalHint }: {
  member: AppUser;
  /** Absent for a member with no HR record — the card falls back to the user record. */
  profile?: EmployeeProfile | null;
  /** What to tell this reader when no employee ID has been assigned. Admins can fix it; members can't. */
  provisionalHint?: string;
}) {
  const { toast } = useToast();
  const frontRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<"png" | "pdf" | null>(null);
  /** Photo and logo as data URLs — see idCardExport.inlineImage for why this must happen first. */
  const [photo, setPhoto] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  /**
   * Everything the card renders that is not the employee's own record — resolved to data URLs and,
   * critically, MEASURED. The exporter draws an image stretched to whatever box the layout gave it,
   * so each one is handed its own natural size and rendered at that aspect (see IdCardView.fitBox).
   */
  const [cardMarks, setCardMarks] = useState<CardMarks>({});
  /** The company's own marks, live from Firestore — the CEO signature the card is issued under. */
  const [company, setCompany] = useState<CompanyAssets>({});
  const [ready, setReady] = useState(false);

  useEffect(() => watchCompanyAssets(setCompany), []);

  const base = buildIdCard(member, profile);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    (async () => {
      const [rawPhoto, logo, sig, ceo, qr] = await Promise.all([
        inlineImage(base.photoUrl),
        // The white mark, because the header band it sits on is black. The full-colour logo carried
        // its own dark box and printed as a rectangle inside a rectangle.
        inlineImage("/white_logo.png"),
        inlineImage(base.signatureUrl),
        inlineImage(company.ceoSignatureUrl || null),
        // Deep navy on white: a QR needs contrast far more than it needs to match the brand, and
        // a mid-blue code is the one that phones fail to read in a badge holder under strip lights.
        QRCode.toDataURL(idCardVerifyUrl(base.uid), {
          margin: 1,
          width: 240,
          errorCorrectionLevel: "M",
          color: { dark: "#0b1f5cff", light: "#ffffffff" },
        }).catch(() => null),
      ]);
      // Cropped to the photo box's own aspect, so `object-fit` — which the exporter ignores — is
      // never what decides how the face is framed.
      const [croppedPhoto, logoSize, sigSize, ceoSize] = await Promise.all([
        cropToAspect(rawPhoto, PHOTO_BOX.width / PHOTO_BOX.height),
        naturalSize(logo),
        naturalSize(sig),
        naturalSize(ceo),
      ]);
      if (cancelled) return;
      setPhoto(croppedPhoto);
      setSignature(sig);
      setCardMarks({
        logoUrl: logo,
        logoSize,
        qrUrl: qr,
        ceoSignatureUrl: ceo,
        ceoSignatureSize: ceoSize,
        ceoName: company.ceoName,
        holderSignatureSize: sigSize,
      });
      setReady(true);
    })();
    return () => { cancelled = true; };
  }, [base.photoUrl, base.signatureUrl, base.uid, company.ceoSignatureUrl, company.ceoName]);

  // If the photo could not be inlined, drop it rather than exporting a card with a blank hole.
  const data = { ...base, photoUrl: photo, signatureUrl: signature };

  const run = async (kind: "png" | "pdf") => {
    if (!frontRef.current || busy) return;
    setBusy(kind);
    try {
      const download = kind === "png" ? downloadIdCardPng : downloadIdCardPdf;
      await download(frontRef.current, backRef.current, data.name);
      toast({ title: "Downloaded", description: `${data.name}'s ID card saved as ${kind.toUpperCase()}.` });
    } catch {
      toast({ title: "Error", description: `Could not generate the ${kind.toUpperCase()}.`, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div data-test="id-card-panel">
      {base.employeeIdIsProvisional && (
        <p
          className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
          data-test="provisional-id-warning"
        >
          <span className="font-semibold text-warning">No employee ID has been assigned yet.</span>{" "}
          The card shows <span className="font-mono">{data.employeeId}</span>, generated from this
          account so it is never blank.{" "}
          {provisionalHint || "Once your admin sets the real one it replaces this everywhere."}
        </p>
      )}

      {/* Both sides, at their true size. Scrolls sideways on a phone rather than shrinking. */}
      <div className="overflow-x-auto rounded-xl bg-slate-200 p-4">
        <div className="mx-auto flex w-max gap-6">
          {ready ? (
            <>
              <IdCardFront ref={frontRef} data={data} marks={cardMarks} />
              <IdCardBack ref={backRef} data={data} marks={cardMarks} />
            </>
          ) : (
            <div
              className="flex items-center justify-center rounded-2xl bg-white"
              style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}
            >
              <Loader2 className="animate-spin text-primary" size={22} />
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          onClick={() => run("png")}
          disabled={!ready || !!busy}
          data-test="download-id-png"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
        >
          {busy === "png" ? <Loader2 size={15} className="animate-spin" /> : <FileImage size={15} />}
          {busy === "png" ? "Preparing…" : "Download PNG"}
        </button>
        <button
          onClick={() => run("pdf")}
          disabled={!ready || !!busy}
          data-test="download-id-pdf"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-40"
        >
          {busy === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
          {busy === "pdf" ? "Preparing…" : "Download PDF"}
        </button>
        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <Download size={11} /> PNG to send · PDF prints at real card size (54 × 86 mm)
        </span>
        <p className="w-full text-[11px] leading-relaxed text-muted-foreground">
          The QR opens this card's verification page, so anyone can check the badge is genuine
          without calling the office.
        </p>
      </div>
    </div>
  );
}
