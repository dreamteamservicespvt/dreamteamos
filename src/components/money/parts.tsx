import { useLayoutEffect, useRef, useState, useContext } from "react";
import { CloudOff } from "lucide-react";
import { Cover, DOTS } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";
import { categoryLook } from "@/components/money/categoryStyle";
import { accountIcon, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import type { AccountKind } from "@/utils/moneyAccounts";
import { cleanAmount, emsOf, fitVars, groupDigits, shortDay } from "@/components/money/screen";

/** The small shared pieces of the money screen. Their look is in `money.css`. */

/** Rupees with the sign, the ₹ and the paise as their own pieces, so a big figure can set them quieter than the digits. */
export function Rupees({ value, plus = false }: { value: number; plus?: boolean }) {
  const text = formatMoney(value), covered = useContext(Cover);
  if (covered) return <><span className="mn-cur">₹</span>{DOTS}</>;
  const parts = /^(\u2212?)₹\s?([\d,]+)(\.\d+)?$/.exec(text);
  if (!parts) return <>{text}</>;
  const [, minus, whole, paise] = parts;
  return <>{minus || (plus && value > 0 ? "+" : "")}<span className="mn-cur">₹</span>{whole}{paise && <span className="mn-paise">{paise}</span>}</>;
}

/**
 * The big total, digit by digit: when it changes only the digits that changed roll in, up when it grew and down when it fell,
 * so the eye sees what happened to it. A screen reader gets one plain copy, not eleven letters.
 */
export function RollingRupees({ value, still }: { value: number; still: boolean }) {
  // Kept until the next change: worked out again on every render, the digits would turn round halfway through their roll.
  const [last, setLast] = useState({ value, grew: true });
  if (last.value !== value) setLast({ value, grew: value > last.value });
  const covered = useContext(Cover), text = covered ? `₹${DOTS}` : formatMoney(value);
  const point = text.indexOf(".");
  return (
    <>
      <span className="mn-sr">{covered ? "Covered" : text}</span>
      <span className="mn-roll" aria-hidden="true" data-still={still || undefined} style={{ "--from": last.grew ? ".42em" : "-.42em" } as React.CSSProperties}>
        {[...text].map((c, i) => (
          <i key={`${text.length - i}${c}`} className={c === "₹" ? "mn-cur" : point >= 0 && i >= point ? "mn-paise" : undefined} style={{ "--d": i } as React.CSSProperties}>{c}</i>
        ))}
      </span>
    </>
  );
}

/** Holds a figure's place while it loads: as tall as the words around it, so nothing moves when the figure comes. */
export const Waiting = () => <i className="mn-skel is-word" aria-hidden="true" />;

/** In a page's place when what it stands on could not be read: no figure is better than a wrong one. */
export function Trouble({ title, text, onRetry, test }: { title: string; text: string; onRetry: () => void; test: string }) {
  return (
    <section className="mn-panel mn-empty" role="alert" data-test={test}>
      <CloudOff size={36} strokeWidth={1.6} aria-hidden="true" />
      <b>{title}</b>
      <p>{text}</p>
      <button type="button" className="mn-btn is-solid" onClick={onRetry}>Try again</button>
    </section>
  );
}

export function CategoryTile({ category, size }: { category: string; size?: "small" | "tiny" | "hero" }) {
  const { icon: Icon, hue } = categoryLook(category);
  const px = size === "hero" ? 30 : size === "small" ? 16 : size === "tiny" ? 12 : 20;
  return (
    <span className={`mn-tile${size ? ` is-${size}` : ""}`} style={{ "--hue": hue } as React.CSSProperties} aria-hidden="true">
      <Icon size={px} strokeWidth={size === "tiny" ? 2.4 : 2} />
    </span>
  );
}

export const Swatch = ({ skin }: { skin: AccountSkin | undefined }) => <i className="mn-swatch" style={skinVars(skin)} aria-hidden="true" />;

/** The same small card, big enough for its sign: in every list where an account is chosen. */
export function AccountBadge({ kind, skin }: { kind: AccountKind; skin: AccountSkin | undefined }) {
  const Icon = accountIcon(kind);
  return <span className="mn-swatch is-big" style={skinVars(skin)} aria-hidden="true"><Icon size={17} /></span>;
}

export interface SegmentOption<T extends string> { key: T; label: string; test?: string }

/** Equal segments and one sliding thumb. */
export function Segmented<T extends string>({ label, value, onChange, options, children, extraOn }: {
  label: string;
  value: T | null;
  onChange: (key: T) => void;
  options: readonly SegmentOption<T>[];
  /** One more segment of the caller's own (the date field), always last. */
  children?: React.ReactNode;
  extraOn?: boolean;
}) {
  const at = extraOn ? options.length : options.findIndex((o) => o.key === value);
  const style = { "--n": options.length + (children ? 1 : 0), "--i": Math.max(0, at) } as React.CSSProperties;
  return (
    <div className="mn-seg" role="group" aria-label={label} style={style} data-none={at < 0 || undefined}>
      {options.map((o) => (
        <button type="button" key={o.key} className="mn-seg-item" data-test={o.test} onClick={() => onChange(o.key)} aria-pressed={value === o.key}>{o.label}</button>
      ))}
      {children}
    </div>
  );
}

/** The phone's or the browser's own date picker, under a label people can read. */
export function DateField({ value, min, max, label, onChange, children, className = "", on }: {
  value: string; min?: string; max?: string; label: string; onChange: (day: string) => void; children?: React.ReactNode; className?: string; on?: boolean;
}) {
  return (
    <span className={`mn-date ${className}`} data-on={on || undefined}>
      <span aria-hidden="true">{children ?? shortDay(value)}</span>
      <input type="date" value={value} min={min} max={max} aria-label={label}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        // A click on a desktop date input only puts the cursor in it; people expect the calendar.
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* not allowed here: typing still works */ } }} />
    </span>
  );
}

/**
 * The big amount. It groups the digits the Indian way while they are typed, grows with them, and keeps the cursor where the
 * person left it: the commas move as digits are added, so the cursor is put back after the same number of digits.
 */
export function AmountField({ value, onChange, label, inputRef, test, allowMinus, row, pad }: {
  value: string; onChange: (raw: string) => void; label: string; inputRef?: React.RefObject<HTMLInputElement>; test?: string; allowMinus?: boolean;
  /** Inside a grouped row: ordinary size, at the right edge. */
  row?: boolean;
  /** The form's own number pad types here (`NumberPad`): the phone's keyboard stays away. */
  pad?: { has: boolean; open: boolean; setOpen: (open: boolean) => void };
}) {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const keep = useRef<number | null>(null);
  const shown = groupDigits(value);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || keep.current === null || document.activeElement !== el) return;
    let left = keep.current, at = 0;
    while (at < shown.length && left > 0) if (shown[at++] !== ",") left--;
    el.setSelectionRange(at, at);
    keep.current = null;
  });

  return (
    <label className={`mn-amount${row ? " is-row" : ""}`} style={fitVars(emsOf(`₹${shown}`))} data-empty={!value || undefined} data-pad={pad?.has ? (pad.open ? "open" : "shut") : undefined}>
      <span className="mn-sr">{label}</span>
      <span className="mn-cur" aria-hidden="true">₹</span>
      <span className="mn-amount-box">
        <span aria-hidden="true">{shown || "0"}</span>
        <input ref={ref} value={shown} inputMode={pad?.has ? "none" : "decimal"} placeholder="0" autoComplete="off" data-test={test}
          onFocus={() => pad?.setOpen(true)} onClick={() => pad?.setOpen(true)}
          onChange={(e) => {
            const before = e.target.value.slice(0, e.target.selectionStart ?? e.target.value.length);
            keep.current = cleanAmount(before, allowMinus).length;
            onChange(cleanAmount(e.target.value, allowMinus));
          }} />
      </span>
    </label>
  );
}
