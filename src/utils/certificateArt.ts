/**
 * The certificate of discipline, drawn on a canvas (2026-12-30). One drawing serves the screen, the picture and the
 * PDF, so what is downloaded is exactly what was seen (html2canvas drew other documents differently, see `idCardExport`).
 *
 * All black, by the team's word (the first one had a light side and a thin serif, and was turned down): the logo's
 * violet-to-cyan line, orange for the accents, and a wide letter that sits with the letters of the logo. It is a formal
 * award: the member's profile photo, formal wording, and the figures of that week only. No streak and no fire on it.
 */
import textFont from "@/assets/fonts/dm-sans-400-600.woff2";
import wideFont from "@/assets/fonts/archivo-expanded-700.woff2";
import type { Certificate } from "@/utils/dailyStreak";
import { ART, facePhoto, paintCertificate } from "@/utils/certificatePaint";

export * from "@/utils/certificatePaint";

let ready: Promise<void> | null = null;
/** The drawing's own two letters come with the app, so a slow line never swaps them for the phone's. */
export function brandFonts(): Promise<void> {
  return (ready ??= Promise.all([
    new FontFace("DTS Wide", `url(${wideFont})`, { weight: "700" }),
    new FontFace("DTS Text", `url(${textFont})`, { weight: "400 600" }),
  ].map(async (face) => { document.fonts.add(await face.load()); })).then(() => undefined, () => { ready = null; }));
}

export const picture = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => done(null);
  img.src = src;
});

/** Another site's picture, asked for in a way that still lets the canvas be saved. */
const photoFrom = (src: string) => new Promise<HTMLImageElement | null>((done) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  const stop = setTimeout(() => done(null), 9000);
  img.onload = () => { clearTimeout(stop); done(img); };
  img.onerror = () => { clearTimeout(stop); done(null); };
  img.src = src;
});

async function portrait(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const face = facePhoto(url);
  return (await photoFrom(face)) ?? (face === url ? null : photoFrom(url));
}

export async function drawCertificate(canvas: HTMLCanvasElement, cert: Certificate, photo: string | null = null, scale = 2, preview = false): Promise<void> {
  const [, logo, face] = await Promise.all([brandFonts(), picture("/white_logo.png"), portrait(photo)]);
  canvas.width = ART.w * scale;
  canvas.height = ART.h * scale;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas is unavailable");
  paintCertificate(c, cert, logo, face, scale, preview);
}

const fileName = (cert: Certificate, ext: string) => `DTS_${cert.kind === "month" ? "Excellence" : "Discipline"}_${cert.name.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_") || "Certificate"}_${cert.from}.${ext}`;

export function save(url: string, name: string) {
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function downloadCertificate(cert: Certificate, as: "png" | "pdf", photo: string | null = null): Promise<void> {
  const canvas = document.createElement("canvas");
  await drawCertificate(canvas, cert, photo, 2);
  if (as === "png") return save(canvas.toDataURL("image/png"), fileName(cert, "png"));
  const { default: jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, 297, 210);
  pdf.save(fileName(cert, "pdf"));
}
