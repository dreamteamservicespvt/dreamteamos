/**
 * Daily Operations (2026-12-05) — the pieces the page, the check-in popup and the check-out step share:
 * the plan editor (the list in priority order), the report editor (done / not done + remark) and the
 * message box with Copy and WhatsApp.
 */
import { useState } from "react";
import { ArrowDown, ArrowUp, Check, CheckCircle2, Copy, MessageCircle, Plus, Trash2, XCircle } from "lucide-react";
import { cleanItemText, moveItem, priorityBadge, type DailyOpsItem } from "@/utils/dailyOps";

export const newItemId = () => Math.random().toString(36).slice(2, 10);
export const blankItems = (n = 3): DailyOpsItem[] => Array.from({ length: n }, () => ({ id: newItemId(), text: "" }));

/** The day's works, typed in priority order. #1 is the top row; ↑ ↓ change the order. */
export function PlanEditor({ items, onChange, suggestions = [] }: {
  items: DailyOpsItem[];
  onChange: (items: DailyOpsItem[]) => void;
  /** Today's assigned jobs, one tap to add. */
  suggestions?: string[];
}) {
  const set = (i: number, text: string) => onChange(items.map((it, n) => (n === i ? { ...it, text } : it)));
  const addLines = (lines: string[]) => {
    const fresh = lines.map(cleanItemText).filter(Boolean).map((text) => ({ id: newItemId(), text }));
    const kept = items.filter((i) => i.text.trim());
    onChange([...kept, ...fresh, { id: newItemId(), text: "" }]);
  };
  const unused = suggestions.filter((s) => !items.some((i) => i.text.trim().toLowerCase() === s.toLowerCase()));

  return (
    <div className="space-y-2" data-test="daily-ops-plan-editor">
      {unused.length > 0 && (
        <div className="rounded-lg border border-dashed border-primary/40 bg-primary/5 p-2">
          <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">Your assigned work today — tap to add</p>
          <div className="flex flex-wrap gap-1.5">
            {unused.map((s) => (
              <button key={s} type="button" onClick={() => addLines([s])}
                className="min-h-[28px] max-w-full truncate rounded-full border border-primary/40 bg-card px-2.5 text-xs text-foreground hover:bg-primary/10">
                + {s}
              </button>
            ))}
          </div>
        </div>
      )}
      {items.map((it, i) => (
        <div key={it.id} className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 text-center text-base" aria-label={`Priority ${i + 1}`}>{priorityBadge(i + 1)}</span>
          <input
            value={it.text}
            onChange={(e) => set(i, e.target.value)}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text");
              if (text.includes("\n")) { e.preventDefault(); addLines(text.split(/\r?\n/)); }
            }}
            placeholder={i === 0 ? "Most important work first" : "Next work"}
            className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
          />
          <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => onChange(moveItem(items, i, -1))}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowUp size={15} /></button>
          <button type="button" aria-label="Move down" disabled={i === items.length - 1} onClick={() => onChange(moveItem(items, i, 1))}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowDown size={15} /></button>
          <button type="button" aria-label="Remove" onClick={() => onChange(items.length > 1 ? items.filter((_, n) => n !== i) : [{ id: newItemId(), text: "" }])}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 size={15} /></button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { id: newItemId(), text: "" }])}
        className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10">
        <Plus size={15} /> Add work
      </button>
    </div>
  );
}

/** End of the day: each planned work Completed or Not completed, with a remark (required when not completed). */
export function ReportEditor({ items, onChange }: { items: DailyOpsItem[]; onChange: (items: DailyOpsItem[]) => void }) {
  const patch = (id: string, p: Partial<DailyOpsItem>) => onChange(items.map((it) => (it.id === id ? { ...it, ...p } : it)));
  return (
    <ul className="space-y-2.5" data-test="daily-ops-report-editor">
      {items.map((it, i) => (
        <li key={it.id} className="rounded-lg border border-border bg-background p-2.5">
          <p className="flex gap-2 text-sm font-medium text-foreground"><span>{priorityBadge(i + 1)}</span><span className="min-w-0 break-words">{it.text}</span></p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => patch(it.id, { status: "done" })}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${it.status === "done" ? "border-success bg-success text-success-foreground" : "border-border text-muted-foreground hover:border-success/60"}`}>
              <CheckCircle2 size={14} /> Completed
            </button>
            <button type="button" onClick={() => patch(it.id, { status: "not_done" })}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${it.status === "not_done" ? "border-destructive bg-destructive text-destructive-foreground" : "border-border text-muted-foreground hover:border-destructive/60"}`}>
              <XCircle size={14} /> Not completed
            </button>
          </div>
          <input
            value={it.remark || ""}
            onChange={(e) => patch(it.id, { remark: e.target.value })}
            placeholder={it.status === "not_done" ? "Reason: why is it not completed? (required)" : "Remarks (optional)"}
            maxLength={600}
            className={`mt-2 h-9 w-full rounded-lg border bg-card px-3 text-xs text-foreground outline-none focus:border-primary ${it.status === "not_done" && !it.remark?.trim() ? "border-destructive/60" : "border-border"}`}
          />
        </li>
      ))}
    </ul>
  );
}

/** The finished message, with Copy (and WhatsApp, which opens with the text filled in). */
export function MessageCopy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } finally { ta.remove(); }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="space-y-2" data-test="daily-ops-message">
      <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background p-3 font-sans text-[13px] leading-relaxed text-foreground">{text}</pre>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={copy}
          className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy message"}
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"
          className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-success/50 text-sm font-semibold text-success hover:bg-success/10">
          <MessageCircle size={15} /> WhatsApp
        </a>
      </div>
    </div>
  );
}
