import { useId, useRef, useState } from "react";
import "@/components/money/nidhi/charts.css";
import { ALL_SKIN } from "@/components/money/accountStyle";
import BalanceChart from "@/components/money/BalanceChart";
import { categoryLook, shortCategory } from "@/components/money/categoryStyle";
import { dayName } from "@/components/money/chartMath";
import type { CardBook } from "@/components/money/nidhi/cards";
import { CategoryTile, Segmented, Swatch } from "@/components/money/parts";
import { emsOf, fitVars, shareText, shortDay } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import { dayHeading, type BalancePoint } from "@/utils/moneyAccounts";
import type { NidhiChart } from "@/utils/nidhi";
import { slicesOf, type FiguresCard, type Slice, type Step } from "@/utils/nidhiLookup";

/**
 * The charts in the talk with Nidhi (2026-12-23, owner: "graphs, pie charts, interactively"): where the money went as a pie or as bars, and when, day by
 * day. One answer, seen in up to three ways; it opens with the one that suits the question, or the one that was asked for. A finger on it says the exact
 * figure, so nothing has to be read off an axis. The figures are the lookup's (`nidhiLookup`); nothing is added up here.
 */

type ChartBook = Pick<CardBook, "today" | "nameOf" | "skins">;
/** One part of the whole. Its colour is its category's or its account's, never its place in the row. */
interface Part { key: string; label: string; total: number; pct: number; hue: string; sign: React.ReactNode; fade?: number }

const hueOf = (hue: string, fade?: number) => ({ "--hue": hue, ...(fade ? { "--fade": fade } : {}) }) as React.CSSProperties;
const Dot = ({ hue, fade }: { hue: string; fade?: number }) => <i className="nc-dot" style={hueOf(hue, fade)} aria-hidden="true" />;

function partsOf(card: FiguresCard, book: ChartBook): Part[] {
  if (card.accounts) {
    const shares = new Map(slicesOf(card.accounts.filter((a) => a.balance > 0).map((a) => ({ name: a.id, total: a.balance }))).map((s) => [s.name, s.pct]));
    return card.accounts.map((a) => ({ key: a.id, label: book.nameOf(a.id), total: a.balance, pct: shares.get(a.id) ?? 0, hue: (book.skins.get(a.id) ?? ALL_SKIN)[0], sign: <Swatch skin={book.skins.get(a.id)} /> }));
  }
  // A card kept from before there were charts has only its rows.
  const of = card.charts?.of, slices: Slice[] = card.charts?.slices ?? card.rows.map((r) => ({ name: r.category, total: r.total, pct: r.pct }));
  return slices.map((s, i): Part => {
    const own = { key: s.rest ? "rest" : s.name, total: s.total, pct: s.pct };
    if (s.rest) return { ...own, label: `Other (${s.rest})`, hue: "var(--mn-out-mark)", sign: <Dot hue="var(--mn-out-mark)" /> };
    // What one category was paid for: all of it in that category's colour, the biggest the strongest.
    if (of) { const hue = categoryLook(of).hue, fade = 1 - i * 0.15; return { ...own, label: s.name, hue, fade, sign: <Dot hue={hue} fade={fade} /> }; }
    return { ...own, label: shortCategory(s.name), hue: categoryLook(s.name).hue, sign: <CategoryTile category={s.name} size="tiny" /> };
  });
}

export default function Charts({ card, book }: { card: FiguresCard; book: ChartBook }) {
  const [chosen, setChosen] = useState<NidhiChart | null>(null);
  const parts = partsOf(card, book), { steps = [], held, of, asked } = card.charts ?? {};
  const pie = parts.filter((p) => p.total > 0), months = steps.some((s) => s.to !== s.from);
  const ways: { key: NidhiChart; label: string; test: string }[] = [
    // A debt is no slice of anything.
    ...(pie.length > 1 && parts.every((p) => p.total >= 0) ? [{ key: "pie" as const, label: "Pie", test: "nidhi-chart-pie" }] : []),
    ...(parts.length > 0 ? [{ key: "bars" as const, label: "Bars", test: "nidhi-chart-bars" }] : []),
    ...((held ? held.length > 2 : steps.length > 1) ? [{ key: "days" as const, label: months ? "Months" : "Days", test: "nidhi-chart-days" }] : []),
  ];
  if (ways.length === 0) return null;
  /** How much is where: the accounts by name. When did it go: day by day. Where did it go: the pie. */
  const suits: NidhiChart = card.about === "balance" ? "bars" : of || card.about === "overview" ? "days" : "pie";
  const has = (key: NidhiChart | null | undefined) => ways.find((w) => w.key === key)?.key, now = has(chosen) ?? has(asked) ?? has(suits) ?? ways[0].key;
  return (
    <div className="nc" data-accounts={card.accounts ? true : undefined} data-test="nidhi-charts">
      {ways.length > 1 && <Segmented label="How to show it" value={now} onChange={(key) => setChosen(key as NidhiChart)} options={ways} />}
      {now === "pie" ? <Pie parts={pie} word={card.about === "balance" ? "total" : card.about === "received" ? "received" : "spent"} total={card.about === "overview" ? card.spent ?? 0 : card.value} />
        : now === "bars" ? <Bars parts={parts} shares={!card.accounts} />
          : held ? <Held points={held} today={book.today} />
            : <Columns steps={steps} about={card.about} hue={of ? categoryLook(of).hue : undefined} today={book.today} />}
    </div>
  );
}

// ── Pie ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Degrees between two slices: about 2px of the card. */
const GAP = 2;
const spot = (deg: number, r = 40) => ({ x: Math.sin((deg * Math.PI) / 180) * r, y: -Math.cos((deg * Math.PI) / 180) * r });
const xy = (deg: number) => { const p = spot(deg); return `${(50 + p.x).toFixed(2)} ${(50 + p.y).toFixed(2)}`; };

/** The slices and their rows are one: a tap on either lifts the slice, and the middle says it. The same one again, and the middle is the whole. */
function Pie({ parts, total, word }: { parts: Part[]; total: number; word: string }) {
  const [on, setOn] = useState<number | null>(null), mask = `nc-${useId().replace(/:/g, "")}`;
  const pick = (i: number) => setOn((was) => (was === i ? null : i));
  const whole = parts.reduce((n, p) => n + p.total, 0), said = on === null ? undefined : parts[on], text = formatMoney(said ? said.total : total);
  let from = 0;
  const arcs = parts.map((p) => {
    const turn = (p.total / whole) * 360, a = from + GAP / 2, b = Math.max(a + 0.8, from + turn - GAP / 2), lift = spot(from + turn / 2, 2.4);
    from += turn;
    return { d: `M${xy(a)}A40 40 0 ${b - a > 180 ? 1 : 0} 1 ${xy(b)}`, lift: `translate(${lift.x.toFixed(2)}px, ${lift.y.toFixed(2)}px)` };
  });
  const onKey = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const rows = [...e.currentTarget.querySelectorAll("button")], next = (rows.indexOf(document.activeElement as HTMLButtonElement) + by + rows.length) % rows.length;
    setOn(next);
    rows[next].focus();
  };
  return (
    <div className="nc-pie">
      <div className="nc-ring">
        <svg viewBox="0 0 100 100" role="img" aria-label={`Pie chart, ${parts.map((p) => `${p.label} ${shareText(p.pct)}`).join(", ")}`} data-on={said ? true : undefined}>
          {/* It is drawn once, clockwise from the top: what uncovers it is this circle. */}
          <mask id={mask} maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110"><circle className="nc-sweep" cx="50" cy="50" r="28" fill="none" stroke="#fff" strokeWidth="56" pathLength={1} transform="rotate(-90 50 50)" /></mask>
          <g mask={`url(#${mask})`}>
            {arcs.map((a, i) => <path key={parts[i].key} d={a.d} data-on={on === i || undefined} style={{ ...hueOf(parts[i].hue, parts[i].fade), transform: on === i ? a.lift : undefined }} onClick={() => pick(i)} data-test={`nidhi-slice-${i}`} />)}
          </g>
        </svg>
        <p className="nc-mid" aria-live="polite" data-test="nidhi-pie-mid"><small>{said ? said.label : word}</small><b className="mn-num" style={fitVars(emsOf(text))}>{text}</b>{said && <small>{shareText(said.pct)}</small>}</p>
      </div>
      <ul onKeyDown={onKey}>
        {parts.map((p, i) => (
          <li key={p.key}>
            <button type="button" aria-pressed={on === i} onClick={() => pick(i)} data-test={`nidhi-part-${i}`}>
              {p.sign}<span><b>{p.label}</b><small className="mn-num"><span>{formatMoney(p.total)}</span><span>{shareText(p.pct)}</span></small></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Bars ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Everything at once, nothing to tap: the longest is the most. */
function Bars({ parts, shares }: { parts: Part[]; shares: boolean }) {
  const most = Math.max(1, ...parts.map((p) => Math.abs(p.total)));
  return (
    <ul className="nc-bars" data-test="nidhi-bars">
      {parts.map((p) => (
        <li key={p.key}>
          {p.sign}<span>{p.label}</span><b className="mn-num">{formatMoney(p.total)}{shares && <small>{shareText(p.pct)}</small>}</b>
          {p.total !== 0 && <i style={{ ...hueOf(p.total < 0 ? "var(--mn-down-mark)" : p.hue, p.fade), width: `${Math.max(2, (Math.abs(p.total) / most) * 100)}%` }} />}
        </li>
      ))}
    </ul>
  );
}

// ── Day by day ────────────────────────────────────────────────────────────────────────────────────────────────────

const Said = ({ name, children }: { name: string; children: React.ReactNode }) => <p className="nc-said" data-test="nidhi-day"><span>{name}</span>{children}</p>;

/** A column a day (or a month). What came stands on the line, what went hangs below it: the two are told apart without their colours. */
function Columns({ steps, about, hue, today }: { steps: Step[]; about: FiguresCard["about"]; hue?: string; today: string }) {
  const [on, setOn] = useState<number | null>(null);
  const press = useRef<{ was: number | null; from: number } | null>(null);
  const both = about === "overview", last = steps.length - 1, top = (of: (s: Step) => number) => Math.max(0, ...steps.map(of));
  const over = (s: Step) => (about === "spent" ? s.spent : s.received), under = (s: Step) => (both ? s.spent : 0), high = top(over), all = high + top(under) || 1;
  // Until a finger is on it, it says its own highest day: that is what somebody looks for.
  const spent = about === "spent" || (both && top((s) => s.spent) > 0), size = (s: Step) => (spent ? s.spent : s.received);
  const best = steps.reduce((b, s, i) => (size(s) > size(steps[b]) ? i : b), 0), at = steps[on ?? best];
  const name = (s: Step) => (s.to === s.from ? dayHeading(s.from, today) : `${shortDay(s.from)} \u2013 ${shortDay(s.to)}`);
  const words = (s: Step) => (both ? `in ${formatMoney(s.received)}, out ${formatMoney(s.spent)}` : formatMoney(over(s)));

  const dayUnder = (e: React.PointerEvent<HTMLDivElement>): number | null => {
    const box = e.currentTarget.getBoundingClientRect();
    return box.width ? Math.min(last, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * steps.length))) : null;
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => { const i = dayUnder(e); press.current = { was: on, from: e.clientX }; if (i !== null) setOn(i); };
  const move = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerType !== "mouse" && !press.current) return; const i = dayUnder(e); if (i !== null) setOn(i); };
  /** Lifted, a finger leaves its day marked: it was in the way of reading it. The same day tapped again is let go. */
  const up = (e: React.PointerEvent<HTMLDivElement>) => { const p = press.current; press.current = null; if (e.pointerType !== "mouse" && p && Math.abs(e.clientX - p.from) < 6 && p.was === dayUnder(e)) setOn(null); };
  const onKey = (e: React.KeyboardEvent) => {
    const i = on ?? best, to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setOn(Math.min(last, Math.max(0, to)));
  };
  return (
    <>
      <Said name={`${on === null ? (spent ? "Ekkuva kharchu: " : "Ekkuva vachindi: ") : ""}${name(at)}`}>
        {both ? <span className="nc-two mn-num"><span><i data-came />In {formatMoney(at.received)}</span><span><i />Out {formatMoney(at.spent)}</span></span> : <b className="mn-num">{formatMoney(over(at))}</b>}
      </Said>
      <div className="nc-cols" tabIndex={0} role="slider" aria-label="Day by day" aria-valuemin={0} aria-valuemax={last} aria-valuenow={on ?? best} aria-valuetext={`${name(at)}: ${words(at)}`} data-on={on !== null || undefined} data-test="nidhi-columns"
        style={{ "--line": `${(high / all) * 100}%`, ...(hue ? { "--hue": hue } : {}) } as React.CSSProperties}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { press.current = null; }} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOn(null); }} onKeyDown={onKey}>
        {steps.map((s, i) => (
          <span key={s.from} data-on={i === on || undefined}>
            {over(s) > 0 && <i data-came={about !== "spent" || undefined} style={{ height: `max(3px, ${(over(s) / all) * 100}%)` }} />}
            {under(s) > 0 && <i data-under style={{ height: `max(3px, ${(under(s) / all) * 100}%)` }} />}
          </span>
        ))}
      </div>
      <div className="nc-ends" aria-hidden="true"><span>{shortDay(steps[0].from)}</span><span>{steps[last].to === today ? "Today" : shortDay(steps[last].to)}</span></div>
    </>
  );
}

/** What was held, day by day: the page's own line. */
function Held({ points, today }: { points: BalancePoint[]; today: string }) {
  const [on, setOn] = useState<number | null>(null), i = Math.min(on ?? points.length - 1, points.length - 1);
  return (
    <>
      <Said name={dayName(points, i, today)}><b className="mn-num">{formatMoney(points[i].balance)}</b></Said>
      <BalanceChart points={points} active={on} onActive={setOn} today={today} />
    </>
  );
}
