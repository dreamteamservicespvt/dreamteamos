import type { CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";
import "@/components/money/tools/tools.css";

/** One thing the page can do beside the book itself. `note`: how it stands now, in a few words; null = not known yet. */
export interface MoneyTool { key: string; title: string; note: string | null; warn?: boolean; icon: LucideIcon; colors: [string, string]; busy?: boolean; onOpen: () => void }

/**
 * My details, Coming up, Budget, Collect, Given and owed: one row of signs with their names, as on a phone (2026-12-25, evening; five tiles before, which
 * pushed the entries a whole screen further down). How each stands is said by its label for a screen reader, and by a red dot when it is over.
 */
export default function MoneyTools({ tools }: { tools: MoneyTool[] }) {
  if (tools.length === 0) return null;
  return (
    <section className="mt" aria-label="Tools" data-test="tools">
      {tools.map(({ key, title, note, warn, icon: Icon, colors: [c1, c2], busy, onOpen }) => (
        <button type="button" key={key} className="mt-tile" style={{ "--c1": c1, "--c2": c2 } as CSSProperties} onClick={onOpen} aria-label={note ? `${title}: ${note}` : title} title={note ?? undefined} aria-busy={busy || undefined} data-test={key}>
          <span className="mt-sign" aria-hidden="true"><Icon size={23} strokeWidth={2} />{warn && <i />}</span>
          <b>{title}</b>
        </button>
      ))}
    </section>
  );
}
