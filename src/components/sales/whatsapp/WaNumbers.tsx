/** "Copy numbers" (owner, 2026-12-31): from – to by serial number, free of the daily limit, with the history of what was copied. */
import { useState } from "react";
import { ArrowLeft, Copy, History } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatPhoneDisplay } from "@/utils/phone";
import { waTime } from "@/utils/waChats";
import { nextRange, pickRange, rangeText, type WaCopies, type WaCopy, type WaListName, type WaRangePerson } from "@/utils/waRange";
import { WA_ICON_BUTTON } from "./WaParts";

interface Props {
  people: Record<WaListName, WaRangePerson[]>; start: WaListName; copies: WaCopies;
  /** Puts the text on the clipboard and keeps the history. True when it was copied. */
  onCopy: (text: string, entry: Omit<WaCopy, "atMs">, phones: string[]) => Promise<boolean>;
  onClose: () => void;
}
const LISTS: [WaListName, string][] = [["clients", "Clients"], ["leads", "Leads"]];
const when = (ms: number) => `${new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${waTime(ms)}`;
const chip = (on: boolean) => `h-10 flex-1 whitespace-nowrap rounded-full border px-2 text-[13px] font-medium sm:text-sm ${on ? "border-transparent bg-[var(--wa-chip)] text-[var(--wa-chip-text)]" : "border-[var(--wa-line)] text-[var(--wa-sub)] hover:bg-[var(--wa-hover)]"}`;

export default function WaNumbers({ people, start, copies, onCopy, onClose }: Props) {
  const [list, setList] = useState<WaListName>(start);
  const all = people[list];
  const first = nextRange(people[start], copies.phones);
  const [from, setFrom] = useState(String(first.from));
  const [to, setTo] = useState(String(first.to));
  const [names, setNames] = useState(true);
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const show = (r: { from: number; to: number }) => { setFrom(String(r.from)); setTo(String(r.to)); };
  const range = pickRange(all, Number(from), Number(to), copies.phones);
  const last = copies.log.find((c) => c.list === list);

  const copy = async () => {
    setBusy(true);
    const phones = range.list.map((p) => p.phone);
    const done = await onCopy(rangeText(range.list, names), { list, from: Number(from), to: Number(to), count: phones.length }, phones);
    // The next numbers stand ready.
    if (done) show(nextRange(all, { ...copies.phones, ...Object.fromEntries(phones.map((p) => [p, 1])) }));
    setBusy(false);
  };
  const box = (label: string, value: string, set: (v: string) => void, test: string) => (
    <label className="min-w-0 flex-1 text-sm text-[var(--wa-sub)]">{label}
      <input data-test={test} inputMode="numeric" value={value} onFocus={(e) => e.target.select()} onChange={(e) => set(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="mt-1 h-12 w-full rounded-xl bg-[var(--wa-field)] px-4 text-xl font-semibold tabular-nums text-[var(--wa-text)] outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--wa-green)]" />
    </label>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-test="wa-numbers" onOpenAutoFocus={(e) => e.preventDefault()} className="wa flex max-h-[92dvh] w-[calc(100vw-24px)] max-w-[430px] flex-col gap-0 overflow-hidden rounded-3xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-5 text-[var(--wa-text)] sm:rounded-3xl">
        <div className="flex items-center gap-1 pr-8">
          {history && <button type="button" aria-label="Back" onClick={() => setHistory(false)} className={`${WA_ICON_BUTTON} -ml-2`}><ArrowLeft className="h-5 w-5" /></button>}
          <DialogTitle className="min-w-0 flex-1 text-xl font-medium">{history ? "Copy history" : "Copy numbers"}</DialogTitle>
          {!history && <button type="button" data-test="wa-copy-history" aria-label="Copy history" title="Copy history" onClick={() => setHistory(true)} className={WA_ICON_BUTTON}><History className="h-5 w-5" /></button>}
        </div>
        <DialogDescription className="mt-1 text-sm text-[var(--wa-sub)]">{history ? "What you copied, the newest first." : "Not counted in the daily limit. Number 1 is the oldest."}</DialogDescription>

        {history ? (
          <ul data-test="wa-copy-log" className="wa-scroll mt-3 min-h-0 flex-1 divide-y divide-[var(--wa-line)] overflow-y-auto">
            {copies.log.length === 0 && <li className="py-10 text-center text-sm text-[var(--wa-sub)]">Nothing copied yet.</li>}
            {copies.log.map((c) => (
              <li key={`${c.atMs}-${c.from}`} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0"><span className="block text-base font-medium tabular-nums">{c.from} to {c.to}</span><span className="block text-sm text-[var(--wa-sub)]">{when(c.atMs)}</span></span>
                <span className="shrink-0 text-right text-sm text-[var(--wa-sub)]">{c.list === "leads" ? "Leads" : "Clients"}<span className="block tabular-nums">{c.count} copied</span></span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4 min-h-0 overflow-y-auto">
            <div className="flex gap-2">
              {LISTS.map(([key, label]) => <button key={key} type="button" data-test={`wa-range-${key}`} aria-pressed={list === key} onClick={() => { setList(key); show(nextRange(people[key], copies.phones)); }} className={chip(list === key)}>{label} {people[key].length}</button>)}
            </div>
            {all.length === 0 ? <p className="py-10 text-center text-sm text-[var(--wa-sub)]">No numbers in this list yet.</p> : <>
              <div className="mt-4 flex gap-3">{box("From", from, setFrom, "wa-from")}{box("To", to, setTo, "wa-to")}</div>
              <div className="mt-3 flex gap-2">
                {[50, 100, 200].map((n) => { const end = Math.min(all.length, (Number(from) || 1) + n - 1); return <button key={n} type="button" data-test={`wa-range-${n}`} onClick={() => { setFrom(String(Number(from) || 1)); setTo(String(end)); }} className={chip(Number(to) - Number(from) + 1 === n)}>{n}</button>; })}
                <button type="button" data-test="wa-range-all" onClick={() => show({ from: 1, to: all.length })} className={chip(from === "1" && to === String(all.length))}>All</button>
              </div>
              <div data-test="wa-range-info" role="status" className="mt-4 rounded-2xl bg-[var(--wa-field)] px-4 py-3 text-sm">
                {!range.ok ? <p className="text-[var(--wa-bad)]">Choose numbers from 1 to {all.length}.</p> : <>
                  {[[from, all[Number(from) - 1]], ...(from === to ? [] : [[to, all[Number(to) - 1]]])].map(([n, p]) => <p key={n as string} className="flex gap-2"><span className="shrink-0 tabular-nums text-[var(--wa-sub)]">{n as string}</span><span className="truncate">{(p as WaRangePerson).name || formatPhoneDisplay((p as WaRangePerson).phone)}</span></p>)}
                  {range.before > 0 && <p data-test="wa-range-before" className="mt-1 font-medium text-[var(--wa-bad)]">{range.before} of these {range.before === 1 ? "was" : "were"} copied before.</p>}
                  {range.stopped > 0 && <p className="mt-1 text-[var(--wa-sub)]">{range.stopped} asked for no more offers and {range.stopped === 1 ? "is" : "are"} left out.</p>}
                </>}
              </div>
              <div className="mt-3 flex gap-2">
                <button type="button" aria-pressed={names} onClick={() => setNames(true)} className={chip(names)}>Names and numbers</button>
                <button type="button" data-test="wa-only-numbers" aria-pressed={!names} onClick={() => setNames(false)} className={chip(!names)}>Only numbers</button>
              </div>
              <button type="button" data-test="wa-range-copy" disabled={!range.list.length || busy} onClick={() => void copy()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--wa-green)] text-[15px] font-medium text-[var(--wa-on-green)] disabled:opacity-50"><Copy className="h-[18px] w-[18px]" />Copy {range.list.length || ""} {range.list.length === 1 ? "number" : "numbers"}</button>
              {last && <p data-test="wa-last-copy" className="mt-3 text-center text-[13px] text-[var(--wa-sub)]">Last copied: {last.from} to {last.to}, {when(last.atMs)}</p>}
            </>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
