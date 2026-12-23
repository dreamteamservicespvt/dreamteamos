import { Check, Layers } from "lucide-react";
import { accountIcon, ALL_SKIN, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { Rupees, Waiting } from "@/components/money/parts";
import { emsOf, fitVars, shareText } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { AccountFigures, MoneyAccount } from "@/utils/moneyAccounts";

/**
 * Where the money is. Tapping an account narrows the whole page to it (the balance, the line, the activity, the
 * insights); tapping it again, or "All accounts", brings everything back.
 *
 * On a phone one quiet panel: how the money is spread as one bar, as in "iPhone Storage", and a row for each account, which is
 * the bar's legend. Nothing to push sideways: the owner did not like the cards that were (2026-12-23), and half of them were
 * never on the screen. The chosen account's row opens to its movements in the period.
 *
 * Cards stacked as in a wallet on a desktop, where every name and balance shows and the chosen card opens: an account to its
 * movements, "All accounts" to how the money is spread over them (the money in and out of the company is already in the balance
 * card beside it). One card is always open, so the wallet never changes height under the pointer.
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
  /** The small words under a name in the panel. An account that holds nothing has no share to tell. */
  const under = (c: (typeof cards)[number]) => (c.id === "all" ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}`
    : [c.balance > 0 && `${held.length === 1 ? "All" : shareText((c.balance / heldTotal) * 100)} of it`, c.note].filter(Boolean).join(" · "));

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
        // One size for all the balances, the longest one's: digits under digits.
        <div className="mn-panel mn-held" role="group" aria-label="Show one account" data-picked={open > 0 || undefined} style={fitVars(Math.max(...cards.map((c) => emsOf(formatMoney(c.balance), 0.6))))}>
          <div className="mn-held-bar" aria-hidden="true" data-wait={loading || undefined}>
            {!loading && held.map((h) => <i key={h.id} data-on={h.id === selected || undefined} style={{ flexGrow: h.balance / heldTotal, background: (h.skin ?? ALL_SKIN)[0] }} />)}
          </div>
          {cards.map((c, i) => (
            <button type="button" key={c.id} className="mn-held-row" data-test={c.test} aria-pressed={i === open} onClick={() => pick(c.id)} style={skinVars(c.skin)}>
              <span className="mn-held-tile" aria-hidden="true"><c.Icon size={18} /></span>
              <span className="mn-held-text">
                <span className="mn-held-top"><b>{c.name}</b><span className={`mn-held-bal mn-num${!loading && c.balance < 0 ? " mn-minus" : ""}`}>{amount(c.balance)}</span></span>
                {(loading || under(c)) && <small>{loading ? <Waiting /> : under(c)}</small>}
              </span>
              <span className="mn-held-tick" aria-hidden="true"><Check size={12} strokeWidth={3.4} /></span>
              {/* The company's own in and out is in the balance card right above. */}
              {c.id !== "all" && (
                <span className="mn-held-more" aria-hidden={i !== open}>
                  <span>
                    <span className="mn-held-flows">
                      <span>Came in <b className="mn-num">{amount(c.inflow)}</b></span>
                      <span>Went out <b className="mn-num">{amount(c.outflow)}</b></span>
                    </span>
                  </span>
                </span>
              )}
            </button>
          ))}
          {/* The accounts themselves are on their way: these hold their place, so the page under the panel does not jump. */}
          {loading && accounts.length === 0 && [1, 2, 3].map((n) => (
            <div key={n} className="mn-held-row" aria-hidden="true">
              <span className="mn-held-tile mn-skel" />
              <span className="mn-held-text"><span className="mn-held-top"><b><Waiting /></b><span className="mn-held-bal"><Waiting /></span></span><small><Waiting /></small></span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
