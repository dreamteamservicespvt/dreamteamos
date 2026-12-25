import { useEffect, useState } from "react";
import { listenMoneySettings } from "@/services/moneySettings";
import type { MoneySettings } from "@/utils/moneyLimits";

/** The shared limits, live; null until they have come (then nothing is compared with them yet). */
export function useMoneySettings(on: boolean): MoneySettings | null {
  const [settings, setSettings] = useState<MoneySettings | null>(null);
  useEffect(() => (on ? listenMoneySettings(setSettings) : undefined), [on]);
  return settings;
}
