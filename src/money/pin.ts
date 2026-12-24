import { fitsPin, makePin, pinTriesLeft, readPin } from "@/utils/appPin";
import { kept } from "@/money/device";

/** The app's own PIN on this device, per person (the rules are in `utils/appPin`). Only a salted hash of it is kept, and it goes nowhere. */
const KEY = (uid: string) => `dts.money.pin.${uid}`;
const read = (uid: string) => readPin(kept.get(KEY(uid)));

export const knowsPin = (uid: string): boolean => !!read(uid);
/** 0 = none is set, or it is closed until another way opened the app. */
export const pinTries = (uid: string): number => pinTriesLeft(read(uid));
export const forgetPin = (uid: string): void => kept.set(KEY(uid), null);
export async function setPin(uid: string, pin: string): Promise<void> { kept.set(KEY(uid), JSON.stringify(await makePin(pin))); }
/** The app was opened, whatever way: the count starts again. */
export function pinTrusted(uid: string): void { const known = read(uid); if (known?.misses) kept.set(KEY(uid), JSON.stringify({ ...known, misses: 0 })); }

/** The try is counted before it is looked at: whoever closes the app in between has used it up too. */
export async function tryPin(uid: string, pin: string): Promise<boolean> {
  const known = read(uid);
  if (!pinTriesLeft(known)) return false;
  kept.set(KEY(uid), JSON.stringify({ ...known!, misses: known!.misses + 1 }));
  if (!await fitsPin(known!, pin)) return false;
  pinTrusted(uid);
  return true;
}
