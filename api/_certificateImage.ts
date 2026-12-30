/**
 * The certificate as a picture, for the award's notification (owner, 2026-12-30: the bell and the phone show the
 * certificate itself). The same drawing as the app (`src/utils/certificatePaint`), on the server's canvas.
 *
 * Served by `GET /api/daily-streak?image=<certificate id>&sig=<signature>`: no sign-in (a phone's notification fetches
 * it on its own), so the link carries a signature only the server can make, and a guessed id shows nothing.
 * The underscore keeps Vercel from making it a function of its own. Runtime relative imports end in `.js`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { ART, facePhoto, paintCertificate, type Pic } from "../src/utils/certificatePaint.js";
import type { Certificate } from "../src/utils/dailyStreak.js";

const SITE = "https://dreamteamos.vercel.app";
/** Wide enough for a phone's big picture and the bell, small enough to arrive at once. */
const SCALE = 0.6;

/** The key of the signature: from the service account, which only the server holds and which does not change. */
const key = (): string => {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "";
  if (!raw) throw new Error("No server key");
  return createHmac("sha256", "dts-certificate-image").update(raw).digest("hex");
};
export const imageSig = (id: string): string => createHmac("sha256", key()).update(id).digest("base64url").slice(0, 32);
export const sigOk = (id: string, sig: unknown): boolean => {
  if (typeof sig !== "string" || !id) return false;
  const a = Buffer.from(imageSig(id)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
};
/** The link put into the notification. `v` changes when the certificate is drawn again, so no old copy is shown. */
export const imageUrl = (id: string, c: Pick<Certificate, "createdMs">): string =>
  `${SITE}/api/daily-streak?image=${encodeURIComponent(id)}&sig=${imageSig(id)}&v=${c.createdMs}`;

let fonts = false;
const root = process.cwd();
function brandFonts(): void {
  if (fonts) return;
  GlobalFonts.registerFromPath(join(root, "src/assets/fonts/archivo-expanded-700.woff2"), "DTS Wide");
  GlobalFonts.registerFromPath(join(root, "src/assets/fonts/dm-sans-400-600.woff2"), "DTS Text");
  fonts = true;
}

async function photoOf(url: string | null): Promise<Pic | null> {
  if (!url) return null;
  for (const src of [...new Set([facePhoto(url), url])]) {
    try {
      const r = await fetch(src, { signal: AbortSignal.timeout(8000) });
      if (r.ok) return (await loadImage(Buffer.from(await r.arrayBuffer()))) as unknown as Pic;
    } catch { /* the next, or initials */ }
  }
  return null;
}

/** A JPEG of the certificate, with the member's photo (initials when there is none). */
export async function certificateJpeg(cert: Certificate, photo: string | null): Promise<Buffer> {
  brandFonts();
  const [logo, face] = await Promise.all([
    readFile(join(root, "public/white_logo.png")).then((b) => loadImage(b) as unknown as Pic, () => null),
    photoOf(photo),
  ]);
  const canvas = createCanvas(Math.round(ART.w * SCALE), Math.round(ART.h * SCALE));
  paintCertificate(canvas.getContext("2d") as unknown as CanvasRenderingContext2D, cert, logo, face, SCALE);
  return canvas.encode("jpeg", 88);
}
