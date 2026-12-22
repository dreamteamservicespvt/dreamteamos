import { format } from "date-fns";
import { Pencil, Trash2 } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { lineTitle, lineWhat } from "@/components/money/lineWords";
import { CategoryTile, Rupees, Swatch } from "@/components/money/parts";
import type { AccountSkin } from "@/components/money/accountStyle";
import { paymentModeLabel } from "@/utils/moneyBook";
import { signOf, type LedgerLine } from "@/utils/moneyAccounts";

/** One movement in full: everything the row had to shorten, the screenshot, and where an automatic line comes from. */
export default function EntrySheet({ line: l, accountId, skins, nameOfAccount, nameOfUser, canEdit, onEdit, onDelete, onClose }: {
  line: LedgerLine;
  accountId?: string;
  skins: Map<string, AccountSkin>;
  nameOfAccount: (id: string | null | undefined) => string;
  nameOfUser: (uid: string | undefined) => string;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const transfer = l.kind === "transfer", income = l.kind === "income";
  const sign = signOf(l, accountId);
  const day = new Date(`${l.date}T00:00:00`);
  const account = (id: string | null | undefined) => <>{id && <Swatch skin={skins.get(id)} />}{nameOfAccount(id)}</>;
  const receipt = l.entry?.receiptUrl;
  const facts: [string, React.ReactNode][] = transfer
    ? [["From", account(l.accountId)], ["To", account(l.toAccountId)]]
    : [[income ? "Went into" : "Paid from", account(l.accountId)], ["Category", l.category]];
  facts.push(["Date", Number.isNaN(day.getTime()) ? l.date || "No date" : format(day, "EEE, d MMM yyyy")]);
  if (l.party) facts.push([income ? "Received from" : "Paid to", l.party]);
  if (l.entry?.paymentMode) facts.push(["Paid by", paymentModeLabel(l.entry.paymentMode)]);
  if (l.addedBy) facts.push(["Added by", nameOfUser(l.addedBy)]);

  return (
    <MoneySheet title={transfer ? "Transfer" : income ? "Income" : "Expense"} onClose={onClose}
      footer={canEdit && !l.auto && (
        <div className="mn-two">
          <button type="button" className="mn-btn is-big is-danger" onClick={onDelete} data-test="detail-delete"><Trash2 size={18} aria-hidden="true" /> Delete</button>
          <button type="button" className="mn-btn is-big is-solid" onClick={onEdit} data-test="detail-edit"><Pencil size={17} aria-hidden="true" /> Edit</button>
        </div>
      )}>
      <div className="mn-detail">
        <CategoryTile category={transfer ? "Transfer" : l.category} size="hero" />
        <p className="mn-detail-amt" data-sign={sign}>{sign < 0 ? "\u2212" : sign > 0 ? "+" : ""}<Rupees value={l.amount} /></p>
        <p>{lineTitle(l, nameOfAccount)}{l.auto && ` · ${lineWhat(l, nameOfAccount)}`}</p>
      </div>
      <dl className="mn-group">
        {facts.map(([name, value]) => <div className="mn-fact" key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      {l.auto && <p className="mn-tip">{l.source === "salary" ? "Payroll paid this salary, so it was added by itself. It changes only in Payroll." : "This came in by itself from an approved sale. It changes when the sale changes."}</p>}
      {receipt && (
        <div className="mn-block">
          <p className="mn-cap">Payment screenshot</p>
          <a className="mn-proof" href={receipt} target="_blank" rel="noreferrer" aria-label="Open the payment screenshot"><img src={receipt} alt="Payment screenshot" loading="lazy" /></a>
        </div>
      )}
    </MoneySheet>
  );
}
