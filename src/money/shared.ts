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
