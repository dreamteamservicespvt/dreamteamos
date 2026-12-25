import { useCallback, useEffect, useState } from "react";
import { kept } from "@/money/device";
import { listenDetails, type DetailsState } from "@/services/moneyDetails";

const USES = "dts.money.detailUse";
const readUses = (): Record<string, number> => { try { return JSON.parse(kept.get(USES) ?? "{}") as Record<string, number>; } catch { return {}; } };

export function useDetails(uid: string): DetailsState & { retry: () => void; uses: Record<string, number>; used: (id: string) => void } {
  const [state, setState] = useState<DetailsState>({ all: [], ready: false, trouble: null });
  const [turn, setTurn] = useState(0);
  // The order is of the moment the list was opened: a tile that was just used does not run away from under the finger.
  const [uses] = useState(readUses);
  useEffect(() => listenDetails(uid, setState), [uid, turn]);
  const used = useCallback((id: string) => { const all = readUses(); kept.set(USES, JSON.stringify({ ...all, [id]: (all[id] ?? 0) + 1 })); }, []);
  return { ...state, uses, used, retry: () => { setState({ all: [], ready: false, trouble: null }); setTurn((n) => n + 1); } };
}
