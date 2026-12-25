import { useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { toKeep } from "@/services/readPicture";

/** The photo under a finger: whatever is rubbed over is gone from the picture that is kept, not only hidden. */
export default function RubOut({ photo, onDone }: { photo: Blob; onDone: (bytes: Uint8Array | null) => void }) {
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const strokes = useRef<{ x: number; y: number }[][]>([]);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const draw = () => {
    const c = canvas.current, x = c?.getContext("2d");
    if (!c || !x || !img.current) return;
    x.drawImage(img.current, 0, 0);
    x.strokeStyle = x.fillStyle = "#111"; x.lineCap = x.lineJoin = "round"; x.lineWidth = Math.max(c.width, c.height) / 22;
    for (const line of strokes.current) {
      x.beginPath(); x.arc(line[0].x, line[0].y, x.lineWidth / 2, 0, 7); x.fill();
      x.beginPath(); line.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.stroke();
    }
  };
  useEffect(() => {
    const url = URL.createObjectURL(photo), one = new Image();
    one.onload = () => { const c = canvas.current; if (!c) return; c.width = one.naturalWidth; c.height = one.naturalHeight; img.current = one; draw(); };
    one.src = url;
    return () => { one.onload = null; URL.revokeObjectURL(url); };
  }, [photo]);
  const at = (e: React.PointerEvent) => { const c = canvas.current!, r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height }; };
  const down = useRef(false);

  return (
    <div className="md-rub">
      <p className="md-tip">Rub over what must not stay in the photo.</p>
      <canvas ref={canvas} data-test="rub" aria-label="The photo. Rub with a finger."
        onPointerDown={(e) => { if (!img.current) return; down.current = true; e.currentTarget.setPointerCapture(e.pointerId); strokes.current.push([at(e)]); setCount(strokes.current.length); draw(); }}
        onPointerMove={(e) => { if (!down.current) return; strokes.current[strokes.current.length - 1].push(at(e)); draw(); }}
        onPointerUp={() => { down.current = false; }} onPointerCancel={() => { down.current = false; }} />
      {failed && <p className="mn-error" role="alert">It could not be rubbed out on this phone. Take the photo out instead.</p>}
      <div className="md-pair">
        <button type="button" className="mn-btn is-big" disabled={!count || busy} onClick={() => { strokes.current.pop(); setCount(strokes.current.length); draw(); }} data-test="rub-undo"><Undo2 size={18} aria-hidden="true" />Undo</button>
        <button type="button" className="mn-btn is-big is-solid" disabled={busy} data-test="rub-done"
          onClick={async () => { if (!count) { onDone(null); return; } setBusy(true); setFailed(false);
            // Not made anew: it must not go on with the picture as it was, as if it had been rubbed out.
            const made = await toKeep(canvas.current!).catch(() => null);
            if (made) onDone(made); else { setBusy(false); setFailed(true); } }}>Done</button>
      </div>
    </div>
  );
}
