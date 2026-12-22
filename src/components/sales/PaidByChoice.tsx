import { Banknote, Smartphone } from "lucide-react";
import { PAID_BY_LABEL, cashNote } from "@/utils/salePayments";
import type { Lead, PaidBy, SaleDetail } from "@/types";

/**
 * "How did the client pay?" (2026-12-22) — asked wherever a sale's money is recorded: the sale form and Collect payment.
 *
 * Two answers only, because one thing hangs on it: the account the money is counted in (`utils/moneyAccounts.saleLines`).
 * Every sale used to land in the bank, so the cash box never agreed with the app. Real radio buttons under the two tiles,
 * so the arrow keys and a screen reader work without anything of our own.
 */
export default function PaidByChoice({ value, onChange, name }: {
  value: PaidBy;
  onChange: (value: PaidBy) => void;
  /** One name per form on the screen, or two open forms would share their answer. */
  name: string;
}) {
  return (
    <fieldset data-test="paid-by">
      <legend className="mb-1 text-[11px] text-muted-foreground">How did the client pay?</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {([["bank", Smartphone], ["cash", Banknote]] as const).map(([key, Icon]) => (
          <label
            key={key}
            className={`flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors focus-within:ring-2 focus-within:ring-primary/50 ${
              value === key ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:bg-accent"
            }`}
          >
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} data-test={`paid-by-${key}`} className="sr-only" />
            <Icon size={14} aria-hidden="true" /> {PAID_BY_LABEL[key]}
          </label>
        ))}
      </div>
      {value === "cash" && (
        <p className="mt-1 text-[11px] text-muted-foreground" data-test="paid-by-cash-note">
          It is counted in the company&apos;s cash, so hand it over at the office.
        </p>
      )}
    </fieldset>
  );
}

/** The small mark on a sale that brought notes; nothing at all on every other sale. */
export function CashChip({ item, lead }: { item: SaleDetail; lead?: Lead | null }) {
  const text = cashNote(item, lead);
  if (!text) return null;
  return (
    <span data-test="paid-in-cash" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-medium text-warning">
      <Banknote size={11} aria-hidden="true" /> {text}
    </span>
  );
}
