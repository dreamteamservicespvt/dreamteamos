import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { formatDistanceToNowStrict } from "date-fns";
import { AlarmClock, ArrowLeftRight, BadgeCheck, Bell as BellIcon, BellRing, ChevronRight, CircleAlert, MoonStar, ReceiptText, Trash2, Wallet } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { CategoryTile, Waiting } from "@/components/money/parts";
import { liftSpeed, type Trail } from "@/components/money/screen";
import { useNews, type News } from "@/money/useNews";
import { pushState, turnOnPush, type PushState } from "@/money/push";

const SIGNS: Record<string, [typeof BellIcon, string]> = {
  money_deleted: [Trash2, "#6b6b73"], money_balance: [Wallet, "#1c763b"], money_check: [BadgeCheck, "#1c763b"], money_check_due: [CircleAlert, "#b4430a"],
  money_evening: [MoonStar, "#3f4bb8"], money_bills: [ReceiptText, "#b4430a"], money_asked: [AlarmClock, "#b4430a"],
};
function Sign({ news }: { news: News }) {
  if (news.category && news.type !== "money_deleted") return <CategoryTile category={news.category} />;
  const [Icon, hue] = SIGNS[news.type] ?? (news.what === "transfer" ? [ArrowLeftRight, "#5a5a63"] as const : [BellIcon, "#5a5a63"] as const);
  return <span className="mn-tile" style={{ "--hue": hue } as React.CSSProperties} aria-hidden="true"><Icon size={20} strokeWidth={2} /></span>;
}

const ago = (at: number): string => (Date.now() - at < 60_000 ? "Just now" : formatDistanceToNowStrict(at, { addSuffix: true }));

/** The bell beside the title, what it holds, and the news that drops in from above while the app is open. */
export default function Bell({ uid, locked }: { uid: string; locked: boolean }) {
  const { rows, unread, banner, closeBanner, readAll } = useNews(uid, locked);
  const [open, setOpen] = useState(0);
  /** Which were new when the list was opened: they keep their dot while it is being read. */
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const go = useNavigate();
  const follow = (n: News) => { setOpen(0); closeBanner(); if (n.open) go(`/money?${n.open}`); };
  const show = () => {
    setFresh(new Set(rows?.filter((n) => !n.read).map((n) => n.id)));
    setOpen((n) => n + 1);
    closeBanner();
    void readAll().catch(() => undefined);
  };

  return (
    <>
      <button type="button" className="mn-round mn-bell" onClick={show} aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} title="Notifications" data-test="bell">
        <BellIcon size={19} strokeWidth={2.1} aria-hidden="true" />{unread > 0 && <b className="mn-num" aria-hidden="true">{unread > 9 ? "9+" : unread}</b>}
      </button>
      <AnimatePresence>
        {open > 0 && (
          <MoneySheet key={`news-${open}`} title="Notifications" onClose={() => setOpen(0)}>
            <TurnOn uid={uid} />
            {!rows ? <p className="mn-tip is-mid"><Waiting /></p> : rows.length === 0 ? (
              <div className="mn-empty"><BellIcon size={32} strokeWidth={1.7} aria-hidden="true" /><b>Nothing yet</b><p>What the others add, change or delete is told here and on the phone.</p></div>
            ) : (
              <ul className="mn-group">
                {rows.map((n) => (
                  <li key={n.id}>
                    <button type="button" className="mn-news" onClick={() => follow(n)} disabled={!n.open} data-new={fresh.has(n.id) || undefined} data-test="news">
                      <Sign news={n} />
                      <span><b>{n.title}</b><span>{n.body}</span><small>{ago(n.at)}{fresh.has(n.id) && <em>New</em>}</small></span>
                      {n.open && <ChevronRight size={17} strokeWidth={2.3} aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </MoneySheet>
        )}
      </AnimatePresence>
      {createPortal(<AnimatePresence>{banner && !locked && <Banner key={banner.id} news={banner} onOpen={() => (banner.open ? follow(banner) : show())} onClose={closeBanner} />}</AnimatePresence>, document.body)}
    </>
  );
}

/** Said here while it is not on, because without it the news only waits in this list. */
function TurnOn({ uid }: { uid: string }) {
  const [state, setState] = useState<PushState>(pushState);
  const [busy, setBusy] = useState(false);
  if (state !== "off") return null;
  return (
    <div className="mn-panel mn-hint is-in-sheet">
      <BellRing size={25} strokeWidth={1.9} aria-hidden="true" />
      <div><b>This phone does not ring yet</b><p>Turn it on, and the news comes to the top of the screen, also when the app is closed.</p></div>
      <button type="button" className="mn-btn is-solid" disabled={busy} onClick={async () => { setBusy(true); setState((await turnOnPush(uid)).state); setBusy(false); }} data-test="bell-turn-on">Turn on</button>
    </div>
  );
}

const STAYS = 6000;

/** As the phone itself shows it: drops in from above, a tap opens it, a push upwards sends it away. */
function Banner({ news, onOpen, onClose }: { news: News; onOpen: () => void; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const trail = useRef<Trail>([]);
  const pulled = useRef(false);
  useEffect(() => {
    if (held) return;
    const t = setTimeout(onClose, STAYS);
    return () => clearTimeout(t);
  }, [held, onClose]);
  const released = (e: Event, info: PanInfo) => {
    setHeld(false);
    if (info.offset.y < -24 || liftSpeed([...trail.current, { at: e.timeStamp, pos: info.point.y }], e.timeStamp) < -0.3) onClose();
  };
  return (
    <motion.div className="mn mn-banner-wrap" initial={{ y: "-120%" }} animate={{ y: 0 }} exit={{ y: "-120%", transition: { type: "spring", bounce: 0, duration: 0.32 } }} transition={{ type: "spring", bounce: 0.12, duration: 0.5 }}
      drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 1, bottom: 0.12 }} onDragStart={() => { setHeld(true); pulled.current = true; }} onDragEnd={released}
      onPointerDown={(e) => { pulled.current = false; trail.current = [{ at: e.timeStamp, pos: e.pageY }]; }} onPointerMove={(e) => { if (e.buttons) trail.current.push({ at: e.timeStamp, pos: e.pageY }); }}>
      <button type="button" className="mn-banner" onClick={() => { if (!pulled.current) onOpen(); }} data-test="banner" role="status">
        <Sign news={news} /><span><b>{news.title}</b><span>{news.body}</span></span>
      </button>
    </motion.div>
  );
}
