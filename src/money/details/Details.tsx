import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Camera, Check, CircleAlert, ClipboardPaste, Copy, Eraser, Eye, EyeOff, Image as ImageIcon, Images, Keyboard, LoaderCircle, Lock as LockSign, Mic, Pencil, Plus, QrCode, Search, Share2, Trash2, Users, X } from "lucide-react";
import "@/money/details/details.css";
import MoneyAlert from "@/components/money/MoneyAlert";
import MoneySheet from "@/components/money/MoneySheet";
import { AmountField, Segmented, Trouble } from "@/components/money/parts";
import { buzz, useQuestion } from "@/components/money/screen";
import { feel, readyFeel } from "@/components/money/feel";
import { toast } from "@/hooks/use-toast";
import { isPhone, kept } from "@/money/device";
import { further, KeptOne, NOTHING_YET, Reading, SHOWS_MS, usePicture, type Kept, type Progress } from "@/money/details/FromPhoto";
import { canHear, hearWords } from "@/money/details/hear";
import { canShare, copyText, share, sharePicture } from "@/money/details/copy";
import { KIND_LOOK, lookOf } from "@/money/details/kinds";
import RubOut from "@/money/details/RubOut";
import { useDetails } from "@/money/details/useDetails";
import { NoKey, openPhoto, removeDetail, saveDetail } from "@/services/moneyDetails";
import { takePhoto, warmReader, warmReaderQuietly, type TakenPhoto } from "@/services/readPicture";
import { cvvMayShow, gathered, isSettled, type Found } from "@/utils/pictureDetails";
import { byUse, checkDetail, COMPANY, DETAIL_FIELDS, DETAIL_KINDS, detailLine, detailRows, findDetails, hasSecret, isIdentity, kindLabel, MAIN_FIELD, masked, MAX_PHOTOS, readDetails, spokenSearch, upiLink, wholeText, withoutSecrets, type Detail, type DetailDraft, type DetailKind, type DetailRow } from "@/utils/moneyDetails";

/**
 * "My details" (owner, 2026-12-25): bank accounts, UPI, cards, identity papers, GST and addresses in one place, got in by a photo (which fills and keeps
 * everything by itself, `FromPhoto`), a paste or by hand, and given out
 * again with one tap. The rules are in `utils/moneyDetails`, how it is sealed in `utils/moneySeal`. `sure(run)`: runs at once when somebody has just
 * shown who they are, else asks first.
 */

const say = (title: string, description?: string, bad = false) => { toast({ title, description, className: "mn mn-toast", variant: bad ? "destructive" : "default" }); };
const OWNER = "dts.money.detailOwner";
const ownerName = (d: { owner: string }) => (d.owner === COMPANY ? "Company" : "Only me");

interface Taken { bytes: Uint8Array; blob: Blob }
/** Found in a photo or a text, waiting for its turn in the form. */
interface Waiting { draft: DetailDraft; unsure: string[]; add: Taken[]; had?: Detail; trouble?: string; /** A CVV may stand open in its photo. */ look?: boolean }
interface Form {
  had?: Detail; draft: DetailDraft; owner: string; /** Whoever sees it was chosen for this one by hand. */ chosen?: boolean; keep: string[]; add: Taken[];
  /** "bank.number": the reader was not certain. */
  unsure: string[]; note?: string;
  /** More were found in the same photo or text. */
  rest: Waiting[]; at: number; of: number;
}
type Step = { at: "list" } | { at: "add" } | { at: "paste" } | { at: "reading"; blob: Blob; n: number; of: number } | { at: "kept" } | { at: "form" } | { at: "rub"; n: number } | { at: "view"; id: string } | { at: "qr"; id: string } | { at: "photo"; id: string; photo: string };

/** As many photos as are taken in one go. */
const AT_ONCE = 10;
const NOT_LOCKED = (e: unknown) => (e instanceof NoKey ? "It could not be locked away safely: that needs the internet once. Try again in a moment." : "Not saved. Look at the internet and try again.");
const ONLY = `One detail keeps ${MAX_PHOTOS} photos: the others were left out.`;
const LOOK = "Is a CVV to be seen in the photo? Rub it out, then save.";
const emptyDraft = (kind: DetailKind): DetailDraft => ({ kind, title: "", fields: {}, extras: kind === "other" ? [{ label: "", value: "" }] : [] });
const draftOf = ({ kind, title, fields, extras }: Detail): DetailDraft => ({ kind, title, fields, extras });
const taken = (bytes: Uint8Array): Taken => ({ bytes, blob: new Blob([bytes as BlobPart], { type: "image/jpeg" }) });

export default function Details({ uid, locked, shut, sure, onClose }: { uid: string; locked: boolean; /** The app itself is locked, not only a question about who is there. */ shut: boolean; sure: (run: () => void) => void; onClose: () => void }) {
  const { all, ready, trouble, retry, uses, used } = useDetails(uid);
  const { ask, question } = useQuestion();
  const [step, setStep] = useState<Step>({ at: "list" });
  const [form, setForm] = useState<Form | null>(null);
  const [typed, setTyped] = useState(false); // something would be lost
  const [error, setError] = useState<{ text: string; at?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [paste, setPaste] = useState("");
  const [fresh, setFresh] = useState("");
  const [how, setHow] = useState<Progress>(NOTHING_YET);
  /** What the last photos brought and was kept by itself. */
  const [done, setDone] = useState<Kept[]>([]);
  const [keptNote, setKeptNote] = useState("");
  const other = useRef<HTMLInputElement>(null), onto = useRef("");
  /** The app was locked over a photo or a form: whoever opens it now may have done so with a look alone, so what is open here is covered until they prove it. */
  const [covered, setCovered] = useState(false);
  useEffect(() => { if (shut) { setStep((s) => (s.at === "photo" ? { at: "view", id: s.id } : s)); setCovered(true); } }, [shut]);
  /** "Saved" is left: what stood there is a detail like any other now, and does not come back with the next one. */
  useEffect(() => { if (done.length && !["kept", "form", "rub", "reading"].includes(step.at)) { setDone([]); setKeptNote(""); } }, [step.at, done]);
  const turn = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const one = "id" in step ? all.find((d) => d.id === step.id) : undefined;
  // Deleted on another phone while it was open here.
  useEffect(() => { if ("id" in step && ready && !one) setStep({ at: "list" }); }, [step, ready, one]);

  const leaveForm = async (to: () => void) => {
    if (typed && !await ask({ title: "Leave without saving?", text: "What is in this form is not kept.", action: "Leave" })) return;
    turn.current++; setForm(null); setTyped(false); setError(null);
    to();
  };
  const close = () => { if (step.at === "form" || step.at === "rub") void leaveForm(onClose); else onClose(); };
  const back = {
    list: undefined, add: () => setStep({ at: "list" }), paste: () => setStep({ at: "add" }), reading: () => { turn.current++; setStep(form ? { at: "form" } : { at: done.length ? "kept" : "add" }); }, kept: () => setStep({ at: "list" }),
    form: () => void leaveForm(() => setStep(form?.had ? { at: "view", id: form.had.id } : { at: "list" })), rub: () => setStep({ at: "form" }),
    view: () => setStep({ at: "list" }), qr: () => one && setStep({ at: "view", id: one.id }), photo: () => one && setStep({ at: "view", id: one.id }),
  }[step.at];

  const open = (f: Partial<Form> & { draft: DetailDraft }) => {
    setForm({ owner: isIdentity(f.draft.kind) ? uid : lastOwner(), keep: [], add: [], unsure: [], rest: [], at: 1, of: 1, ...f });
    setError(null); setStep({ at: "form" });
  };
  /** What was kept before comes into the form with a photo or in a row: covered until who holds the phone has shown who they are (at once, when they just did). */
  const guard = (had?: Detail) => { if (had && hasSecret(had.kind)) { setCovered(true); sure(() => setCovered(false)); } };
  const refused = () => say("One of your details was not saved", "The server refused it. Open it and save it once more.", true);
  /** It turns out to be somebody's PAN or Aadhaar: only their own again, unless "Company" was chosen for this very one. */
  const ownerFor = (f: Form, kind: DetailKind) => (kind !== f.draft.kind && isIdentity(kind) && !f.chosen ? uid : f.owner);
  const lastOwner = () => (kept.get(OWNER) === COMPANY ? COMPANY : uid);
  const leftWords = (words: string[]) => (words.length ? `${words.join(" and ")} left out: that is never kept here.` : "");

  /** The next one of several that need a look. */
  const next = (from: Form) => {
    const [one, ...rest] = from.rest;
    setError(one.trouble ? { text: one.trouble } : null);
    guard(one.had);
    setForm({ ...from, chosen: undefined, had: one.had, draft: one.draft, unsure: one.unsure, add: one.add, keep: one.had?.photos ?? [], owner: one.had?.owner ?? (isIdentity(one.draft.kind) ? uid : from.had || isIdentity(from.draft.kind) ? lastOwner() : from.owner), rest, at: from.at + 1, note: [missing(one.draft), one.look ? LOOK : ""].filter(Boolean).join(" ") });
  };
  const missing = (draft: DetailDraft): string => {
    const not = DETAIL_FIELDS[draft.kind].filter((f) => f.must && !draft.fields[f.key]).map((f) => f.label);
    return not.length ? `Not seen in the photo: ${not.join(" and ")}. One more photo from near fills it in.` : "";
  };

  /**
   * One photo or several. All they show is put together (front and back are one card), and what is certain is kept at once: nobody has to press Save. Only
   * what has no certain number opens in the form. `into`: the other side of one that is kept already.
   */
  const onPhotos = async (files: File[], into?: Detail) => {
    if (!files.length) return;
    readyFeel("paid");
    const mine = ++turn.current, writing = form, over = () => mine !== turn.current || !alive.current;
    const got: TakenPhoto[] = [], some = files.slice(0, writing ? Math.max(1, MAX_PHOTOS - writing.keep.length - writing.add.length) : AT_ONCE);
    let cut = !!writing && some.length < files.length;
    for (const [i, file] of some.entries()) {
      setHow(NOTHING_YET); setStep({ at: "reading", blob: file, n: i + 1, of: some.length });
      try { got.push(await takePhoto(file, over, (h) => { if (!over()) setHow((p) => further(p, h)); })); } catch { /* said below */ }
      if (over()) return;
    }
    if (got.length < some.length) say(got.length ? "One of them is not a picture that can be opened" : "This is not a picture that can be opened", "Try a photo or a screenshot.", true);
    if (!got.length) { setStep(writing ? { at: "form" } : { at: into ? "kept" : "add" }); return; }
    const photos = got.map((g) => taken(g.photo));
    let note = [leftWords([...new Set(got.flatMap((g) => g.leftOut))]), got.some((g) => g.covered) ? "The CVV is covered in the photo." : ""].filter(Boolean).join(" ");
    if (writing) { // more photos for what is being typed: they fill only what is empty
      setTyped(true);
      const blank = !Object.values(writing.draft.fields).some(Boolean) && !writing.draft.extras.some((x) => x.value), all = gathered(got), found = all.find((f) => f.draft.kind === writing.draft.kind) ?? (blank ? all[0] : undefined), typedIn = writing.draft.fields;
      setForm({ ...writing, owner: found ? ownerFor(writing, found.draft.kind) : writing.owner, add: [...writing.add, ...photos], note: [cut ? ONLY : "", got.some((g) => g.failed || g.missed || (writing.draft.kind === "card" && !g.drafts.length && !g.covered)) ? LOOK : "", note].filter(Boolean).join(" ") || writing.note, unsure: [...writing.unsure, ...(found?.unsure ?? []).filter((u) => !typedIn[u.split(".")[1]])],
        draft: found ? { ...writing.draft, kind: found.draft.kind, extras: blank ? found.draft.extras : writing.draft.extras, fields: { ...found.draft.fields, ...Object.fromEntries(Object.entries(typedIn).filter(([, v]) => v)) } } : writing.draft });
      setStep({ at: "form" });
      return;
    }
    const shots = into ? [{ drafts: [draftOf(into)], unsure: [] }, ...got] : got, offset = into ? 1 : 0;
    const found: Found[] = gathered(shots, all).map((f) => (into && f.shots.includes(0) ? { ...f, had: into } : f));
    if (!found.length) {
      setTyped(true);
      const rows = withoutSecrets(got.map((g) => g.rows).join("\n")).lines.filter(Boolean).join("\n");
      open({ draft: rows ? { ...emptyDraft("other"), extras: [{ label: "Text", value: rows.slice(0, 400) }] } : emptyDraft("bank"), add: photos.slice(0, MAX_PHOTOS),
        note: [got.every((g) => g.failed) ? "The photo could not be read on this phone. Type the details; the photo is kept with them." : "Nothing known was found in it. Take it from nearer, or give it a name: the photo is kept with it.", photos.length > MAX_PHOTOS ? ONLY : "", got.some((g) => g.failed || g.missed) ? LOOK : "", note].filter(Boolean).join(" ") });
      return;
    }
    const keeps: Kept[] = [], asks: Waiting[] = [];
    setSaving(true);
    try {
      for (const f of found) {
        const all4 = f.shots.filter((n) => n >= offset).map((n) => photos[n - offset]), add = all4.slice(0, Math.max(0, MAX_PHOTOS - (f.had?.photos.length ?? 0)));
        cut ||= add.length < all4.length;
        const checked = checkDetail(f.draft), look = cvvMayShow(f, shots), one: Waiting = { draft: f.draft, unsure: f.unsure, add, had: f.had, look };
        if (look || !isSettled(f) || !("ok" in checked)) { asks.push(one); continue; }
        const owner = f.had?.owner ?? (isIdentity(f.draft.kind) ? uid : lastOwner());
        try {
          const id = await saveDetail(checked.ok, owner, uid, { keep: f.had?.photos ?? [], add: add.map((p) => p.bytes) }, f.had, refused);
          keeps.push({ until: Date.now() + SHOWS_MS, id, draft: checked.ok, owner, unsure: f.unsure, photo: all4[0]?.blob, before: f.had, olds: f.had?.photos.length });
        } catch (e) { asks.push({ ...one, trouble: NOT_LOCKED(e) }); }
      }
    } finally { if (alive.current) setSaving(false); }
    if (!alive.current) return;
    if (cut) note = [ONLY, note].filter(Boolean).join(" ");
    if (keeps.length) { feel("paid"); setFresh(keeps[0].id); }
    setDone((was) => [...keeps, ...(into ? was.filter((k) => !keeps.some((n) => n.id === k.id)) : [])]); setKeptNote(note);
    if (asks.length) { setTyped(true); open({ ...asks[0], owner: asks[0].had?.owner ?? (isIdentity(asks[0].draft.kind) ? uid : lastOwner()), keep: asks[0].had?.photos ?? [], rest: asks.slice(1), of: asks.length, note: [missing(asks[0].draft), asks[0].look ? LOOK : "", note].filter(Boolean).join(" ") }); guard(asks[0].had); if (asks[0].trouble) setError({ text: asks[0].trouble }); }
    else setStep({ at: "kept" });
  };

  // ── What was kept by itself can be taken back, moved and mended ──
  const changeKept = async (k: Kept, run: (now: Detail) => Promise<Kept | null>) => {
    const now = all.find((d) => d.id === k.id);
    if (!now || saving) return;
    setSaving(true);
    try {
      const to = await run(now);
      if (!alive.current) return;
      buzz();
      const left = done.flatMap((x) => (x.id !== k.id ? [x] : to ? [to] : []));
      setDone(left);
      if (!left.length) setStep({ at: "list" });
    } catch (e) { if (alive.current) say(NOT_LOCKED(e), undefined, true); } finally { if (alive.current) setSaving(false); }
  };
  const moveKept = (k: Kept, company: boolean) => changeKept(k, async (now) => {
    const owner = company ? COMPANY : uid, id = await saveDetail(draftOf(now), owner, uid, { keep: now.photos, add: [] }, now, refused);
    if (!isIdentity(now.kind)) kept.set(OWNER, company ? COMPANY : "me");
    return { ...k, id, owner };
  });
  /** Moved to another owner its photos have new names: the ones of before are the first ones, whatever they are called. */
  const undoKept = (k: Kept) => changeKept(k, async (now) => {
    if (k.before) await saveDetail(draftOf(k.before), k.before.owner, uid, { keep: now.photos.slice(0, k.olds), add: [] }, now, refused); else await removeDetail(now, refused);
    return null;
  });
  const editKept = (k: Kept, field?: string) => {
    const now = all.find((d) => d.id === k.id);
    if (!now) return;
    sure(() => {
      setTyped(false); open({ had: now, draft: draftOf(now), owner: now.owner, keep: now.photos, unsure: k.unsure });
      if (field && k.unsure.includes(`${now.kind}.${field}`)) setError({ text: "Compare it with the photo.", at: field });
    });
  };
  const onPaste = (text: string) => {
    const got = readDetails(text);
    setTyped(true); setPaste("");
    if (got.drafts.length) { open({ draft: got.drafts[0], unsure: got.unsure ?? [], rest: got.drafts.slice(1).map((draft) => ({ draft, unsure: got.unsure ?? [], add: [] })), of: got.drafts.length, note: leftWords(got.leftOut) }); return; }
    const lines = withoutSecrets(text).lines.filter((l) => l.trim()).join("\n");
    open({ draft: { ...emptyDraft("other"), extras: [{ label: "Text", value: lines.slice(0, 400) }] }, note: leftWords(got.leftOut) || "Nothing in it looks like a bank, a card or a PAN. Give it a name, and it is kept as it is." });
  };

  const save = async () => {
    if (!form || saving) return;
    const checked = checkDetail(form.draft);
    if ("problem" in checked) { setError({ text: checked.problem, at: checked.at }); return; }
    // Deleted or corrected on another phone since it was opened here: said once, and what is saved then is what somebody chose.
    const was = form.had, now = was && all.find((d) => d.id === was.id);
    if (was && !now && ready && !trouble) {
      setForm({ ...form, had: undefined, keep: [] });
      setError({ text: `It was deleted on another phone. Save keeps it as a new one${form.keep.length ? ", without its old photos" : ""}.` });
      return;
    }
    if (was && now && JSON.stringify(now) !== JSON.stringify(was)) {
      setForm({ ...form, had: now, keep: [...form.keep.filter((p) => now.photos.includes(p)), ...now.photos.filter((p) => !was.photos.includes(p))] });
      setError({ text: "It was changed on another phone meanwhile. Save keeps what stands here; go back to see the change." });
      return;
    }
    readyFeel("paid");
    setSaving(true); setError(null);
    try {
      const id = await saveDetail(checked.ok, form.owner, uid, { keep: form.keep, add: form.add.map((p) => p.bytes) }, form.had, refused);
      if (!isIdentity(form.draft.kind)) kept.set(OWNER, form.owner === COMPANY ? COMPANY : "me");
      if (!alive.current) return;
      feel("paid"); setFresh(id);
      setDone((all) => all.map((k) => (k.id === form.had?.id ? { ...k, until: Date.now() + SHOWS_MS, id, draft: checked.ok, owner: form.owner, unsure: [], olds: form.had!.photos.slice(0, k.olds ?? 0).filter((p) => form.keep.includes(p)).length } : k)));
      if (form.rest.length) next(form);
      else { setForm(null); setTyped(false); setStep({ at: done.length ? "kept" : "list" }); }
    } catch (e) {
      if (alive.current) setError({ text: NOT_LOCKED(e) });
    } finally { if (alive.current) setSaving(false); }
  };

  const hidden = covered && ["form", "rub", "reading", "paste", "kept"].includes(step.at);
  // Nothing of it is open: there is nothing to cover.
  useEffect(() => { if (covered && !shut && !hidden) setCovered(false); }, [covered, shut, hidden]);

  const title = step.at === "form" ? form!.had ? "Edit" : form!.of > 1 ? `Check and save · ${form!.at} of ${form!.of}` : form!.add.length || form!.note ? "Check and save" : "New detail"
    : { list: "My details", add: "Add a detail", paste: "Paste a text", reading: "Reading the photo", kept: done.length > 1 ? `${done.length} details saved` : done[0]?.before ? "Filled up" : "Saved", rub: "Rub out", qr: "Get paid by QR", photo: "Photo", view: one ? kindLabel(one.kind) : "" }[step.at];

  return (
    <>
      <MoneySheet title={title} onClose={close} onBack={back} locked={saving} onSubmit={step.at === "form" && !hidden ? (e) => { e.preventDefault(); void save(); } : undefined}
        footer={step.at === "list" && all.length > 0 ? <button type="button" className="mn-btn is-solid is-big" onClick={() => setStep({ at: "add" })} data-test="detail-add"><Plus size={19} strokeWidth={2.6} aria-hidden="true" />Add a detail</button>
          : hidden ? <button type="button" className="mn-btn is-solid is-big" onClick={() => sure(() => setCovered(false))} data-test="detail-uncover">Show it again</button>
          : step.at === "kept" ? <button type="button" className="mn-btn is-solid is-big" onClick={() => setStep({ at: "list" })} data-test="kept-done">Done</button>
          : step.at === "form" ? <>
            {error && <p className="mn-error" role="alert" data-test="detail-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error.text}</span></p>}
            <button type="submit" className="mn-btn is-solid is-big" disabled={saving} data-test="detail-save">{saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}<span>{saving ? "Locking it away…" : form!.rest.length ? "Save and next" : "Save"}</span></button>
            {form!.rest.length > 0 && <button type="button" className="mn-link md-skip" disabled={saving} onClick={() => next(form!)} data-test="detail-skip">Leave this one out</button>}
          </> : undefined}>
        {step.at === "list" && <List all={all} ready={ready} trouble={trouble} retry={retry} uses={uses} used={used} fresh={fresh} sure={sure} onOpen={(id) => setStep({ at: "view", id })} ways={<Ways onPhotos={onPhotos} onPaste={() => setStep({ at: "paste" })} onType={() => open({ draft: emptyDraft("bank") })} />} />}
        {step.at === "add" && <Ways onPhotos={onPhotos} onPaste={() => setStep({ at: "paste" })} onType={() => open({ draft: emptyDraft("bank") })} />}
        {hidden && <div className="md-none"><span className="md-sign" aria-hidden="true"><LockSign size={30} strokeWidth={1.9} /></span><h3>This is locked</h3><p>What you were doing is still here.</p></div>}
        {step.at === "paste" && !hidden && (
          <form className="md-paste" onSubmit={(e) => { e.preventDefault(); if (paste.trim()) onPaste(paste); }}>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={8} placeholder={"The message as it is:\n\nA/c name …\nA/c no …\nIFSC …"} aria-label="Text with the details" data-test="paste-box" />
            <p className="md-tip">It is read on this phone. CVV, PIN and OTP are left out.</p>
            {!paste && !!navigator.clipboard?.readText && <button type="button" className="mn-btn is-big" data-test="paste-now" onClick={() => void navigator.clipboard.readText().then((t) => (t.trim() ? onPaste(t) : say("Nothing is copied")), () => say("Hold the box and choose Paste"))}><ClipboardPaste size={18} aria-hidden="true" />Paste what I copied</button>}
            {paste.trim() && <button type="submit" className="mn-btn is-solid is-big" data-test="paste-read">Read it</button>}
          </form>
        )}
        {step.at === "reading" && !hidden && <Reading blob={step.blob} n={step.n} of={step.of} how={how} saving={saving} />}
        {step.at === "kept" && !hidden && <>
          {done.map((k, i) => <KeptOne key={k.id} item={k} sure={sure} now={all.find((d) => d.id === k.id)} busy={saving} note={i ? undefined : keptNote} onOwner={(company) => void moveKept(k, company)} onUndo={() => void undoKept(k)} onEdit={(field) => editKept(k, field)} onOther={() => { onto.current = k.id; warmReader(); other.current?.click(); }} />)}
          <input ref={other} type="file" accept="image/*" hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void onPhotos(files, all.find((d) => d.id === onto.current)); }} data-test="kept-photo" />
          <button type="button" className="mn-btn is-big" onClick={() => setStep({ at: "add" })} data-test="kept-more"><Plus size={18} strokeWidth={2.4} aria-hidden="true" />Add another</button>
        </>}
        {step.at === "form" && !hidden && form && <Fields key={form.at} form={form} uid={uid} ownerFor={ownerFor} error={error} onChange={(f) => { setForm(f); setTyped(true); setError(null); }} onRub={(n) => setStep({ at: "rub", n })} onPhotos={onPhotos} />}
        {step.at === "rub" && !hidden && form?.add[step.n] && <RubOut photo={form.add[step.n].blob} onDone={(bytes) => { if (bytes) setForm({ ...form, add: form.add.map((p, i) => (i === step.n ? taken(bytes) : p)) }); setStep({ at: "form" }); }} />}
        {step.at === "view" && one && (
          <View key={one.id} one={one} locked={locked} sure={sure} onUsed={() => used(one.id)} onQr={() => setStep({ at: "qr", id: one.id })} onPhoto={(photo) => setStep({ at: "photo", id: one.id, photo })}
            onEdit={() => sure(() => { setTyped(false); open({ had: one, draft: draftOf(one), owner: one.owner, keep: one.photos }); })}
            onDelete={async () => {
              if (!await ask({ title: `Delete ${one.title}?`, text: one.owner === COMPANY ? "It is gone for all four admins, with its photos." : "It is gone for good, with its photos.", action: "Delete" })) return;
              setStep({ at: "list" });
              await removeDetail(one, () => say("It could not be deleted", undefined, true)).catch(() => say("It could not be deleted", "Look at the internet and try again.", true));
            }} />
        )}
        {step.at === "qr" && one && <Qr one={one} onUsed={() => used(one.id)} />}
        {step.at === "photo" && one && <Photo id={step.photo} owner={one.owner} uid={uid} title={one.title} />}
      </MoneySheet>
      <MoneyAlert question={question} />
    </>
  );
}

// ── The list ────────────────────────────────────────────────────────────────────────

function useCopied(): [string, (key: string) => void] {
  const [copied, setCopied] = useState("");
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(""), 1800); return () => clearTimeout(t); }, [copied]);
  return [copied, setCopied];
}
const TAP_AGAIN = () => say("Tap it once more", "The phone wants a fresh tap to copy.");

function List({ all, ready, trouble, retry, uses, used, fresh, sure, onOpen, ways }: { all: Detail[]; ready: boolean; trouble: "key" | "refused" | null; retry: () => void; uses: Record<string, number>; used: (id: string) => void; fresh: string; sure: (run: () => void) => void; onOpen: (id: string) => void; ways: React.ReactNode }) {
  const [search, setSearch] = useState(""), [whose, setWhose] = useState<"all" | "company" | "me">("all");
  const [copied, setCopied] = useCopied();
  const [hearing, setHearing] = useState(false), stopHearing = useRef<() => void>(() => undefined);
  useEffect(() => () => stopHearing.current(), []);
  const listen = () => {
    if (hearing) { stopHearing.current(); setHearing(false); return; }
    buzz(); setSearch(""); setWhose("all"); setHearing(true);
    stopHearing.current = hearWords((w) => setSearch(spokenSearch(w)), (w) => {
      setHearing(false);
      if (w === null) { say("This phone does not listen here", "The mic on the keyboard writes it as well."); return; }
      const words = spokenSearch(w), hits = findDetails(all, words);
      setSearch(words);
      if (words && hits.length === 1) onOpen(hits[0].id); else if (words && !hits.length) { setSearch(""); say(`Nothing found for “${w}”`); }
    });
  };
  const both = all.some((d) => d.owner === COMPANY) && all.some((d) => d.owner !== COMPANY);
  const shown = useMemo(() => byUse(findDetails(all, search).filter((d) => !both || whose === "all" || (d.owner === COMPANY) === (whose === "company")), uses), [all, search, whose, both, uses]);
  const quick = (d: Detail) => {
    const run = async () => {
      if (await copyText(d.fields[MAIN_FIELD[d.kind]] || wholeText(d), hasSecret(d.kind))) { buzz(); setCopied(d.id); used(d.id); } else TAP_AGAIN();
    };
    if (hasSecret(d.kind)) sure(() => void run()); else void run();
  };
  if (trouble && !all.length) return trouble === "key"
    ? <Trouble title="Your details could not be opened" text="The first time on this phone it needs the internet. After that they open without it." onRetry={retry} test="details-trouble" />
    : <Trouble title="Your details did not come" text="Look at the internet and try again. Your sign-in may also be too old." onRetry={retry} test="details-trouble" />;
  if (!ready && !all.length) return <div className="md-grid" aria-label="Opening your details" role="status">{[0, 1, 2, 3].map((n) => <div key={n} className="md-tile is-ghost" />)}</div>;
  if (!all.length) return <>
    <div className="md-none"><span className="md-sign" aria-hidden="true"><LockSign size={30} strokeWidth={1.9} /></span><h3>Your papers, one tap away</h3><p>Passbook, cheque, card, PAN, Aadhaar, passport, licence, RC. When somebody asks, one tap copies it.</p></div>
    {ways}
  </>;
  return (
    <>
      {(all.length > 3 || search || hearing) && <div className="md-find"><div className="mn-search"><Search size={17} strokeWidth={2.3} aria-hidden="true" /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={hearing ? "Say it: my PAN, HDFC account…" : "Name, bank or last digits"} aria-label="Search your details" data-test="detail-search" />{search && <button type="button" onClick={() => setSearch("")} aria-label="Clear"><X size={14} strokeWidth={3} /></button>}</div>{canHear() && <button type="button" className="md-mic" data-on={hearing || undefined} onClick={listen} aria-label={hearing ? "Stop listening" : "Say what you look for"} data-test="detail-mic"><Mic size={19} strokeWidth={2.2} /></button>}</div>}
      {both && <Segmented label="Whose" value={whose} onChange={(k) => setWhose(k as typeof whose)} options={[{ key: "all", label: "All" }, { key: "company", label: "Company" }, { key: "me", label: "Only me" }]} />}
      <ul className="md-grid">
        {shown.map((d) => {
          const Icon = KIND_LOOK[d.kind].icon;
          return (
            <li key={d.id} className="md-tile" style={lookOf(d.kind)} data-fresh={d.id === fresh || undefined}>
              <button type="button" className="md-tile-open" onClick={() => onOpen(d.id)} data-test={`detail-${d.title}`}>
                <span className="md-glyph" aria-hidden="true"><Icon size={21} strokeWidth={2} /></span>
                <b>{d.title}</b><small className="mn-num">{detailLine(d)}</small>
                <i>{d.owner === COMPANY ? <Users size={13} strokeWidth={2.3} aria-hidden="true" /> : <LockSign size={12} strokeWidth={2.5} aria-hidden="true" />}{ownerName(d)}</i>
              </button>
              <button type="button" className="md-quick" onClick={() => quick(d)} aria-label={`Copy ${d.title}`} data-done={copied === d.id || undefined} data-test={`quick-${d.title}`}>{copied === d.id ? <Check size={19} strokeWidth={3} /> : <Copy size={18} strokeWidth={2.1} />}</button>
            </li>
          );
        })}
      </ul>
      {!shown.length && <p className="md-tip">Nothing by that name.</p>}
      <p className="mn-sr" role="status">{copied ? "Copied" : ""}</p>
      {trouble && <p className="md-tip">Some of them could not be opened. <button type="button" className="mn-link" onClick={retry}>Try again</button></p>}
    </>
  );
}

/** The ways in, the photo first. */
function Ways({ onPhotos, onPaste, onType }: { onPhotos: (f: File[]) => void; onPaste: () => void; onType: () => void }) {
  const camera = useRef<HTMLInputElement>(null), album = useRef<HTMLInputElement>(null);
  useEffect(warmReaderQuietly, []);
  const pick = (ref: React.RefObject<HTMLInputElement>) => { warmReader(); ref.current?.click(); };
  const input = { type: "file", accept: "image/*", hidden: true, onChange: (e: React.ChangeEvent<HTMLInputElement>) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; onPhotos(files); } } as const;
  return (
    <div className="md-ways">
      <input ref={camera} {...input} capture="environment" data-test="photo-camera" /><input ref={album} {...input} multiple data-test="photo-album" />
      {isPhone && <button type="button" className="md-way is-first" onClick={() => pick(camera)} data-test="way-camera"><span aria-hidden="true"><Camera size={30} strokeWidth={1.8} /></span><b>Take a photo</b><small>It fills in and saves by itself</small></button>}
      <button type="button" className={`md-way${isPhone ? "" : " is-first"}`} onClick={() => pick(album)} data-test="way-album"><span aria-hidden="true"><Images size={24} strokeWidth={1.9} /></span><b>{isPhone ? "Gallery" : "Choose a photo"}</b>{!isPhone && <small>It fills in and saves by itself</small>}</button>
      <button type="button" className="md-way" onClick={onPaste} data-test="way-paste"><span aria-hidden="true"><ClipboardPaste size={24} strokeWidth={1.9} /></span><b>Paste</b></button>
      <button type="button" className="md-way" onClick={onType} data-test="way-type"><span aria-hidden="true"><Keyboard size={24} strokeWidth={1.9} /></span><b>Type</b></button>
      <p className="md-tip"><LockSign size={14} strokeWidth={2.4} aria-hidden="true" /> Photos are read on this {isPhone ? "phone" : "computer"} and kept locked. CVV, PIN, OTP and passwords are never kept.</p>
    </div>
  );
}

// ── One of them ─────────────────────────────────────────────────────────────────────

function View({ one, locked, sure, onUsed, onQr, onPhoto, onEdit, onDelete }: { one: Detail; locked: boolean; sure: (run: () => void) => void; onUsed: () => void; onQr: () => void; onPhoto: (id: string) => void; onEdit: () => void; onDelete: () => void }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useCopied();
  useEffect(() => { if (locked) setShown(false); }, [locked]);
  useEffect(() => { if (!shown) return; const t = setTimeout(() => setShown(false), SHOWS_MS); return () => clearTimeout(t); }, [shown]);
  const rows = detailRows(one), secret = rows.find((r) => r.secret), Icon = KIND_LOOK[one.kind].icon;
  const put = async (key: string, text: string, isSecret: boolean) => { if (await copyText(text, isSecret)) { buzz(); setCopied(key); onUsed(); } else TAP_AGAIN(); };
  const copy = (r: DetailRow) => { if (r.secret) sure(() => void put(r.key, r.value, true)); else void put(r.key, r.value, false); };
  const text = wholeText(one), hides = !!secret && one.kind !== "card";
  const whole = (run: () => void) => (hides ? sure(run) : run());
  const main = secret ?? rows.find((r) => ["upi", "gstin", "address"].includes(r.key) || r.key === MAIN_FIELD[one.kind]) ?? rows[0];
  const foot = [one.fields.name, one.kind === "bank" ? one.fields.ifsc : one.fields.expiry ? `Valid till ${one.fields.expiry}` : ""];
  return (
    <div className="md-view">
      <div className="md-face" style={lookOf(one.kind)}>
        <div><Icon size={22} strokeWidth={2} aria-hidden="true" /><b>{one.title}</b><span>{one.owner === COMPANY ? <Users size={13} strokeWidth={2.4} aria-hidden="true" /> : <LockSign size={12} strokeWidth={2.6} aria-hidden="true" />}{ownerName(one)}</span></div>
        {main && <p className={`md-main mn-num${main.value.length > 22 ? " is-long" : ""}`} data-test="detail-main">{shown ? main.shown : masked(main)}
          {secret && <button type="button" onClick={() => (shown ? setShown(false) : sure(() => setShown(true)))} aria-label={shown ? "Cover the number" : "Show the number"} data-test="detail-eye">{shown ? <EyeOff size={20} /> : <Eye size={20} />}</button>}</p>}
        <div className="md-face-foot"><span>{foot[0]}</span><span className="mn-num">{foot[1]}</span></div>
      </div>
      <div className="md-acts">
        {one.kind !== "card" && <button type="button" onClick={() => whole(() => void put("all", text, hides))} data-test="copy-all"><span>{copied === "all" ? <Check size={21} strokeWidth={2.8} /> : <Copy size={20} />}</span>{copied === "all" ? "Copied" : "Copy all"}</button>}
        {one.kind === "card" && secret && <button type="button" onClick={() => copy(secret)} data-test="copy-all"><span>{copied === secret.key ? <Check size={21} strokeWidth={2.8} /> : <Copy size={20} />}</span>{copied === secret.key ? "Copied" : "Copy number"}</button>}
        {one.kind !== "card" && canShare() && <button type="button" onClick={() => whole(() => void share({ text }).then((ok) => { if (ok) onUsed(); else say("Tap Share once more"); }))} data-test="share-all"><span><Share2 size={20} /></span>Share</button>}
        {one.fields.upi && <button type="button" onClick={onQr} data-test="show-qr"><span><QrCode size={20} /></span>QR</button>}
        <button type="button" onClick={onEdit} data-test="detail-edit"><span><Pencil size={19} /></span>Edit</button>
        <button type="button" onClick={onDelete} data-test="detail-delete"><span><Trash2 size={19} /></span>Delete</button>
      </div>
      <p className="md-cap">Tap a line to copy it</p>
      <div className="mn-group">
        {rows.map((r) => (
          <button type="button" key={r.key} className="md-row" onClick={() => copy(r)} data-test={`copy-${r.key}`}>
            <span><small>{r.label}</small><b className="mn-num">{shown ? r.shown : masked(r)}</b></span>
            <i data-done={copied === r.key || undefined}>{copied === r.key ? <><Check size={16} strokeWidth={3} aria-hidden="true" />Copied</> : <Copy size={18} aria-hidden="true" />}</i>
          </button>
        ))}
      </div>
      <p className="mn-sr" role="status">{copied ? "Copied" : ""}</p>
      {one.photos.length > 0 && <>
        <p className="md-cap">Photos</p>
        <div className="md-shots">{one.photos.map((p, i) => <button type="button" key={p} className="md-shot" onClick={() => sure(() => onPhoto(p))} data-test={`photo-${i}`}><ImageIcon size={24} strokeWidth={1.8} aria-hidden="true" />Photo {i + 1}</button>)}</div>
      </>}
      <p className="md-tip">{one.owner === COMPANY ? "The four money admins see this." : "Only you see this."}{secret ? " A copied number leaves the clipboard after a minute if you stay in this app." : ""}</p>
    </div>
  );
}

function Photo({ id, owner, uid, title }: { id: string; owner: string; uid: string; title: string }) {
  const [blob, setBlob] = useState<Blob | null>(null), [failed, setFailed] = useState(false), [near, setNear] = useState(false);
  const url = usePicture(blob);
  useEffect(() => { let gone = false; setFailed(false); openPhoto(id, owner, uid).then((b) => { if (!gone) setBlob(b); }, () => { if (!gone) setFailed(true); }); return () => { gone = true; }; }, [id, owner, uid]);
  if (failed) return <p className="md-tip" role="alert">The photo did not come. Look at the internet and open it again.</p>;
  return (
    <div className="md-photo">
      <div className="md-photo-box" data-near={near || undefined}>{url ? <img src={url} alt={`Photo of ${title}`} onClick={() => setNear(!near)} data-test="photo-big" /> : <div className="md-photo-wait" role="status" aria-label="Opening the photo" />}</div>
      <p className="md-tip">Tap it to look nearer.</p>
      <button type="button" className="mn-btn is-big" disabled={!blob} data-test="photo-share" onClick={() => void sharePicture(new File([blob!], `${title.replace(/[^\p{L}\p{N} -]/gu, "").trim() || "photo"}.jpg`, { type: "image/jpeg" })).then((ok) => { if (!ok) say("Tap it once more"); })}><Share2 size={18} aria-hidden="true" />{canShare() ? "Share the photo" : "Download the photo"}</button>
    </div>
  );
}

function Qr({ one, onUsed }: { one: Detail; onUsed: () => void }) {
  const [amount, setAmount] = useState(""), [picture, setPicture] = useState("");
  const link = upiLink(one.fields.upi, one.fields.name, Number(amount) || 0);
  useEffect(() => {
    let gone = false;
    void import("qrcode").then((q) => q.default.toDataURL(link, { width: 720, margin: 2, errorCorrectionLevel: "M" })).then((p) => { if (!gone) setPicture(p); }, () => say("The QR could not be drawn", "Look at the internet and try again.", true));
    return () => { gone = true; };
  }, [link]);
  const send = async () => {
    onUsed();
    const bytes = Uint8Array.from(atob(picture.split(",")[1]), (c) => c.charCodeAt(0));
    if (!await sharePicture(new File([bytes], "upi-qr.png", { type: "image/png" }))) say("Tap it once more");
  };
  return (
    <div className="md-qr">
      <div className="md-qr-card">{picture ? <img src={picture} alt={`UPI QR for ${one.fields.upi}`} data-link={link} data-test="qr" /> : <div className="md-photo-wait" />}<b>{one.fields.name || one.title}</b><small>{one.fields.upi}</small></div>
      <div className="mn-group"><label className="mn-field"><span>Amount</span><AmountField row value={amount} onChange={setAmount} label="Amount, if it is fixed" test="qr-amount" /></label></div>
      <p className="md-tip">Any UPI app can scan it. Without an amount, the payer types it.</p>
      <button type="button" className="mn-btn is-big is-solid" disabled={!picture} onClick={() => void send()} data-test="qr-share"><Share2 size={18} aria-hidden="true" />{canShare() ? "Share the QR" : "Download the QR"}</button>
    </div>
  );
}

// ── The form ────────────────────────────────────────────────────────────────────────

function Thumb({ blob, onRub, onDrop }: { blob: Blob; onRub: () => void; onDrop: () => void }) {
  const url = usePicture(blob);
  return <div className="md-thumb">{url && <img src={url} alt="The photo that is kept" />}<div><button type="button" onClick={onRub} data-test="photo-rub"><Eraser size={16} aria-hidden="true" />Rub out</button><button type="button" onClick={onDrop} aria-label="Take the photo out" data-test="photo-drop"><X size={17} strokeWidth={2.6} /></button></div></div>;
}

function Fields({ form, uid, ownerFor, error, onChange, onRub, onPhotos }: { form: Form; uid: string; ownerFor: (f: Form, kind: DetailKind) => string; error: { text: string; at?: string } | null; onChange: (f: Form) => void; onRub: (n: number) => void; onPhotos: (f: File[]) => void }) {
  const { draft } = form, box = useRef<HTMLDivElement>(null), album = useRef<HTMLInputElement>(null);
  useEffect(() => { if (error?.at) box.current?.querySelector<HTMLElement>(`[name="${error.at}"]`)?.focus(); }, [error]);
  const set = (part: Partial<DetailDraft>, sureNow?: string) => onChange({ ...form, draft: { ...draft, ...part }, unsure: sureNow ? form.unsure.filter((u) => u !== `${draft.kind}.${sureNow}`) : form.unsure });
  const photos = form.keep.length + form.add.length;
  const known = DETAIL_FIELDS[draft.kind];
  return (
    <div className="md-form" ref={box}>
      {form.note && <p className="md-note" role="status" data-test="detail-note">{form.note}</p>}
      {photos > 0 && <div className="md-thumbs">
        {form.add.map((p, i) => <Thumb key={i} blob={p.blob} onRub={() => onRub(i)} onDrop={() => onChange({ ...form, add: form.add.filter((_, n) => n !== i) })} />)}
        {form.keep.map((p, i) => <div key={p} className="md-thumb is-kept"><ImageIcon size={24} strokeWidth={1.8} aria-hidden="true" /><div><span>Photo {i + 1}</span><button type="button" onClick={() => onChange({ ...form, keep: form.keep.filter((k) => k !== p) })} aria-label={`Take photo ${i + 1} out`}><X size={17} strokeWidth={2.6} /></button></div></div>)}
      </div>}
      {draft.kind === "card" && form.add.length > 0 && <p className="md-tip">Is the CVV in the photo? Rub it out before you save.</p>}
      <div className="mn-group">
        <label className="mn-field mn-choose"><span>What is it</span>
          <select value={draft.kind} onChange={(e) => { const kind = e.target.value as DetailKind; onChange({ ...form, owner: ownerFor(form, kind), draft: { ...draft, kind, extras: kind === "other" && !draft.extras.length ? [{ label: "", value: "" }] : draft.extras } }); }} data-test="detail-kind">{DETAIL_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
        {known.map((f) => {
          const unsure = form.unsure.includes(`${draft.kind}.${f.key}`), common = { name: f.key, value: draft.fields[f.key] ?? "", placeholder: f.hint ?? (f.must ? "Needed" : ""), autoComplete: "off", autoCorrect: "off", spellCheck: false, "aria-invalid": error?.at === f.key || undefined, "data-test": `field-${f.key}` } as const;
          const type = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ fields: { ...draft.fields, [f.key]: e.target.value } }, f.key);
          return (
            <label key={f.key} className={`mn-field${f.lines ? " md-lines" : ""}`} data-unsure={unsure || undefined} data-bad={error?.at === f.key || undefined}>
              <span>{f.label}{unsure && <small>Check this</small>}</span>
              {f.lines ? <textarea {...common} rows={3} onChange={type} /> : <input {...common} inputMode={f.digits ? "numeric" : f.key === "upi" ? "email" : "text"} autoCapitalize={f.code ? "characters" : f.key === "upi" ? "none" : "words"} onChange={type} />}
            </label>
          );
        })}
        <label className="mn-field"><span>Your name for it</span><input name="title" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Made by itself" autoComplete="off" data-test="field-title" /></label>
      </div>
      {draft.extras.length > 0 && <div className="mn-group">{draft.extras.map((x, i) => {
        const put = (part: Partial<typeof x>) => set({ extras: draft.extras.map((y, n) => (n === i ? { ...y, ...part } : y)) });
        return <div key={i} className="md-extra"><input value={x.label} onChange={(e) => put({ label: e.target.value })} placeholder="Name" aria-label="Name of the row" data-test={`extra-name-${i}`} /><textarea rows={x.value.includes("\n") ? 4 : 1} value={x.value} onChange={(e) => put({ value: e.target.value })} placeholder="Value" aria-label="Value of the row" data-test={`extra-value-${i}`} /><button type="button" onClick={() => set({ extras: draft.extras.filter((_, n) => n !== i) })} aria-label="Take the row out"><X size={17} strokeWidth={2.6} /></button></div>;
      })}</div>}
      <div className="md-more">
        {draft.extras.length < 12 && <button type="button" className="mn-link" onClick={() => set({ extras: [...draft.extras, { label: "", value: "" }] })} data-test="extra-add">Add a row</button>}
        <input ref={album} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; onPhotos(files); }} data-test="form-photo" />
        {photos < MAX_PHOTOS && <button type="button" className="mn-link" onClick={() => { warmReader(); album.current?.click(); }} data-test="form-photo-add">{photos ? "One more photo" : "Add a photo"}</button>}
      </div>
      <Segmented label="Who sees it" value={form.owner === COMPANY ? "company" : "me"} onChange={(k) => { const to = k === "company" ? COMPANY : uid; if (to !== form.owner) onChange({ ...form, owner: to, chosen: true }); }} options={[{ key: "me", label: "Only me", test: "owner-me" }, { key: "company", label: "Company", test: "owner-company" }]} />
      <p className="md-tip">{form.owner === COMPANY ? "The four money admins can see and copy it." : "Nobody else sees it, also not the other admins."}</p>
    </div>
  );
}
