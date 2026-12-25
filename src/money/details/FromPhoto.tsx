import { useEffect, useRef, useState } from "react";
import { Camera, Check, Eye, Lock as LockSign, Pencil, Undo2, Users } from "lucide-react";
import { Segmented } from "@/components/money/parts";
import { isPhone } from "@/money/device";
import { KIND_LOOK, lookOf } from "@/money/details/kinds";
import type { HowFar } from "@/services/readPicture";
import { COMPANY, detailRows, kindLabel, masked, MAX_PHOTOS, type Detail, type DetailDraft } from "@/utils/moneyDetails";

/**
 * From a photo to a kept detail without a finger on the keyboard (owner, 2026-12-25: "after I gave the photo there must be no work for me"). While it is
 * read, every line lights up where it stands. What is certain is kept by itself, and shown beside the photo with a way back.
 */

export function usePicture(blob: Blob | null): string {
  const [url, setUrl] = useState("");
  useEffect(() => { if (!blob) { setUrl(""); return; } const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url;
}

export interface Progress { coming: number; lines: [number, number][][]; done: number; of: number }
export const NOTHING_YET: Progress = { coming: 1, lines: [], done: 0, of: 0 };
export const further = (p: Progress, how: HowFar): Progress => ("line" in how ? { coming: 1, lines: [...p.lines, how.line], done: how.done, of: how.of } : { ...p, coming: how.coming });

export function Reading({ blob, n, of, how, saving }: { blob: Blob; n: number; of: number; how: Progress; saving: boolean }) {
  const url = usePicture(blob), [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const fetching = how.coming < 1 && !how.lines.length, part = saving ? 1 : fetching ? how.coming : how.of ? how.done / how.of : 0;
  return (
    <div className="md-reading">
      <div className="md-scan">
        {url && <img src={url} alt="" onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />}
        {size && <svg viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true">{how.lines.map((l, i) => <polygon key={i} points={l.map(([x, y]) => `${x * size.w},${y * size.h}`).join(" ")} />)}</svg>}
        {!how.lines.length && !saving && <i aria-hidden="true" />}
      </div>
      <div className="md-bar" aria-hidden="true"><i style={{ transform: `scaleX(${part})` }} /></div>
      <b role="status">{saving ? "Locking it away…" : fetching ? "Getting the reader ready…" : of > 1 ? `Reading photo ${n} of ${of}…` : "Reading it…"}</b>
      <p>{fetching ? "Only the first time on this phone." : `It is read on this ${isPhone ? "phone" : "computer"}. The photo goes nowhere for it.`}</p>
    </div>
  );
}

/** Shown so long, then it covers itself again. */
export const SHOWS_MS = 30_000;

/** One that was kept by itself. `before`: it was there already and was only filled up. `until`: so long (ms) it stands open, then it is covered like any other. */
export interface Kept { until: number; id: string; draft: DetailDraft; owner: string; unsure: string[]; photo?: Blob; before?: Detail; /** How many of its photos, the first ones, were there before. */ olds?: number }

export function KeptOne({ item, now, busy, note, sure, onOwner, onUndo, onEdit, onOther }: { item: Kept; now?: Detail; busy: boolean; note?: string; sure: (run: () => void) => void; onOwner: (company: boolean) => void; onUndo: () => void; onEdit: (field?: string) => void; onOther: () => void }) {
  const one = now ?? item.draft, owner = now?.owner ?? item.owner, url = usePicture(item.photo ?? null), rows = detailRows(one), Icon = KIND_LOOK[one.kind].icon;
  const asks = (key: string) => item.unsure.includes(`${one.kind}.${key}`) && one.fields[key] === item.draft.fields[key];
  // Who gave the photo may compare it with what was read. What was there before (a customer ID, say) is not in that photo: it stays covered.
  const time = useRef(item.until - Date.now()), [open, setOpen] = useState<"all" | "photo" | "none">(time.current <= 0 ? "none" : item.before ? "photo" : "all");
  useEffect(() => { if (open === "none") return; const t = setTimeout(() => setOpen("none"), time.current); return () => clearTimeout(t); }, [open]);
  const covers = open !== "all" && (rows.some((r) => r.secret) || (!!url && open === "none"));
  const more = (now?.photos.length ?? 1) < MAX_PHOTOS;
  return (
    <section className="md-kept" aria-label={one.title} data-test="kept">
      <header style={lookOf(one.kind)}>
        <span className="md-glyph" aria-hidden="true"><Icon size={21} strokeWidth={2} /></span>
        <div><b>{one.title}</b><small>{kindLabel(one.kind)} · {owner === COMPANY ? <Users size={13} strokeWidth={2.3} aria-hidden="true" /> : <LockSign size={12} strokeWidth={2.5} aria-hidden="true" />} {owner === COMPANY ? "Company" : "Only me"}</small></div>
        <i data-test="kept-saved"><Check size={15} strokeWidth={3.2} aria-hidden="true" />{item.before ? "Filled up" : "Saved"}</i>
      </header>
      {url && open !== "none" && <img className="md-kept-photo" src={url} alt="The photo that is kept with it" />}
      {note && <p className="md-note" role="status" data-test="detail-note">{note}</p>}
      <div className="mn-group">
        {rows.map((r) => (
          <button type="button" key={r.key} className="md-row" onClick={() => onEdit(r.key)} data-ask={asks(r.key) || undefined} data-test={`kept-${r.key}`}>
            <span><small>{r.label}</small><b className="mn-num">{open === "all" ? r.shown : masked(r)}</b></span>
            {asks(r.key) ? <i className="md-check">Check</i> : <i aria-hidden="true"><Pencil size={15} /></i>}
          </button>
        ))}
      </div>
      {covers && <button type="button" className="mn-btn is-big" onClick={() => sure(() => { time.current = SHOWS_MS; setOpen("all"); })} data-test="kept-eye"><Eye size={18} aria-hidden="true" />Show the number</button>}
      <Segmented label="Who sees it" value={owner === COMPANY ? "company" : "me"} onChange={(k) => { if (!busy && (k === "company") !== (owner === COMPANY)) onOwner(k === "company"); }} options={[{ key: "me", label: "Only me", test: "kept-me" }, { key: "company", label: "Company", test: "kept-company" }]} />
      <div className="md-kept-acts">
        <button type="button" disabled={busy} onClick={onUndo} data-test="kept-undo"><Undo2 size={17} aria-hidden="true" />Undo</button>
        {more && <button type="button" disabled={busy} onClick={onOther} data-test="kept-other"><Camera size={17} aria-hidden="true" />Add the other side</button>}
      </div>
    </section>
  );
}
