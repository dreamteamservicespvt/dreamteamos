/**
 * Where an admin makes a person's new ID card: the printed fields, filled from the records, each one
 * correctable, with the card itself beside them exactly as it will be shown and printed.
 *
 * What is typed here changes the card only. The one exception is the Employee ID, which is saved on
 * the person's record too: the barcode, the QR, the payslip and the profile must carry the same number.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, IdCard, Loader2, Trash2 } from "lucide-react";
import ImageCropper from "@/components/ImageCropper";
import { useConfirm } from "@/hooks/useConfirm";
import { useToast } from "@/hooks/use-toast";
import { uploadToCloudinary } from "@/services/cloudinary";
import { IdTakenError, publishIdCard, removeIdCard, watchCardOf } from "@/services/publicIdCard";
import type { AppUser } from "@/types";
import type { EmployeeProfile } from "@/types/hr";
import { canonicalEmployeeId } from "@/utils/employeeId";
import { drawCardBack, drawCardFront } from "@/utils/idCardArt";
import { cardProblems, prefillCard, type CardFields, type PublicIdCard } from "@/utils/publicIdCard";
import { Input } from "./ui";

/** The photo's box at the size it is printed (520 units, drawn twice as large). */
const PHOTO_PIXELS = 1040;
const MAX_BYTES = 10 * 1024 * 1024;

const FIELDS: { key: keyof CardFields; label: string; type?: string; placeholder?: string; hint?: string }[] = [
  { key: "name", label: "Name" },
  { key: "role", label: "Role", placeholder: "AI Software Engineer" },
  { key: "employeeId", label: "Employee ID", placeholder: "DTS-TECH-001" },
  { key: "joiningDate", label: "Join date", type: "date" },
  { key: "phone", label: "Contact number", type: "tel" },
  { key: "emergencyPhone", label: "Emergency number", type: "tel" },
  { key: "city", label: "City", placeholder: "Kakinada" },
  { key: "code", label: "Card code", hint: "The last 10 letters of the address in the QR. A card printed outside the app needs the code of its own QR here." },
];

const pick = (card: PublicIdCard): CardFields => ({
  employeeId: card.employeeId, name: card.name, role: card.role, photoUrl: card.photoUrl,
  joiningDate: card.joiningDate, phone: card.phone, emergencyPhone: card.emergencyPhone, city: card.city, code: card.code,
});

export default function NewIdCardForm({ member, profile, onPublished }: {
  member: AppUser;
  profile?: EmployeeProfile | null;
  onPublished: (employeeId: string) => void;
}) {
  const { toast } = useToast();
  const { confirm, ConfirmDialog } = useConfirm();
  const [published, setPublished] = useState<PublicIdCard | null>(null);
  const [draft, setDraft] = useState<CardFields | null>(null);
  const [tried, setTried] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState<"photo" | "publish" | "remove" | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const { uid } = member;
  useEffect(() => watchCardOf(uid, setPublished), [uid]);

  const open = () => { setTried(false); setDraft(published ? pick(published) : prefillCard(member, profile)); };

  if (!draft) {
    return (
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-muted-foreground">
          {published
            ? "The new ID card is published. A scan of the QR on its back shows it to anyone."
            : "The new ID card has a QR on the back that opens the card in 3D on any phone. Publishing it replaces the card above."}
        </p>
        <button onClick={open} data-test="new-id-card-open"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-accent">
          <IdCard size={15} /> {published ? "Change the new ID card" : "Make the new ID card"}
        </button>
      </div>
    );
  }

  const problems = cardProblems(draft);
  const set = (key: keyof CardFields, value: string) => setDraft((d) => d && { ...d, [key]: value });

  const choose = (file: File | undefined) => {
    if (picker.current) picker.current.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast({ title: "Choose a picture", variant: "destructive" }); return; }
    if (file.size > MAX_BYTES) { toast({ title: "Too large", description: "Choose a photo under 10 MB.", variant: "destructive" }); return; }
    setPhoto(file);
  };

  const upload = async (file: File) => {
    setPhoto(null);
    setBusy("photo");
    try { set("photoUrl", await uploadToCloudinary(file)); }
    catch { toast({ title: "The photo was not uploaded", description: "Check your internet connection and try again.", variant: "destructive" }); }
    finally { setBusy(null); }
  };

  const publish = async () => {
    setTried(true);
    if (Object.keys(problems).length > 0) return;
    setBusy("publish");
    try {
      const card = await publishIdCard(draft, member);
      toast({ title: "ID card published", description: `${card.name} · ${card.employeeId}` });
      onPublished(card.employeeId);
      setDraft(null);
    } catch (err) {
      toast({
        title: "Not published",
        description: err instanceof IdTakenError ? err.message : "Check your internet connection and try again.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!published) return;
    const { confirmed } = await confirm({
      title: "Remove the public card?",
      description: `A scan of ${published.employeeId} will find no card, and ${member.name}'s profile shows the old ID card again.`,
      confirmText: "Remove",
      variant: "destructive",
    });
    if (!confirmed) return;
    setBusy("remove");
    try {
      await removeIdCard(uid);
      toast({ title: "Public card removed" });
      setDraft(null);
    } catch {
      toast({ title: "Not removed", description: "Check your internet connection and try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-5 border-t border-border pt-4" data-test="new-id-card-form">
      <h4 className="font-display text-base font-bold text-foreground">New ID card</h4>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Anyone who scans the QR sees everything here, the phone numbers too. Changes here are printed on the card
        only; the Employee ID is also saved on {member.name}'s record.
      </p>

      <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-3">
          <div>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Photo</span>
            <button type="button" onClick={() => picker.current?.click()} disabled={!!busy} data-test="card-photo"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50">
              {busy === "photo" ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}
              {busy === "photo" ? "Uploading…" : draft.photoUrl ? "Change photo" : "Add photo"}
            </button>
            {tried && problems.photoUrl && <p className="mt-1 text-xs text-destructive">{problems.photoUrl}</p>}
            <input ref={picker} type="file" accept="image/*" className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
          </div>
          {FIELDS.map(({ key, label, ...rest }) => (
            <div key={key}>
              <Input label={label} value={draft[key]} onChange={(e) => set(key, e.target.value)} data-test={`card-${key}`}
                aria-invalid={tried && !!problems[key]} {...rest} />
              {tried && problems[key] && <p className="mt-1 text-xs text-destructive" role="alert">{problems[key]}</p>}
            </div>
          ))}
        </div>
        <Preview card={draft} />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button onClick={publish} disabled={!!busy} data-test="card-publish"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
          {busy === "publish" && <Loader2 size={15} className="animate-spin" />} {published ? "Save the card" : "Publish the card"}
        </button>
        <button onClick={() => setDraft(null)} disabled={!!busy} className="h-10 rounded-lg px-4 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground">Cancel</button>
        {published && (
          <button onClick={remove} disabled={!!busy} data-test="card-remove"
            className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40">
            <Trash2 size={15} /> Remove the public card
          </button>
        )}
      </div>

      {photo && (
        <ImageCropper file={photo} title="Crop the card photo" shape="square" output={PHOTO_PIXELS}
          note="Face and shoulders in the middle, on a plain light background."
          onCancel={() => setPhoto(null)} onCropped={upload} />
      )}
      {ConfirmDialog}
    </div>
  );
}

/** Both faces flat, redrawn shortly after the typing stops. */
function Preview({ card }: { card: CardFields }) {
  const front = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const face = JSON.stringify({ ...card, employeeId: canonicalEmployeeId(card.employeeId) ?? "" });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      const next = JSON.parse(face) as CardFields;
      const drawn = [document.createElement("canvas"), document.createElement("canvas")];
      await Promise.all([drawCardFront(drawn[0], next, 1.5), drawCardBack(drawn[1], next, 1.5)]);
      if (!alive) return;
      [front.current, back.current].forEach((to, i) => {
        if (!to) return;
        to.width = drawn[i].width;
        to.height = drawn[i].height;
        to.getContext("2d")?.drawImage(drawn[i], 0, 0);
      });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [face]);
  const look = "aspect-[638/1063] w-full min-w-0 rounded-lg border border-border bg-white shadow-md";
  return (
    <div className="grid grid-cols-2 content-start gap-3" role="img" aria-label="How the card will look, front and back">
      <canvas ref={front} className={look} data-test="card-preview-front" />
      <canvas ref={back} className={look} data-test="card-preview-back" />
    </div>
  );
}
