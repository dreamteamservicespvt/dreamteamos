import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { Layers } from "lucide-react";
import "@/components/money/wallet.css";
import { accountIcon, ALL_SKIN, skinVars, type AccountSkin } from "@/components/money/accountStyle";
import { Rupees, Waiting } from "@/components/money/parts";
import { emsOf, fitVars, shareText } from "@/components/money/screen";
import { formatMoney } from "@/utils/formatters";
import type { AccountFigures, MoneyAccount } from "@/utils/moneyAccounts";

/**
 * Where the money is: a wallet (2026-12-24, owner: "not a list one by one; 3D cards, like Apple"; the day before: no cards pushed sideways). One card
 * lies in front, open; the others stand in the pocket under it, leaning back, each with its name and its balance showing. A tap takes a card out and
 * the one that lay in front goes back to its place. The page (balance, line, activity, insights) then shows that account alone; tapped again, or
 * "All accounts", brings everything back. The wallet never changes its height, so nothing under it jumps.
 *
 * Smooth on a phone (2026-12-24, owner: "smooth ga ledhy"). Until then the front card leaned with the phone's own movement, so in a hand it was
 * drawn anew without end: 8 frames a second where 60 are possible. Keep: nothing here follows a sensor of the phone or the scroll; what moves are
 * `transform` and `opacity` alone; a tap moves the cards at once and the rest of the page (figures, line, list) follows as a transition.
 *
 * Like real cards (the same day, owner: "glitches"). A card used to jump over the others in the first frame, was empty while it moved and swung over
 * the heading. Keep: a card's layer is its place in the row and never changes (in front it touches nobody), so it slides out from behind the later
 * ones and over the earlier; everything of it moves on one curve that does not swing; what is written on it is always there.
 */

export type AccountFilter = "all" | (string & {});

/** The card in front; the head of one in the pocket; the air between; how far the pocket reaches up over the last card. */
const FRONT = 186, HEAD = 56, HEAD_MANY = 48, GAP = 12, POCKET = 52;

/** The front card leans to the mouse; a finger only scrolls and taps. Written on that one card, at most once a frame, and never drawn by React. */
function useLean(ref: React.RefObject<HTMLDivElement>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof matchMedia !== "function" || !matchMedia("(hover: hover) and (pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0, face: HTMLElement | null = null;
    const flat = () => { cancelAnimationFrame(frame); frame = 0; if (face) face.style.transform = ""; face = null; };
    const over = (e: PointerEvent) => {
      const card = (e.target as Element).closest?.("[data-front]"), next = card?.querySelector<HTMLElement>(".mw-face") ?? null;
      if (next !== face) flat();
      if (!card || !next || e.pointerType === "touch") return;
      face = next;
      const { clientX, clientY } = e;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const r = card.getBoundingClientRect(), x = ((clientX - r.left) / r.width) * 2 - 1, y = ((clientY - r.top) / r.height) * 2 - 1;
        next.style.transform = `rotateX(${(y * -6).toFixed(2)}deg) rotateY(${(x * 7).toFixed(2)}deg)`;
      });
    };
    el.addEventListener("pointermove", over);
    // In the capture: a card that is tapped away goes to its place flat.
    el.addEventListener("click", flat, true);
    el.addEventListener("pointerleave", flat);
    return () => {
      flat();
      el.removeEventListener("pointermove", over);
      el.removeEventListener("click", flat, true);
      el.removeEventListener("pointerleave", flat);
    };
  }, [ref]);
}

/** What scrolls the page the wallet lies on. */
function paneOf(el: HTMLElement): Element | null {
  let pane = el.parentElement;
  while (pane && !(/auto|scroll/.test(getComputedStyle(pane).overflowY) && pane.scrollHeight > pane.clientHeight)) pane = pane.parentElement;
  return pane ?? document.scrollingElement;
}

export default function AccountWallet({ accounts, skins, figures, total, selected, onSelect, loading, onEdit, onCheck }: {
  accounts: MoneyAccount[];
  skins: Map<string, AccountSkin>;
  figures: Map<string, AccountFigures>;
  total: number;
  selected: AccountFilter;
  onSelect: (id: AccountFilter) => void;
  loading: boolean;
  /** Opens the accounts sheet, and the check of a balance against the bank; absent for a reader. */
  onEdit?: () => void;
  onCheck?: () => void;
}) {
  const wallet = useRef<HTMLDivElement>(null);
  useLean(wallet);
  // The cards answer the tap at once; the page, which has a year of lines to go through, follows when it is ready.
  const [chosen, setChosen] = useState(selected);
  const [told, setTold] = useState(selected);
  const [following, follow] = useTransition();
  if (!following && told !== selected) { setTold(selected); setChosen(selected); }
  // The balance above grows or shrinks with the choice; the card stays where it is, also when the page was scrolled while it followed.
  const stood = useRef<{ top: number; stop: () => void } | null>(null);
  const pick = (id: AccountFilter) => {
    const el = wallet.current;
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
    const el = wallet.current, was = stood.current;
    stood.current = null;
    was?.stop();
    if (!el || !was) return;
    const by = el.getBoundingClientRect().top - was.top;
    if (Math.abs(by) > 1) paneOf(el)?.scrollBy?.({ top: by, behavior: "instant" });
  }, [selected]);
  useEffect(() => () => stood.current?.stop(), []);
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
  const share = (c: (typeof cards)[number]) => (held.length === 1 ? "All" : shareText((c.balance / heldTotal) * 100));
  const most = held.reduce<(typeof cards)[number] | null>((top, c) => (!top || c.balance > top.balance ? c : top), null);
  const front = Math.max(0, cards.findIndex((c) => c.id === chosen));
  // The accounts themselves are on their way: these hold their place, so the page under the wallet does not jump.
  const ghosts = loading && accounts.length === 0 ? 3 : 0;
  const behind = cards.length - 1 + ghosts, head = behind > 5 ? HEAD_MANY : HEAD;
  const topOf = (place: number) => FRONT + GAP + place * head;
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
      <div ref={wallet} className="mw" role="group" aria-label="Show one account"
        style={{ height: behind ? topOf(behind) + POCKET : FRONT, "--front": `${FRONT}px`, "--head": `${head}px`, "--pocket": `${POCKET}px`, ...fitVars(Math.max(...cards.map((c) => emsOf(formatMoney(c.balance), 0.6)))) } as React.CSSProperties}>
        <div className="mw-cards">
          {cards.map((c, i) => {
            const isFront = i === front, place = i > front ? i - 1 : i;
            return (
              <button type="button" key={c.id} className="mw-card" data-test={c.test} data-front={isFront || undefined} aria-pressed={isFront} onClick={() => pick(isFront ? "all" : c.id)}
                style={{ ...skinVars(c.skin), "--y": `${isFront ? 0 : topOf(place)}px`, zIndex: i + 1 } as React.CSSProperties}>
                <span className="mw-face">
                  <span className="mw-head">
                    <span className="mw-name"><c.Icon size={18} aria-hidden="true" /><span>{c.name}</span></span>
                    <span className="mw-small mn-num" aria-hidden={isFront}>{amount(c.balance)}</span>
                    <span className="mw-note" aria-hidden={!isFront}>{c.id === "all" ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}` : c.note}</span>
                  </span>
                  <span className="mw-body" aria-hidden={!isFront}>
                    <span className="mw-big mn-num">{amount(c.balance)}</span>
                    {c.id === "all" ? (
                      <span className="mw-mix">
                        <span className="mw-bar">{!loading && held.map((h) => <i key={h.id} style={{ flexGrow: h.balance / heldTotal, background: (h.skin ?? ALL_SKIN)[0] }} />)}</span>
                        <em>{loading ? <Waiting /> : most ? `${share(most)} of it is in ${most.name}` : "Nothing is held yet"}</em>
                      </span>
                    ) : (
                      <span className="mw-flows">
                        <span><em>Came in</em><b className="mn-num">{amount(c.inflow)}</b></span>
                        <span><em>Went out</em><b className="mn-num">{amount(c.outflow)}</b></span>
                        {!loading && c.balance > 0 && <span className="mw-share"><em>Of all</em><b className="mn-num">{share(c)}</b></span>}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
          {Array.from({ length: ghosts }, (_, n) => (
            <div key={`ghost-${n}`} className="mw-card is-ghost" aria-hidden="true" style={{ "--y": `${topOf(n)}px`, zIndex: n + 1 } as React.CSSProperties}>
              <span className="mw-face"><span className="mw-head"><span className="mw-name"><Waiting /></span><span className="mw-small"><Waiting /></span></span></span>
            </div>
          ))}
        </div>
        {behind > 0 && (
          <div className="mw-pocket">
            {front > 0 ? <button type="button" onClick={() => pick("all")} data-test="wallet-all">Show all accounts</button> : <span>Tap a card to see only its money</span>}
          </div>
        )}
      </div>
    </section>
  );
}
