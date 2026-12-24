import { useEffect, useLayoutEffect, useRef } from "react";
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
 * The card in front has weight: it leans to the finger or the mouse, and a little with the phone in the hand where the phone says how it is held.
 */

export type AccountFilter = "all" | (string & {});

/** The card in front; the head of one in the pocket; the air between; how far the pocket reaches up over the last card. */
const FRONT = 186, HEAD = 56, HEAD_MANY = 48, GAP = 12, POCKET = 52;

/** Leans the front card. Nothing is drawn again by React: two numbers on the element, at most once a frame. */
function useLean(ref: React.RefObject<HTMLDivElement>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0, x = 0, y = 0, held: { x: number; y: number } | null = null;
    const lean = (nx: number, ny: number) => {
      [x, y] = [Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, ny))];
      frame ||= requestAnimationFrame(() => { frame = 0; el.style.setProperty("--lx", x.toFixed(3)); el.style.setProperty("--ly", y.toFixed(3)); });
    };
    const over = (e: PointerEvent) => {
      const card = (e.target as Element).closest?.("[data-front]");
      if (!card) return lean(0, 0);
      const r = card.getBoundingClientRect();
      lean(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    };
    const flat = () => lean(0, 0);
    // How the phone is held becomes "straight" by and by, so it leans only while the hand moves.
    const tilt = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      held = held ? { x: held.x + (e.gamma - held.x) * 0.04, y: held.y + (e.beta - held.y) * 0.04 } : { x: e.gamma, y: e.beta };
      const nx = (e.gamma - held.x) / 22, ny = (e.beta - held.y) / 22;
      if (Math.abs(nx - x) + Math.abs(ny - y) > 0.02) lean(nx, ny);
    };
    el.addEventListener("pointermove", over);
    el.addEventListener("pointerdown", over);
    for (const end of ["pointerleave", "pointerup", "pointercancel"] as const) el.addEventListener(end, flat);
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch) window.addEventListener("deviceorientation", tilt);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", over);
      el.removeEventListener("pointerdown", over);
      for (const end of ["pointerleave", "pointerup", "pointercancel"] as const) el.removeEventListener(end, flat);
      window.removeEventListener("deviceorientation", tilt);
    };
  }, [ref]);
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
  // The balance above grows or shrinks with the choice; the card stays under the finger that chose it.
  const stood = useRef<number | null>(null);
  const pick = (id: AccountFilter) => { stood.current = wallet.current?.getBoundingClientRect().top ?? null; onSelect(id); };
  useLayoutEffect(() => {
    const el = wallet.current, was = stood.current;
    stood.current = null;
    if (!el || was === null) return;
    let pane: HTMLElement | null = el.parentElement;
    while (pane && !(/auto|scroll/.test(getComputedStyle(pane).overflowY) && pane.scrollHeight > pane.clientHeight)) pane = pane.parentElement;
    const by = el.getBoundingClientRect().top - was;
    if (Math.abs(by) > 1) (pane ?? document.scrollingElement)?.scrollBy?.({ top: by, behavior: "instant" });
  }, [selected]);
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
  const front = Math.max(0, cards.findIndex((c) => c.id === selected));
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
                style={{ ...skinVars(c.skin), "--y": `${isFront ? 0 : topOf(place)}px`, zIndex: isFront ? 40 : place + 1 } as React.CSSProperties}>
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
