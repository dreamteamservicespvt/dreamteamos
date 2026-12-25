import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy, MessageCircle } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { Trouble, Waiting } from "@/components/money/parts";
import { buzz, emsOf, fitVars, shortDay } from "@/components/money/screen";
import { copyText } from "@/money/details/copy";
import { fetchSoldLeads } from "@/services/moneyAuto";
import { COMPANY_DEFAULTS } from "@/utils/company";
import { formatMoney } from "@/utils/formatters";
import { owingClients, reminderText, type Owing } from "@/utils/moneyCollect";
import { getWhatsAppUrl } from "@/utils/phone";

const FIRST = 30;

/** What clients still have to pay, the largest first, each with a friendly message ready. Nothing is sent by the app: the person sends it. */
export default function CollectSheet({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<Owing[] | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const [one, setOne] = useState<Owing | null>(null), [text, setText] = useState(""), [copied, setCopied] = useState<"" | "yes" | "again">("");
  const [all, setAll] = useState(false), stepped = useRef(false);
  useEffect(() => {
    let over = false;
    setFailed(false);
    fetchSoldLeads().then((leads) => { if (!over) setList(owingClients(leads)); }, () => { if (!over) setFailed(true); });
    return () => { over = true; };
  }, [tries]);
  const open = (o: Owing | null) => { stepped.current = true; setOne(o); setCopied(""); if (o) setText(reminderText(o, COMPANY_DEFAULTS.name)); };
  const total = (list ?? []).reduce((n, o) => n + Math.round(o.total * 100), 0) / 100, figure = formatMoney(total);
  const copy = async () => { if (await copyText(text, false)) { buzz(); setCopied("yes"); } else setCopied("again"); };
  const words = (o: Owing) => `${o.sales.map((s) => s.service).filter((s, i, a) => a.indexOf(s) === i).join(", ")}${o.sales[0].soldOn ? ` · since ${shortDay(o.sales[0].soldOn)}` : ""}`;

  return (
    <MoneySheet title={one ? one.name : "Collect"} onClose={onClose} onBack={one ? () => open(null) : undefined}
      footer={one && <div className="mt-two">
        <button type="button" className="mn-btn is-big" onClick={() => void copy()} data-test="collect-copy">{copied === "yes" ? <Check size={18} strokeWidth={2.6} aria-hidden="true" /> : <Copy size={17} strokeWidth={2.2} aria-hidden="true" />}<span>{copied === "yes" ? "Copied" : copied ? "Tap again" : "Copy"}</span></button>
        {one.phone && <a className="mn-btn is-big is-solid" href={getWhatsAppUrl(one.phone, text)} target="_blank" rel="noopener noreferrer" data-test="collect-whatsapp"><MessageCircle size={18} strokeWidth={2.2} aria-hidden="true" /><span>WhatsApp</span></a>}
      </div>}>
      <div className="mn-step" key={one?.id ?? ""} data-from={!stepped.current ? undefined : one ? "right" : "left"}>
        {one ? <>
          <ul className="mt-rows">{one.sales.map((s, i) => <li key={i} className="mt-row"><span className="mt-row-text"><b>{s.service}</b><small className="mn-num">{formatMoney(s.collected)} of {formatMoney(s.price)} received{s.soldOn ? ` · sold ${shortDay(s.soldOn)}` : ""}</small></span><span className="mt-row-sum mn-num">{formatMoney(s.pending)}</span></li>)}</ul>
          <div className="mn-block"><p className="mn-cap">Message to the client</p><textarea className="mt-words-out" value={text} onChange={(e) => { setText(e.target.value); setCopied(""); }} aria-label="Message to the client" data-test="collect-text" /></div>
          <p className="mn-tip">Change it as you like. Nothing goes out until you send it yourself.</p>
        </> : failed && !list ? <Trouble title="The list did not come" text="Check the internet and try again." onRetry={() => setTries((n) => n + 1)} test="collect-trouble" />
          : !list ? <div className="mt-top" aria-busy="true"><small>Clients still have to pay</small><b><Waiting /></b></div>
            : list.length === 0 ? <div className="mt-none"><b>Everybody has paid</b><p>No approved sale has a balance left.</p></div> : <>
              <div className="mt-top" style={fitVars(emsOf(figure))}><small>{list.length === 1 ? "One client still has" : `${list.length} clients still have`} to pay</small><b className="mn-num" data-test="collect-total">{figure}</b></div>
              <ul className="mt-rows mn-block">
                {(all ? list : list.slice(0, FIRST)).map((o) => <li key={o.id}><button type="button" className="mt-row" onClick={() => open(o)} data-test="collect-client"><span className="mt-row-text"><b>{o.name}</b><small>{words(o)}</small></span><span className="mt-row-sum mn-num">{formatMoney(o.total)}</span><ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" /></button></li>)}
              </ul>
              {!all && list.length > FIRST && <div className="mn-block mn-group"><button type="button" className="mn-acct is-add" onClick={() => setAll(true)}>Show all {list.length}</button></div>}
              <p className="mn-tip">Approved sales only. When a client pays, write it on the sale: it leaves this list and comes into the account by itself.</p>
            </>}
      </div>
    </MoneySheet>
  );
}
