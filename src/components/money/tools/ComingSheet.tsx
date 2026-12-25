import { Bell, Plus } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { CategoryTile } from "@/components/money/parts";
import { emsOf, fitVars, shortDay } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import { billsSum, type ComingBill } from "@/utils/moneyRepeat";
import type { KeptReminder } from "@/utils/moneyReminders";

/** The next 30 days: the usual bills, what somebody asked to be reminded of, and what is left once the bills are paid. */
export default function ComingSheet({ bills, reminders, total, today, canEdit, onAdd, onClose }: {
  bills: ComingBill[]; reminders: KeptReminder[]; total: number; today: string; canEdit: boolean; onAdd: (b: ComingBill) => void; onClose: () => void;
}) {
  const sum = billsSum(bills), after = Math.round((total - sum) * 100) / 100, figure = formatMoney(after);
  const rows = [...bills.map((b) => ({ day: b.day, bill: b, reminder: undefined })), ...reminders.map((r) => ({ day: r.date, bill: undefined, reminder: r }))].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const when = (day: string) => (day === today ? "Today" : shortDay(day));
  return (
    <MoneySheet title="Coming up" onClose={onClose}>
      <div className="mt-top" style={fitVars(emsOf(figure))}>
        <small>Left after the bills of the next 30 days</small>
        <b className="mn-num" data-warn={after < 0 || undefined} data-test="coming-after">{figure}</b>
        <dl><div><dt>Now, in all accounts</dt><dd className="mn-num">{formatMoney(total)}</dd></div><div><dt>Usual bills</dt><dd className="mn-num" data-test="coming-sum">{formatMoney(sum)}</dd></div></dl>
      </div>
      {rows.length === 0 ? <div className="mt-none mn-block"><b>Nothing is coming</b><p>A bill added two months in a row shows here by itself. Reminders you give Nidhi show here too.</p></div> : (
        <ul className="mt-rows mn-block">
          {rows.map(({ day, bill, reminder }) => (bill ? (
            <li key={`${bill.key}${bill.next ? "+" : ""}`} className="mt-row" data-test="coming-bill">
              <CategoryTile category={bill.last.category} size="small" />
              <span className="mt-row-text"><b>{bill.title}</b><small className="mn-num"><span data-warn={bill.late || undefined}>{bill.late ? `Not added yet · ${shortDay(day)}` : when(day)}</span> · about&nbsp;{formatMoney(bill.last.amount)}</small></span>
              {canEdit && !bill.next && <button type="button" className="mn-btn is-short" onClick={() => onAdd(bill)} aria-label={`Add ${bill.title}`} data-test="coming-add"><Plus size={16} strokeWidth={2.6} aria-hidden="true" />Add</button>}
            </li>
          ) : reminder && (
            <li key={reminder.id} className="mt-row" data-test="coming-reminder"><span className="mn-tile is-bell is-small" aria-hidden="true"><Bell size={16} strokeWidth={2.2} /></span><span className="mt-row-text"><b>{reminder.what}</b><small>Reminder · {when(day)}</small></span></li>
          )))}
        </ul>
      )}
      <p className="mn-tip">Worked out from the last months. Salaries, and money still to come in, are not counted here.</p>
    </MoneySheet>
  );
}
