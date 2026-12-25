import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Check } from "lucide-react";
import "@/components/money/accounts.css";
import { accountObject } from "@/components/money/accountObject";
import { accountIcon, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { Rupees, Waiting } from "@/components/money/parts";
import { emsOf, fitVars, shareText } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { AccountFigures, AccountKind, MoneyAccount } from "@/utils/moneyAccounts";

/**
 * Where the money is: one tile for each account, all of them seen at once, each with a small 3D object of its own (a bank, cash, a wallet). A tap marks
 * the tile, and the page (balance, line, activity, insights) shows that account alone; tapped again, or "Show all accounts", brings everything back.
 *
 * What was here before and is not to come back (owner, 2026-12-23 and 24): cards pushed sideways, a list one below the other, and a wallet of cards lying
 * behind one another ("glitches", then "I don't like it"). So no tile ever lies over another or changes its place: there is nothing to slide, and a tap
 * cannot stutter. Only `transform` and `opacity` move, inside the tile that was tapped. Nothing follows a sensor of the phone or the scroll.
 */

export type AccountFilter = "all" | (string & {});

/** What scrolls the page the tiles lie on. */
function paneOf(el: HTMLElement): Element | null {
  let pane = el.parentElement;
  while (pane && !(/auto|scroll/.test(getComputedStyle(pane).overflowY) && pane.scrollHeight > pane.clientHeight)) pane = pane.parentElement;
  return pane ?? document.scrollingElement;
}

/** The object, and the account's plain sign when the picture could not be fetched (no internet on the first day). */
function Thing({ kind, skin }: { kind: AccountKind; skin: AccountSkin | undefined }) {
  const [gone, setGone] = useState(false), Icon = accountIcon(kind);
  return <span className="ma-thing" aria-hidden="true">{gone ? <Icon size={34} strokeWidth={1.7} /> : <img src={accountObject(kind, skin)} alt="" width={168} height={168} decoding="async" draggable={false} onError={() => setGone(true)} />}</span>;
}

/** What stands on a tile; the account form shows the same one while the account is typed. */
function Words({ name, balance, note, loading = false }: { name: string; balance: number; note: string; loading?: boolean }) {
  // The figure rolls to what an entry made of it, never when the page only opens.
  const [seen, setSeen] = useState({ balance, loading, moved: 0 });
  if (seen.balance !== balance || seen.loading !== loading) setSeen({ balance, loading, moved: seen.loading || loading || seen.balance === balance ? 0 : seen.moved + 1 });
  return (
    <span className="ma-words">
      <span className="ma-name">{name}</span>
      <span key={seen.moved} className={`ma-sum mn-num${!loading && balance < 0 ? " is-minus" : ""}`} data-moved={seen.moved || undefined}>{loading ? <Waiting /> : <Rupees value={balance} />}</span>
      <span className="ma-note">{loading ? <Waiting /> : note}</span>
    </span>
  );
}

const roomFor = (balances: number[]) => fitVars(Math.max(1, ...balances.map((b) => emsOf(formatMoney(b), 0.6))));

/** The tile an account has, or will have once it is saved. */
export const AccountPreview = ({ name, kind, skin, balance, note }: { name: string; kind: AccountKind; skin: AccountSkin | undefined; balance: number; note: string }) => (
  <div className="ma is-preview" style={roomFor([balance])} aria-hidden="true">
    <div className="ma-tile is-wide" style={skinVars(skin)}><Thing key={kind} kind={kind} skin={skin} /><Words name={name} balance={balance} note={note} /></div>
  </div>
);

export default function AccountTiles({ accounts, skins, figures, selected, onSelect, loading, onEdit, onCheck }: {
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  figures: Map<string, AccountFigures>;
  selected: AccountFilter;
  onSelect: (id: AccountFilter) => void;
  loading: boolean;
  /** Opens the accounts sheet, and the check of a balance against the bank; absent for a reader. */
  onEdit?: () => void;
  onCheck?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The tile answers the tap at once; the page, which has a year of lines to go through, follows when it is ready.
  const [chosen, setChosen] = useState(selected);
  const [told, setTold] = useState(selected);
  const [following, follow] = useTransition();
  if (!following && told !== selected) { setTold(selected); setChosen(selected); }
  // The balance above grows or shrinks with the choice; the tiles stay where they are, also when the page was scrolled while it followed.
  const stood = useRef<{ top: number; stop: () => void } | null>(null);
  const pick = (id: AccountFilter) => {
    const el = box.current;
    stood.current?.stop();
    if (el) {
      const pane = paneOf(el), at = { top: el.getBoundingClientRect().top, stop: () => pane?.removeEventListener("scroll", moved) };
      const moved = () => { at.top = el.getBoundingClientRect().top; };
      pane?.addEventListener("scroll", moved, { passive: true });
      stood.current = at;
    }
    setChosen(id);
    follow(() => onSelect(id));
  };
  useLayoutEffect(() => {
    const el = box.current, was = stood.current;
    stood.current = null;
    was?.stop();
    if (!el || !was) return;
    const by = el.getBoundingClientRect().top - was.top;
    if (Math.abs(by) > 1) paneOf(el)?.scrollBy?.({ top: by, behavior: "instant" });
  }, [selected]);
  useEffect(() => () => stood.current?.stop(), []);

  const balanceOf = (a: MoneyAccount) => figures.get(a.id)?.balance ?? 0;
  // Each account's part of what is held. An overdrawn account holds nothing.
  const held = accounts.map(balanceOf).filter((b) => b > 0), heldTotal = held.reduce((sum, b) => sum + b, 0);
  const partOf = (b: number) => (b < 0 ? "Below zero" : b === 0 ? "Nothing in it" : held.length === 1 ? "All the money" : `${shareText((b / heldTotal) * 100)} of total`);
  // The accounts themselves are on their way: these hold their place, so the page under them does not jump.
  const ghosts = loading && accounts.length === 0 ? 3 : 0, count = accounts.length + ghosts;
  // An odd one is not left alone beside a hole: the first account, the company's own, takes the whole width.
  const isWide = (i: number) => count % 2 === 1 && i === 0;
  const isOne = accounts.some((a) => a.id === chosen);

  return (
    <section aria-label="Accounts">
      <div className="mn-bar-row">
        <h2 className="mn-h2">Accounts</h2>
        <div className="mn-links">
          {onCheck && <button type="button" className="mn-link" onClick={onCheck} data-test="check-balances" aria-label="Check balance: the bank against the app">Check balance</button>}
          {onEdit && <button type="button" className="mn-link" onClick={onEdit} data-test="manage-accounts" aria-label="Edit accounts">Edit</button>}
        </div>
      </div>
      <div ref={box} className="ma" role="group" aria-label="Show one account" style={roomFor(accounts.map(balanceOf))}>
        {accounts.map((a, i) => {
          const on = a.id === chosen, skin = skins.get(a.id), balance = balanceOf(a);
          return (
            <button type="button" key={a.id} className={`ma-tile${isWide(i) ? " is-wide" : ""}`} style={skinVars(skin)} aria-pressed={on} onClick={() => pick(on ? "all" : a.id)} data-test={`account-${a.name}`}>
              <Thing kind={a.kind} skin={skin} />
              <span className="ma-on" aria-hidden="true"><Check size={15} strokeWidth={3.2} /></span>
              <Words name={a.name} balance={balance} note={`${partOf(balance)}${a.salesLand && isWide(i) ? " · Sales come here" : ""}`} loading={loading} />
            </button>
          );
        })}
        {Array.from({ length: ghosts }, (_, n) => (
          <div key={`ghost-${n}`} className={`ma-tile is-ghost${isWide(n) ? " is-wide" : ""}`} aria-hidden="true">
            <span className="ma-words"><span className="ma-name"><Waiting /></span><span className="ma-sum"><Waiting /></span><span className="ma-note"><Waiting /></span></span>
          </div>
        ))}
      </div>
      {/* Always there, so nothing under it jumps. */}
      {count > 0 && <div className="ma-foot">{isOne ? <button type="button" onClick={() => pick("all")} data-test="account-all">Show all accounts</button> : <span>Tap one to see only its money</span>}</div>}
    </section>
  );
}
