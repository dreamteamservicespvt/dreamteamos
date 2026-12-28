/**
 * Numbers from a photo of the enquiry book (owner, 2026-12-26): the photo is read, the salesperson checks every number against it, then they become her leads.
 * A number that is not a full mobile number cannot be ticked until it is corrected.
 */
import { AlertCircle, Camera, Check, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { addBookRows, readBookPhoto, type Added } from "@/services/enquiryBook";
import { bookPhone, type BookRow } from "@/utils/waLeads";

interface Props {
  user: { uid: string; name: string };
  /** Numbers she has already, as clients or as leads. */
  mine: ReadonlySet<string>;
  onClose: () => void;
  /** The numbers from this photo that are hers now: the offer can go to them at once. */
  onOffer: (phones: string[]) => void;
}

const BUTTON = "flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium disabled:opacity-50";
const MAIN = `${BUTTON} bg-[var(--wa-green)] text-[var(--wa-on-green)]`;
const FIELD = "h-10 w-full min-w-0 rounded-lg bg-[var(--wa-field)] px-3 text-base outline-none focus:ring-2 focus:ring-[var(--wa-green)]";
const numbers = (n: number) => `${n} ${n === 1 ? "number" : "numbers"}`;

export default function WaBookPhoto({ user, mine, onClose, onOffer }: Props) {
  const [photo, setPhoto] = useState("");
  const [step, setStep] = useState<"pick" | "reading" | "check" | "adding" | "done">("pick");
  const [problem, setProblem] = useState("");
  const [rows, setRows] = useState<BookRow[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<Added[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setPhoto(URL.createObjectURL(file));
    setProblem("");
    setStep("reading");
    try {
      const found = await readBookPhoto(file);
      if (!alive.current) return;
      if (!found.length) { setProblem("No phone numbers were found. Take the photo closer, in good light."); setStep("pick"); return; }
      setRows(found);
      // One wrong digit is a stranger who gets our message: a number the reader doubted waits for her tick.
      setOff(new Set(found.filter((r) => bookPhone(r.phone) && !r.sure).map((r) => r.id)));
      setStep("check");
    } catch (e) {
      console.warn("The photo could not be read:", e);
      if (alive.current) { setProblem("The photo could not be read. Please try again."); setStep("pick"); }
    }
  };

  const change = (id: string, to: Partial<BookRow>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...to } : r)));
  const ready = useMemo(() => {
    const seen = new Set<string>();
    return rows.filter((r) => { const p = bookPhone(r.phone); return p && !off.has(r.id) && !seen.has(p) && !!seen.add(p); });
  }, [rows, off]);
  const wrong = rows.filter((r) => !off.has(r.id) && !bookPhone(r.phone)).length;

  const add = async () => {
    setDone(0);
    setStep("adding");
    const out = await addBookRows(user, ready, mine, (n) => alive.current && setDone(n));
    if (!alive.current) return;
    setResult(out);
    setStep("done");
  };

  const of = (o: Added["outcome"]) => result.filter((r) => r.outcome === o);
  const hers = [...of("added"), ...of("yours")].map((r) => r.phone);
  const busy = step === "reading" || step === "adding";

  return (
    <Dialog open onOpenChange={(open) => { if (!open && step !== "adding") onClose(); }}>
      <DialogContent data-test="wa-book" className="wa flex max-h-[92dvh] w-[calc(100vw-16px)] max-w-lg flex-col gap-0 overflow-hidden rounded-3xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-0 text-[var(--wa-text)]">
        <div className="shrink-0 px-5 pb-3 pt-5">
          <DialogTitle className="pr-8 text-lg font-medium">{step === "done" ? "Finished" : step === "check" || step === "adding" ? "Check the numbers" : "Add leads from a photo"}</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-[var(--wa-sub)]">
            {step === "done" ? "These are in your leads now."
              : step === "check" || step === "adding" ? "Compare each number with the photo. Correct what is wrong."
                : "Take a photo of a page of your enquiry book. The numbers on it become your leads."}
          </DialogDescription>
        </div>
        <input ref={input} data-test="wa-book-file" type="file" accept="image/*" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />

        {(step === "pick" || step === "reading") && (
          <div className="px-5 pb-6">
            {problem && <p data-test="wa-book-problem" role="alert" className="mb-3 flex items-start gap-2 text-sm text-[var(--wa-bad)]"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{problem}</p>}
            {step === "reading" && photo && <img src={photo} alt="Your page" className="mb-4 max-h-[40dvh] w-full rounded-xl object-contain" />}
            <button type="button" data-test="wa-book-pick" disabled={busy} onClick={() => input.current?.click()} className={`${MAIN} w-full`}>
              {step === "reading" ? <><Loader2 className="h-5 w-5 animate-spin" />Reading the numbers</> : <><Camera className="h-5 w-5" />Take or choose a photo</>}
            </button>
          </div>
        )}

        {(step === "check" || step === "adding") && (
          <>
            <div className="wa-scroll max-h-[30dvh] shrink-0 overflow-auto border-y border-[var(--wa-line)] bg-black/20"><img src={photo} alt="Your page" className="w-full" /></div>
            <ul className="wa-scroll min-h-0 flex-1 overflow-y-auto px-4 py-2">
              {rows.map((r) => {
                const good = bookPhone(r.phone), on = !off.has(r.id) && !!good;
                const note = !good ? "Not a full number. Correct it or leave it out." : mine.has(good) ? "Already in your list" : !r.sure ? "Hard to read. Check it, then tick it." : "";
                return (
                  <li key={r.id} data-test="wa-book-row" className="flex items-start gap-3 py-1.5">
                    <button type="button" role="checkbox" aria-checked={on} aria-label={`Add ${r.phone}`} disabled={!good || step === "adding"}
                      onClick={() => setOff((o) => { const n = new Set(o); if (!n.delete(r.id)) n.add(r.id); return n; })} className="flex h-10 w-8 shrink-0 items-center justify-center">
                      <span className={`flex h-5 w-5 items-center justify-center rounded-[4px] border-2 ${on ? "border-[var(--wa-green)] bg-[var(--wa-green)] text-[var(--wa-on-green)]" : "border-[var(--wa-sub)]"}`}>{on && <Check className="h-4 w-4" />}</span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="grid grid-cols-2 gap-2">
                        <input data-test="wa-book-phone" inputMode="tel" aria-label="Phone number" value={r.phone} disabled={step === "adding"} onChange={(e) => { change(r.id, { phone: e.target.value, sure: true }); setOff((o) => { const n = new Set(o); n.delete(r.id); return n; }); }} className={FIELD} />
                        <input data-test="wa-book-name" aria-label="Name" placeholder="Name" value={r.name} maxLength={60} disabled={step === "adding"} onChange={(e) => change(r.id, { name: e.target.value })} className={FIELD} />
                      </div>
                      {note && <p className={`mt-1 text-[13px] ${good ? "text-[var(--wa-sub)]" : "text-[var(--wa-bad)]"}`}>{note}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex shrink-0 items-center gap-3 border-t border-[var(--wa-line)] px-5 py-3">
              <p className="min-w-0 flex-1 text-[13px] text-[var(--wa-sub)]">{wrong > 0 ? `${numbers(wrong)} left out until corrected` : ""}</p>
              <button type="button" data-test="wa-book-add" disabled={!ready.length || step === "adding"} onClick={() => void add()} className={MAIN}>
                {step === "adding" ? <><Loader2 className="h-5 w-5 animate-spin" />{done} of {ready.length}</> : `Add ${numbers(ready.length)}`}
              </button>
            </div>
          </>
        )}

        {step === "done" && (
          <div className="wa-scroll min-h-0 overflow-y-auto px-5 pb-5">
            <ul data-test="wa-book-result" className="space-y-1.5 text-[15px]">
              <li>{numbers(of("added").length)} added</li>
              {of("yours").length > 0 && <li>{numbers(of("yours").length)} already in your list</li>}
              {of("taken").map((r) => <li key={r.id} className="text-[var(--wa-sub)]">{r.phone.slice(-10)}: with {r.who || "another member"}</li>)}
              {of("failed").map((r) => <li key={r.id} className="text-[var(--wa-bad)]">{r.phone.slice(-10)}: not added, try again</li>)}
            </ul>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => { setRows([]); setResult([]); setStep("pick"); }} className={`${BUTTON} bg-[var(--wa-field)]`}>Another photo</button>
              <button type="button" data-test="wa-book-offer" disabled={!hers.length} onClick={() => onOffer(hers)} className={MAIN}>Send them an offer</button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
