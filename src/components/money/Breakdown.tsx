import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { categoryLook, shortCategory } from "@/components/money/categoryStyle";
import { CategoryTile, Rupees } from "@/components/money/parts";
import { shareText } from "@/components/money/screen";
import { useCover } from "@/components/money/cover";
import { formatMoney } from "@/utils/formatters";

/** One line: its name is also what its sign and colour go by (`categoryLook`). */
export interface BreakdownRow { name: string; note: string; total: number; pct: number }

const FIRST = 5;

/** What a sum is made of: one bar in the lines' own colours, then the lines, the biggest first. Income & Expenses and Profit & Loss. */
export default function Breakdown({ title, rows, total, empty, onPick, foot }: {
  title: string;
  rows: BreakdownRow[];
  total: number;
  empty: string;
  /** Show what a line is made of. Without it the lines are only read. */
  onPick?: (name: string) => void;
  /** One more link under the lines. */
  foot?: React.ReactNode;
}) {
  const cover = useCover();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST);
  const inside = (r: BreakdownRow) => (
    <>
      <CategoryTile category={r.name} size="small" />
      <span className="mn-line-name"><span>{shortCategory(r.name)}</span><small>{r.note}</small></span>
      <span className="mn-line-val mn-num"><Rupees value={r.total} /><small>{shareText(r.pct)}</small></span>
    </>
  );
  return (
    <section className="mn-panel mn-card">
      <div className="mn-card-head"><h3>{title}</h3>{total > 0 && <span className="mn-num"><Rupees value={total} /></span>}</div>
      {rows.length === 0 ? <p className="mn-sub">{empty}</p> : (
        <>
          <div className="mn-share" aria-hidden="true">{rows.map((r) => <i key={r.name} style={{ flex: `${r.pct} 0 0`, "--hue": categoryLook(r.name).hue } as React.CSSProperties} />)}</div>
          <ul className="mn-lines">
            {shown.map((r) => (
              <li key={r.name}>
                {onPick ? (
                  <button type="button" className="mn-line" onClick={() => onPick(r.name)} aria-label={`${r.name}, ${cover(formatMoney(r.total))}, ${shareText(r.pct)}. Show these entries.`}>
                    {inside(r)}
                    <ChevronRight size={15} strokeWidth={2.4} color="var(--mn-ink3)" aria-hidden="true" />
                  </button>
                ) : <div className="mn-line">{inside(r)}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
      {(rows.length > FIRST || foot) && (
        <div className="mn-card-foot">
          {rows.length > FIRST && <button type="button" className="mn-link" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
          {foot}
        </div>
      )}
    </section>
  );
}
