import { Check, Layers } from "lucide-react";
import { accountIcon, ALL_SKIN, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { Rupees, Waiting } from "@/components/money/parts";
import { shareText } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { AccountFigures, MoneyAccount } from "@/utils/moneyAccounts";

/**
 * The accounts as cards in a wallet. Tapping one narrows the whole page to it (the balance, the line, the activity, the
 * insights); tapping it again, or "All accounts", brings everything back.
 *
 * Side by side on a phone. Stacked on a desktop, where every name and balance shows and the chosen card opens: an account to
 * its movements in the period, "All accounts" to how the money is spread over them (the money in and out of the company is
 * already in the balance card beside it). One card is always open, so the wallet never changes height under the pointer.
 */

export type AccountFilter = "all" | (string & {});

const STRIP = 56, OPEN = 126, TUCK = 22;

export default function AccountWallet({ accounts, skins, figures, total, selected, onSelect, stacked, loading, onEdit, onCheck }: {
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  figures: Map<string, AccountFigures>;
  total: number;
  selected: AccountFilter;
  onSelect: (id: AccountFilter) => void;
  stacked: boolean;
  loading: boolean;
  /** Opens the accounts sheet, and the check of a balance against the bank; absent for a reader. */
  onEdit?: () => void;
  onCheck?: () => void;
}) {
  const cards = [
    { id: "all", test: "account-all", name: "All accounts", Icon: Layers, skin: ALL_SKIN, balance: total, inflow: 0, outflow: 0, note: "" },
    ...accounts.map((a) => {
      const f = figures.get(a.id);
      return { id: a.id, test: `account-${a.name}`, name: a.name, Icon: accountIcon(a.kind), skin: skins.get(a.id), balance: f?.balance ?? 0, inflow: f?.inflow ?? 0, outflow: f?.outflow ?? 0, note: a.salesLand ? "Sales come here" : "" };
    }),
  ];
  // Where the money is: each account's part of what is held. An overdrawn account holds nothing.
  const held = cards.slice(1).filter((c) => c.balance > 0);
  const heldTotal = held.reduce((sum, c) => sum + c.balance, 0);
  const most = held.reduce<(typeof cards)[number] | null>((top, c) => (!top || c.balance > top.balance ? c : top), null);
  const open = Math.max(0, cards.findIndex((c) => c.id === selected));
  const tops = cards.map((_, i) => i * STRIP + (i > open ? OPEN - STRIP : 0));
  const pick = (id: string) => onSelect(id === selected ? "all" : id);
  const amount = (n: number) => (loading ? <Waiting /> : <Rupees value={n} />);

  return (
    <section aria-label="Accounts">
      <div className="mn-bar-row">
        <h2 className="mn-h2">Accounts</h2>
        <div className="mn-links">
          {onCheck && <button type="button" className="mn-link" onClick={onCheck} data-test="check-balances" aria-label="Check balance: the bank against the app">Check balance</button>}
          {onEdit && <button type="button" className="mn-link" onClick={onEdit} data-test="manage-accounts" aria-label="Edit accounts">Edit</button>}
        </div>
      </div>
      {stacked ? (
        <div className="mn-wallet-stack" role="group" aria-label="Show one account" style={{ height: (cards.length - 1) * STRIP + OPEN }}>
          {cards.map((c, i) => (
            <button type="button" key={c.id} className="mn-acc" data-test={c.test} aria-pressed={i === open} onClick={() => pick(c.id)}
              style={{ ...skinVars(c.skin), transform: `translateY(${tops[i]}px)`, height: (i === open ? OPEN : STRIP) + (i < cards.length - 1 ? TUCK : 0) }}>
              <span className="mn-acc-top">
                <span className="mn-acc-name"><c.Icon size={18} aria-hidden="true" /><span>{c.name}</span></span>
                <span className="mn-acc-bal">{amount(c.balance)}</span>
              </span>
              {c.id === "all" ? (
                <span className="mn-acc-more is-mix" aria-hidden={i !== open}>
                  {!loading && most && (
                    <>
                      <span className="mn-mix">{held.map((h) => <i key={h.id} style={{ flexGrow: h.balance / heldTotal, background: (h.skin ?? ALL_SKIN)[0] }} />)}</span>
                      <em>{held.length === 1 ? "All" : shareText((most.balance / heldTotal) * 100)} of it is in {most.name}</em>
                    </>
                  )}
                </span>
              ) : (
                <span className="mn-acc-more" aria-hidden={i !== open}>
                  <span className="mn-acc-fig"><em>Came in</em><b>{amount(c.inflow)}</b></span>
                  <span className="mn-acc-fig"><em>Went out</em><b>{amount(c.outflow)}</b></span>
                  {c.note && <em className="mn-acc-note">{c.note}</em>}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <div className="mn-wallet-row" role="group" aria-label="Show one account" data-picked={open > 0 || undefined} data-long={cards.some((c) => formatMoney(c.balance).length > 10) || undefined}>
          {cards.map((c, i) => (
            <button type="button" key={c.id} className="mn-acc" data-test={c.test} aria-pressed={i === open} onClick={() => pick(c.id)} style={skinVars(c.skin)}>
              <span className="mn-acc-name"><c.Icon size={18} aria-hidden="true" /><span>{c.name}</span></span>
              <span className="mn-acc-bal">{amount(c.balance)}</span>
              {i === open && open > 0 && <span className="mn-acc-tick" aria-hidden="true"><Check size={13} strokeWidth={3.4} /></span>}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
