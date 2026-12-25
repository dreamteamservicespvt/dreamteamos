import { afterEach, describe, expect, it, vi } from "vitest";
import { cover, turned } from "@/services/readPicture";

/** A canvas that only remembers where its corners were drawn, the way a real one places them: through the turn that is set at that moment. */
type M = [number, number, number, number, number, number];
const by = ([a, b, c, d, e, f]: M, [g, h, i, j, k, l]: M): M => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
class Paper {
  m: M = [1, 0, 0, 1, 0, 0]; drawn: number[][] = []; fillStyle = "";
  translate(x: number, y: number) { this.m = by(this.m, [1, 0, 0, 1, x, y]); }
  rotate(r: number) { this.m = by(this.m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); }
  setTransform(...m: M) { this.m = m; }
  at(x: number, y: number) { const [a, b, c, d, e, f] = this.m; this.drawn.push([Math.round(a * x + c * y + e), Math.round(b * x + d * y + f)]); }
  moveTo(x: number, y: number) { this.at(x, y); } lineTo(x: number, y: number) { this.at(x, y); }
  beginPath() {} closePath() {} fill() {} drawImage() {}
}
afterEach(() => vi.restoreAllMocks());

describe("a CVV is covered where it stands", () => {
  const patch: [number, number][] = [[1407, 575], [1502, 575], [1502, 640], [1407, 640]];
  it("however the photo was held", () => {
    const papers = new Map<HTMLCanvasElement, Paper>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) { if (!papers.has(this)) papers.set(this, new Paper()); return papers.get(this) as never; });
    for (const quarters of [1, 2, 3] as const) {
      const c = document.createElement("canvas"); [c.width, c.height] = quarters === 2 ? [1800, 1247] : [1247, 1800];
      const up = turned(c, quarters); expect([up.width, up.height]).toEqual([1800, 1247]);
      cover(up, [patch]); expect(papers.get(up)!.drawn, String(quarters)).toEqual(patch);
    }
  });
});
