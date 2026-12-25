import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Camera, Check, CircleAlert, ClipboardPaste, Copy, Eraser, Eye, EyeOff, Image as ImageIcon, Images, Keyboard, LoaderCircle, Lock as LockSign, Pencil, Plus, QrCode, Search, Share2, Trash2, Users, X } from "lucide-react";
import "@/money/details/details.css";
import MoneyAlert from "@/components/money/MoneyAlert";
import MoneySheet from "@/components/money/MoneySheet";
import { AmountField, Segmented, Trouble } from "@/components/money/parts";
import { buzz, useQuestion } from "@/components/money/screen";
import { toast } from "@/hooks/use-toast";
import { isPhone, kept } from "@/money/device";
import { canShare, copyText, share, sharePicture } from "@/money/details/copy";
import { KIND_LOOK, lookOf } from "@/money/details/kinds";
import RubOut from "@/money/details/RubOut";
import { useDetails } from "@/money/details/useDetails";
import { NoKey, openPhoto, removeDetail, saveDetail } from "@/services/moneyDetails";
import { takePhoto, warmReader } from "@/services/readPicture";
import { byUse, checkDetail, COMPANY, DETAIL_FIELDS, DETAIL_KINDS, detailLine, detailRows, findDetails, kindLabel, masked, MAX_PHOTOS, neverKept, readDetails, upiLink, wholeText, type Detail, type DetailDraft, type DetailKind, type DetailRow } from "@/utils/moneyDetails";

/**
 * "My details" (owner, 2026-12-25): bank accounts, UPI, cards, PAN, GST and addresses in one place, got in by a photo, a paste or by hand, and given out
 * again with one tap. The rules are in `utils/moneyDetails`, how it is sealed in `utils/moneySeal`. `sure(run)`: runs at once when somebody has just
 * shown who they are, else asks first.
 */

const say = (title: string, description?: string, bad = false) => { toast({ title, description, className: "mn mn-toast", variant: bad ? "destructive" : "default" }); };
const OWNER = "dts.money.detailOwner";
const ownerName = (d: { owner: string }) => (d.owner === COMPANY ? "Company" : "Only me");

interface Taken { bytes: Uint8Array; blob: Blob }
interface Form {
  had?: Detail; draft: DetailDraft; owner: string; keep: string[]; add: Taken[];
  /** "bank.number": the reader was not certain. */
  unsure: string[]; note?: string;
  /** More were found in the same photo or text. */
  rest: DetailDraft[]; at: number; of: number;
}
type Step = { at: "list" } | { at: "add" } | { at: "paste" } | { at: "reading"; blob: Blob } | { at: "form" } | { at: "rub"; n: number } | { at: "view"; id: string } | { at: "qr"; id: string } | { at: "photo"; id: string; photo: string };

const emptyDraft = (kind: DetailKind): DetailDraft => ({ kind, title: "", fields: {}, extras: kind === "other" ? [{ label: "", value: "" }] : [] });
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
  /** The app was locked over a photo or a form: whoever opens it now may have done so with a look alone, so what is open here is covered until they prove it. */
  const [covered, setCovered] = useState(false);
  useEffect(() => { if (shut) { setStep((s) => (s.at === "photo" ? { at: "view", id: s.id } : s)); setCovered(true); } }, [shut]);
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
    list: undefined, add: () => setStep({ at: "list" }), paste: () => setStep({ at: "add" }), reading: () => { turn.current++; setStep(form ? { at: "form" } : { at: "add" }); },
    form: () => void leaveForm(() => setStep(form?.had ? { at: "view", id: form.had.id } : { at: "list" })), rub: () => setStep({ at: "form" }),
    view: () => setStep({ at: "list" }), qr: () => one && setStep({ at: "view", id: one.id }), photo: () => one && setStep({ at: "view", id: one.id }),
  }[step.at];

  const open = (f: Partial<Form> & { draft: DetailDraft }) => {
    const last = kept.get(OWNER) === COMPANY ? COMPANY : uid;
    setForm({ owner: last, keep: [], add: [], unsure: [], rest: [], at: 1, of: 1, ...f });
    setError(null); setStep({ at: "form" });
  };
  const leftWords = (words: string[]) => (words.length ? `${words.join(" and ")} left out: that is never kept here.` : "");

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++turn.current, into = form;
    setStep({ at: "reading", blob: file });
    let got: Awaited<ReturnType<typeof takePhoto>>;
    try { got = await takePhoto(file, () => mine !== turn.current || !alive.current); } catch {
      if (mine === turn.current && alive.current) { say("This is not a picture that can be opened", "Try a photo or a screenshot.", true); setStep(into ? { at: "form" } : { at: "add" }); }
      return;
    }
    if (mine !== turn.current || !alive.current) return;
    const photo = taken(got.photo), notes = [leftWords(got.leftOut), got.covered ? "The CVV is covered in the photo." : ""];
    setTyped(true);
    if (into) { // one more photo for what is being typed: it fills only what is empty
      const same = got.drafts.find((d) => d.kind === into.draft.kind);
      setForm({ ...into, add: [...into.add, photo], draft: { ...into.draft, fields: { ...same?.fields, ...Object.fromEntries(Object.entries(into.draft.fields).filter(([, v]) => v)) } }, note: notes.filter(Boolean).join(" ") || into.note,
        unsure: [...into.unsure, ...got.unsure.filter((u) => same && !into.draft.fields[u.split(".")[1]])] });
      setStep({ at: "form" });
      return;
    }
    if (got.drafts.length) { open({ draft: got.drafts[0], rest: got.drafts.slice(1), of: got.drafts.length, add: [photo], unsure: got.unsure, note: notes.filter(Boolean).join(" ") }); buzz(); return; }
    const rows = got.rows.split("\n").filter((r) => r && !neverKept(r)).join("\n");
    open({ draft: rows ? { ...emptyDraft("other"), extras: [{ label: "Text", value: rows.slice(0, 400) }] } : emptyDraft("bank"), add: [photo],
      note: [got.failed ? "The photo could not be read on this phone. Type the details; the photo is kept with them." : "No bank, card or PAN was found in it. Choose what it is; the photo is kept with it.", ...notes].filter(Boolean).join(" ") });
  };
  const onPaste = (text: string) => {
    const got = readDetails(text);
    setTyped(true); setPaste("");
    if (got.drafts.length) { open({ draft: got.drafts[0], rest: got.drafts.slice(1), of: got.drafts.length, note: leftWords(got.leftOut) }); return; }
    const lines = text.split(/\r?\n/).filter((l) => l.trim() && !neverKept(l)).join("\n");
    open({ draft: { ...emptyDraft("other"), extras: [{ label: "Text", value: lines.slice(0, 400) }] }, note: leftWords(got.leftOut) || "Nothing in it looks like a bank, a card or a PAN. Give it a name, and it is kept as it is." });
  };

  const save = async () => {
    if (!form || saving) return;
    const checked = checkDetail(form.draft);
    if ("problem" in checked) { setError({ text: checked.problem, at: checked.at }); return; }
    setSaving(true); setError(null);
    try {
      const id = await saveDetail(checked.ok, form.owner, uid, { keep: form.keep, add: form.add.map((p) => p.bytes) }, form.had, () => say("One of your details was not saved", "The server refused it. Open it and save it once more.", true));
      kept.set(OWNER, form.owner === COMPANY ? COMPANY : "me");
      if (!alive.current) return;
      buzz(); setFresh(id);
      if (form.rest.length) setForm({ ...form, draft: form.rest[0], rest: form.rest.slice(1), at: form.at + 1, note: undefined });
      else { setForm(null); setTyped(false); setStep({ at: "list" }); }
    } catch (e) {
      if (alive.current) setError({ text: e instanceof NoKey ? "It could not be locked away safely: that needs the internet once. Try again in a moment." : "Not saved. Look at the internet and try again." });
    } finally { if (alive.current) setSaving(false); }
  };

  const hidden = covered && ["form", "rub", "reading", "paste"].includes(step.at);
  // Nothing of it is open: there is nothing to cover.
  useEffect(() => { if (covered && !shut && !hidden) setCovered(false); }, [covered, shut, hidden]);

  const title = step.at === "form" ? form!.had ? "Edit" : form!.of > 1 ? `Check and save · ${form!.at} of ${form!.of}` : form!.add.length || form!.note ? "Check and save" : "New detail"
    : { list: "My details", add: "Add a detail", paste: "Paste a text", reading: "Reading the photo", rub: "Rub out", qr: "Get paid by QR", photo: "Photo", view: one ? kindLabel(one.kind) : "" }[step.at];

  return (
    <>
      <MoneySheet title={title} onClose={close} onBack={back} locked={saving} onSubmit={step.at === "form" && !hidden ? (e) => { e.preventDefault(); void save(); } : undefined}
        footer={step.at === "list" && all.length > 0 ? <button type="button" className="mn-btn is-solid is-big" onClick={() => setStep({ at: "add" })} data-test="detail-add"><Plus size={19} strokeWidth={2.6} aria-hidden="true" />Add a detail</button>
          : hidden ? <button type="button" className="mn-btn is-solid is-big" onClick={() => sure(() => setCovered(false))} data-test="detail-uncover">Show it again</button>
          : step.at === "form" ? <>
            {error && <p className="mn-error" role="alert" data-test="detail-error"><CircleAlert size={17} strokeWidth={2.3} aria-hidden="true" /><span>{error.text}</span></p>}
            <button type="submit" className="mn-btn is-solid is-big" disabled={saving} data-test="detail-save">{saving && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}<span>{saving ? "Locking it away…" : form!.rest.length ? "Save and next" : "Save"}</span></button>
            {form!.rest.length > 0 && <button type="button" className="mn-link md-skip" disabled={saving} onClick={() => { setError(null); setForm({ ...form!, draft: form!.rest[0], rest: form!.rest.slice(1), at: form!.at + 1 }); }} data-test="detail-skip">Leave this one out</button>}
          </> : undefined}>
        {step.at === "list" && <List all={all} ready={ready} trouble={trouble} retry={retry} uses={uses} used={used} fresh={fresh} sure={sure} onOpen={(id) => setStep({ at: "view", id })} ways={<Ways onPhoto={onPhoto} onPaste={() => setStep({ at: "paste" })} onType={() => open({ draft: emptyDraft("bank") })} />} />}
        {step.at === "add" && <Ways onPhoto={onPhoto} onPaste={() => setStep({ at: "paste" })} onType={() => open({ draft: emptyDraft("bank") })} />}
        {hidden && <div className="md-none"><span className="md-sign" aria-hidden="true"><LockSign size={30} strokeWidth={1.9} /></span><h3>The app was locked</h3><p>What you were writing is still here.</p></div>}
        {step.at === "paste" && !hidden && (
          <form className="md-paste" onSubmit={(e) => { e.preventDefault(); if (paste.trim()) onPaste(paste); }}>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={8} placeholder={"The message as it is:\n\nA/c name …\nA/c no …\nIFSC …"} aria-label="Text with the details" data-test="paste-box" />
            <p className="md-tip">It is read on this phone. CVV, PIN and OTP are left out.</p>
            {!paste && !!navigator.clipboard?.readText && <button type="button" className="mn-btn is-big" data-test="paste-now" onClick={() => void navigator.clipboard.readText().then((t) => (t.trim() ? onPaste(t) : say("Nothing is copied")), () => say("Hold the box and choose Paste"))}><ClipboardPaste size={18} aria-hidden="true" />Paste what I copied</button>}
            {paste.trim() && <button type="submit" className="mn-btn is-solid is-big" data-test="paste-read">Read it</button>}
          </form>
        )}
        {step.at === "reading" && !hidden && <Reading blob={step.blob} />}
        {step.at === "form" && !hidden && form && <Fields key={form.at} form={form} uid={uid} error={error} onChange={(f) => { setForm(f); setTyped(true); setError(null); }} onRub={(n) => setStep({ at: "rub", n })} onPhoto={onPhoto} />}
        {step.at === "rub" && !hidden && form?.add[step.n] && <RubOut photo={form.add[step.n].blob} onDone={(bytes) => { if (bytes) setForm({ ...form, add: form.add.map((p, i) => (i === step.n ? taken(bytes) : p)) }); setStep({ at: "form" }); }} />}
        {step.at === "view" && one && (
          <View key={one.id} one={one} locked={locked} sure={sure} onUsed={() => used(one.id)} onQr={() => setStep({ at: "qr", id: one.id })} onPhoto={(photo) => setStep({ at: "photo", id: one.id, photo })}
            onEdit={() => sure(() => { setTyped(false); open({ had: one, draft: { kind: one.kind, title: one.title, fields: one.fields, extras: one.extras }, owner: one.owner, keep: one.photos }); })}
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
  const both = all.some((d) => d.owner === COMPANY) && all.some((d) => d.owner !== COMPANY);
  const shown = useMemo(() => byUse(findDetails(all, search).filter((d) => !both || whose === "all" || (d.owner === COMPANY) === (whose === "company")), uses), [all, search, whose, both, uses]);
  const quick = (d: Detail) => {
    const run = async () => {
      const text = d.kind === "card" ? d.fields.number : d.kind === "upi" ? d.fields.upi : d.kind === "pan" ? d.fields.pan : d.kind === "gst" ? d.fields.gstin : wholeText(d);
      if (await copyText(text, ["card", "bank", "pan"].includes(d.kind))) { buzz(); setCopied(d.id); used(d.id); } else TAP_AGAIN();
    };
    if (["card", "bank", "pan"].includes(d.kind)) sure(() => void run()); else void run();
  };
  if (trouble && !all.length) return trouble === "key"
    ? <Trouble title="Your details could not be opened" text="The first time on this phone it needs the internet. After that they open without it." onRetry={retry} test="details-trouble" />
    : <Trouble title="Your details did not come" text="Look at the internet and try again. Your sign-in may also be too old." onRetry={retry} test="details-trouble" />;
  if (!ready && !all.length) return <div className="md-grid" aria-label="Opening your details" role="status">{[0, 1, 2, 3].map((n) => <div key={n} className="md-tile is-ghost" />)}</div>;
  if (!all.length) return <>
    <div className="md-none"><span className="md-sign" aria-hidden="true"><LockSign size={30} strokeWidth={1.9} /></span><h3>Give your details with one tap</h3><p>Bank accounts, UPI, cards, PAN, GST, addresses. Take a photo once; copy, share or show a QR whenever somebody asks.</p></div>
    {ways}
  </>;
  return (
    <>
      {(all.length > 5 || search) && <div className="mn-search md-search"><Search size={17} strokeWidth={2.3} aria-hidden="true" /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, bank or last digits" aria-label="Search your details" data-test="detail-search" />{search && <button type="button" onClick={() => setSearch("")} aria-label="Clear"><X size={14} strokeWidth={3} /></button>}</div>}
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
function Ways({ onPhoto, onPaste, onType }: { onPhoto: (f: File | undefined) => void; onPaste: () => void; onType: () => void }) {
  const camera = useRef<HTMLInputElement>(null), album = useRef<HTMLInputElement>(null);
  const pick = (ref: React.RefObject<HTMLInputElement>) => { warmReader(); ref.current?.click(); };
  const input = { type: "file", accept: "image/*", hidden: true, onChange: (e: React.ChangeEvent<HTMLInputElement>) => { onPhoto(e.target.files?.[0]); e.target.value = ""; } } as const;
  return (
    <div className="md-ways">
      <input ref={camera} {...input} capture="environment" data-test="photo-camera" /><input ref={album} {...input} data-test="photo-album" />
      {isPhone && <button type="button" className="md-way is-first" onClick={() => pick(camera)} data-test="way-camera"><span aria-hidden="true"><Camera size={30} strokeWidth={1.8} /></span><b>Take a photo</b><small>Passbook, cheque, card or PAN. The details fill in by themselves.</small></button>}
      <button type="button" className={`md-way${isPhone ? "" : " is-first"}`} onClick={() => pick(album)} data-test="way-album"><span aria-hidden="true"><Images size={24} strokeWidth={1.9} /></span><b>{isPhone ? "Gallery" : "Choose a photo"}</b>{!isPhone && <small>Passbook, cheque, card or PAN. The details fill in by themselves.</small>}</button>
      <button type="button" className="md-way" onClick={onPaste} data-test="way-paste"><span aria-hidden="true"><ClipboardPaste size={24} strokeWidth={1.9} /></span><b>Paste</b></button>
      <button type="button" className="md-way" onClick={onType} data-test="way-type"><span aria-hidden="true"><Keyboard size={24} strokeWidth={1.9} /></span><b>Type</b></button>
      <p className="md-tip"><LockSign size={14} strokeWidth={2.4} aria-hidden="true" /> Photos are read on this {isPhone ? "phone" : "computer"} and kept locked. CVV, PIN, OTP and passwords are never kept.</p>
    </div>
  );
}

function usePicture(blob: Blob | null): string {
  const [url, setUrl] = useState("");
  useEffect(() => { if (!blob) { setUrl(""); return; } const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url;
}

function Reading({ blob }: { blob: Blob }) {
  const url = usePicture(blob), [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 7000); return () => clearTimeout(t); }, []);
  return (
    <div className="md-reading" role="status">
      <div className="md-scan">{url && <img src={url} alt="" />}<i aria-hidden="true" /></div>
      <b>Reading it on this {isPhone ? "phone" : "computer"}…</b>
      <p>{slow ? "The first time takes longer: the reader itself is being fetched." : "The photo goes nowhere to be read."}</p>
    </div>
  );
}

// ── One of them ─────────────────────────────────────────────────────────────────────

/** Shown so long, then it covers itself again. */
const SHOWS_MS = 30_000;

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
  const main = secret ?? rows.find((r) => ["upi", "gstin", "address"].includes(r.key)) ?? rows[0];
  const foot = [one.fields.name, one.kind === "card" ? one.fields.expiry && `Valid till ${one.fields.expiry}` : one.kind === "bank" ? one.fields.ifsc : ""];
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

function Fields({ form, uid, error, onChange, onRub, onPhoto }: { form: Form; uid: string; error: { text: string; at?: string } | null; onChange: (f: Form) => void; onRub: (n: number) => void; onPhoto: (f: File | undefined) => void }) {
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
          <select value={draft.kind} onChange={(e) => { const kind = e.target.value as DetailKind; set({ kind, extras: kind === "other" && !draft.extras.length ? [{ label: "", value: "" }] : draft.extras }); }} data-test="detail-kind">{DETAIL_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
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
        <input ref={album} type="file" accept="image/*" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ""; }} data-test="form-photo" />
        {photos < MAX_PHOTOS && <button type="button" className="mn-link" onClick={() => { warmReader(); album.current?.click(); }} data-test="form-photo-add">{photos ? "One more photo" : "Add a photo"}</button>}
      </div>
      <Segmented label="Who sees it" value={form.owner === COMPANY ? "company" : "me"} onChange={(k) => { const to = k === "company" ? COMPANY : uid; if (to !== form.owner) onChange({ ...form, owner: to }); }} options={[{ key: "me", label: "Only me", test: "owner-me" }, { key: "company", label: "Company", test: "owner-company" }]} />
      <p className="md-tip">{form.owner === COMPANY ? "The four money admins can see and copy it." : "Nobody else sees it, also not the other admins."}</p>
    </div>
  );
}
