/**
 * A payment screenshot sent here from another app ("Share" in PhonePe or the gallery, then DTS Money). The phone hands it to the worker
 * (`public/money-sw.js`), which keeps it here until the page asks for it; asked for once, it is gone.
 */
const SHARED = "dts-money-shared";

export async function takeSharedPicture(): Promise<File | null> {
  try {
    const cache = await caches.open(SHARED);
    const had = await cache.match("/money/shared-picture");
    if (!had) return null;
    await cache.delete("/money/shared-picture");
    const picture = await had.blob();
    return new File([picture], "shared-payment", { type: picture.type });
  } catch { return null; }
}

/** A bank's message, shared or marked in another app and sent here. "" = nothing, also when the phone's store does not answer: then it is pasted by hand. */
export const takeSharedText = (): Promise<string> => Promise.race([keptText(), new Promise<string>((done) => setTimeout(() => done(""), 3000))]);
async function keptText(place = "/money/shared-text"): Promise<string> {
  try {
    const cache = await caches.open(SHARED), had = await cache.match(place);
    if (!had) return "";
    await cache.delete(place);
    return (await had.text()).trim();
  } catch { return ""; }
}

/** The usual bills somebody answered with "Paid, add it" on their notices: their keys. None = nobody did, whatever the address says. */
export const takePaidBills = async (): Promise<string[]> => {
  const kept = await Promise.race([keptText("/money/paid-bill"), new Promise<string>((done) => setTimeout(() => done(""), 3000))]);
  return [...new Set(kept.split("\n").filter(Boolean))];
};
