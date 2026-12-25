import { deleteField, doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import { sendOrKeep } from "@/services/moneyBook";
import { keepListening } from "@/services/moneyListen";
import { SETTINGS, toMoneySettings, whyNoLimit, type MoneySettings } from "@/utils/moneyLimits";

/**
 * The limits all four admins share (`utils/moneyLimits`): budgets, and from which amount an expense is a large one. One small document,
 * `money_settings/book`, that only they can open. Without it the money page works as before, so a refusal is no trouble to tell of.
 */
const at = () => doc(db, SETTINGS.collection, SETTINGS.id);

export function listenMoneySettings(onSettings: (s: MoneySettings) => void): () => void {
  return keepListening((onEnd, alive) => onSnapshot(at(), (snap) => { alive(); onSettings(toMoneySettings(snap.data())); }, onEnd), () => undefined, () => undefined);
}

/** Without internet it is kept and goes up later, like an entry. */
const put = (change: Record<string, unknown>, onRefused: () => void) => sendOrKeep(setDoc(at(), change, { merge: true }), onRefused);
const checked = (amount: number | null): number | null => {
  const problem = amount === null ? null : whyNoLimit(amount);
  if (problem) throw new Error(problem);
  return amount === null ? null : Math.round(amount * 100) / 100;
};

/** null = no budget for it any more. */
export async function saveBudget(category: string, limit: number | null, onRefused: () => void): Promise<void> {
  await put({ budgets: { [category]: checked(limit) ?? deleteField() } }, onRefused);
}

/** null = no expense is said louder. */
export async function saveLarge(amount: number | null, onRefused: () => void): Promise<void> {
  await put({ big: checked(amount) }, onRefused);
}
