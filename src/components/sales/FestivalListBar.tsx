/** The festival filter of My Leads > Sales and its "Copy list" (owner, 2027-01-02). The rules are in utils/saleFestivals. */
import { useMemo } from "react";
import { Copy } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { copyText } from "@/lib/clipboard";
import { saleListText, type FestivalGroup, type SaleListRow } from "@/utils/saleFestivals";

export interface FestivalFilter { festival: string; leaveOut: boolean; bought: string }

const SELECT = "h-10 min-w-0 px-3 rounded-lg bg-card border border-border text-foreground text-sm outline-none focus:border-primary";

interface Props {
  value: FestivalFilter; onChange: (v: FestivalFilter) => void;
  options: (FestivalGroup & { count: number })[];
  /** The festivals "already bought" can name: hers, and the next one on the calendar. */
  boughtOptions: FestivalGroup[];
  rows: readonly SaleListRow[];
}

export default function FestivalListBar({ value, onChange, options, boughtOptions, rows }: Props) {
  const { toast } = useToast();
  const list = useMemo(() => saleListText(rows), [rows]);
  const copy = async () => {
    const ok = await copyText(list.text);
    toast(ok
      ? { title: `${list.clients} ${list.clients === 1 ? "client" : "clients"} copied`, description: list.leftOut ? `${list.leftOut} left out: rejected sales, or numbers another member has now.` : undefined }
      : { title: "Not copied", description: "Your phone did not allow it. Try again.", variant: "destructive" });
  };
  return (
    <div className="space-y-2" data-test="festival-bar">
      <div className="flex gap-2">
        <select value={value.festival} onChange={(e) => onChange({ ...value, festival: e.target.value })} aria-label="Festival" data-test="sales-festival" className={`${SELECT} flex-1 sm:max-w-xs`}>
          <option value="all">All festivals</option>
          {options.map((f) => <option key={f.key} value={f.key}>{f.label} ({f.count})</option>)}
        </select>
        <button type="button" data-test="sales-copy-list" disabled={!list.clients} onClick={() => void copy()} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
          <Copy size={15} /> Copy list
        </button>
      </div>
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={value.leaveOut} onChange={(e) => onChange({ ...value, leaveOut: e.target.checked })} data-test="sales-leave-out" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
          Leave out clients who already bought
        </label>
        {value.leaveOut && (
          <select value={value.bought} onChange={(e) => onChange({ ...value, bought: e.target.value })} aria-label="Already bought festival" data-test="sales-bought" className={`${SELECT} w-full sm:w-auto`}>
            {boughtOptions.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}
