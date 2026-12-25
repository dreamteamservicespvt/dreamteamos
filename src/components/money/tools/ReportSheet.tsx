import { useEffect, useRef, useState } from "react";
import { Download, Share } from "lucide-react";
import MoneySheet from "@/components/money/MoneySheet";
import { Trouble } from "@/components/money/parts";
import { drawReport, reportFile } from "@/components/money/tools/reportPaper";
import { canShare, share } from "@/money/details/copy";
import { COMPANY_DEFAULTS } from "@/utils/company";
import { formatMoney } from "@/utils/formatters";
import type { MoneyReport } from "@/utils/moneyReport";

const sharesFiles = (file: File): boolean => canShare() && !!navigator.canShare?.({ files: [file] });
function keep(file: File) {
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** What the screen shows, on one page to send. The PDF is made at once, not at the tap: a phone lets a page share only straight out of a tap. */
export default function ReportSheet({ report, onClose }: { report: MoneyReport; onClose: () => void }) {
  const paper = useRef<HTMLCanvasElement>(null);
  /** As it was when the sheet was opened: an entry that comes in meanwhile does not redraw a page somebody is reading. */
  const [shown] = useState(report);
  const [file, setFile] = useState<File | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    let over = false;
    setFailed(false);
    const make = async () => {
      await document.fonts?.ready;
      const canvas = paper.current;
      if (over || !canvas) return;
      drawReport(canvas, shown, COMPANY_DEFAULTS.name);
      const made = await reportFile(canvas, `DTS-Money-${`${shown.of} ${shown.period}`.replace(/[^\p{L}\p{N}]+/gu, "-")}.pdf`);
      if (!over) setFile(made);
    };
    make().catch(() => { if (!over) setFailed(true); });
    return () => { over = true; };
  }, [shown, tries]);
  const can = !!file && sharesFiles(file);
  return (
    <MoneySheet title="Report" onClose={onClose} footer={
      <div className="mt-two">
        <button type="button" className={`mn-btn is-big${can ? "" : " is-solid"}`} disabled={!file} onClick={() => file && keep(file)} data-test="report-save"><Download size={18} strokeWidth={2.2} aria-hidden="true" /><span>{file || failed ? "Save PDF" : "Making the PDF…"}</span></button>
        {can && <button type="button" className="mn-btn is-big is-solid" onClick={() => void share({ files: [file] })} data-test="report-share"><Share size={18} strokeWidth={2.2} aria-hidden="true" /><span>Share</span></button>}
      </div>}>
      {failed && <Trouble title="The PDF could not be made" text="Check the internet and try again." onRetry={() => setTries((n) => n + 1)} test="report-trouble" />}
      <canvas ref={paper} className="mt-paper" role="img" data-test="report-paper" data-ready={file ? "" : undefined}
        aria-label={`${shown.of}, ${shown.period}: ${formatMoney(shown.income)} came in, ${formatMoney(shown.expense)} went out.`} />
      <p className="mn-tip">Categories and accounts only: no client, no person and no salary by name is on it.</p>
    </MoneySheet>
  );
}
