import type { Picture } from "@/services/nidhi/source";

/** Wide enough to read the small print of a bill; a phone's photo of 5 MB becomes about 300 KB, so it is with her in a second. */
const EDGE = 1600;
/** A long screenshot (a scrolled list of payments) stays this wide, or its lines cannot be read any more; and it is no longer than this. */
const NARROW = 640, LONG = 4400;

/** A photo of a bill or a payment screenshot, made ready to be shown to Nidhi and kept with the entry. Throws when it is not a picture. */
export async function makePicture(file: File): Promise<Picture> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const long = Math.max(bitmap.width, bitmap.height), short = Math.min(bitmap.width, bitmap.height);
    const scale = Math.min(1, Math.max(EDGE / long, Math.min(NARROW / short, LONG / long)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("no canvas");
    // A screenshot cut out with nothing behind it would turn black as a JPEG.
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.86));
    if (!blob) throw new Error("not a picture");
    return { data: new Uint8Array(await blob.arrayBuffer()), type: "image/jpeg", url: URL.createObjectURL(blob) };
  } finally { bitmap.close?.(); }
}
