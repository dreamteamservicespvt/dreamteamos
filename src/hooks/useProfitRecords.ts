import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/services/firebase";
import type { ExpenseRecord, OtherIncomeRecord } from "@/utils/profitAnalytics";
import { firstSaleDay, withSales, type ProfitRecords } from "@/utils/profitView";
import type { AppUser, Lead, WorkAssignment } from "@/types";
import type { PayrollLine } from "@/types/payroll";

interface Sources {
  users: AppUser[];
  leads: Lead[];
  work_assignments: WorkAssignment[];
  expenses: ExpenseRecord[];
  other_income: OtherIncomeRecord[];
  payroll_lines: PayrollLine[];
}
const NAMES = ["users", "leads", "work_assignments", "expenses", "other_income", "payroll_lines"] as const satisfies readonly (keyof Sources)[];

/**
 * Everything Profit & Loss is worked out from, live: the same whole collections the other revenue pages read, so their figures agree.
 *
 * Null until all six have answered (2026-12-23). The page used to wait for two of them and showed a profit without its costs for a moment,
 * and a collection that was refused counted as ₹0 for good. "Empty" out of the browser's own store is no answer either: that is what
 * Firestore says, without internet, about something this computer never had.
 */
export function useProfitRecords(): { records: ProfitRecords | null; trouble: boolean; retry: () => void } {
  const [got, setGot] = useState<Partial<Sources>>({});
  const [trouble, setTrouble] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    setGot({});
    setTrouble(false);
    const stops = NAMES.map((name) => {
      let had = false;
      return onSnapshot(collection(db, name), { includeMetadataChanges: true }, (snap) => {
        if (snap.empty && snap.metadata.fromCache) return;
        if (had && snap.docChanges().length === 0) return; // the server says the same: nothing to work out again
        had = true;
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setGot((g) => ({ ...g, [name]: name === "leads" ? withSales(rows as unknown as Lead[]) : rows }));
      }, (e) => {
        console.error(`Profit & Loss could not read ${name}:`, e);
        setTrouble(true);
      });
    });
    return () => stops.forEach((stop) => stop());
  }, [round]);

  const records = useMemo<ProfitRecords | null>(() => {
    if (NAMES.some((name) => !got[name])) return null;
    const { users, leads, work_assignments, expenses, other_income, payroll_lines } = got as Sources;
    return { users, leads, assignments: work_assignments, expenses, otherIncome: other_income, payrollLines: payroll_lines, earliestDate: firstSaleDay(leads) };
  }, [got]);

  return { records: trouble ? null : records, trouble, retry: useCallback(() => setRound((n) => n + 1), []) };
}
