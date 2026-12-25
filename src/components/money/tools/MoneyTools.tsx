import type { CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";
import { Waiting } from "@/components/money/parts";
import "@/components/money/tools/tools.css";

/** One thing the page can do beside the book itself. `note`: how it stands now, in a few words; null = not known yet. */
export interface MoneyTool { key: string; title: string; note: string | null; warn?: boolean; icon: LucideIcon; colors: [string, string]; busy?: boolean; onOpen: () => void }

/** My details, Coming up, Budget, Collect (2026-12-25): tiles two by two like the accounts, the first one wide when their number is odd. */
export default function MoneyTools({ tools }: { tools: MoneyTool[] }) {
  if (tools.length === 0) return null;
  return (
    <section className="mt" aria-label="Tools" data-test="tools">
      {tools.map(({ key, title, note, warn, icon: Icon, colors: [c1, c2], busy, onOpen }, i) => (
        <button type="button" key={key} className={`mt-tile${i === 0 && tools.length % 2 ? " is-wide" : ""}`} style={{ "--c1": c1, "--c2": c2 } as CSSProperties} onClick={onOpen} aria-busy={busy || undefined} data-test={key}>
          <span className="mt-sign" aria-hidden="true"><Icon size={21} strokeWidth={2.1} /></span>
          <span className="mt-words"><b>{title}</b><small data-warn={warn || undefined}>{note ?? <Waiting />}</small></span>
        </button>
      ))}
    </section>
  );
}
