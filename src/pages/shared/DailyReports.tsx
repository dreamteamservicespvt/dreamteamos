import { useSearchParams } from "react-router-dom";
import { FileText } from "lucide-react";
import MonthReport from "@/components/daily-ops/MonthReport";

/** The tech team's month, person by person, with the PDF (2026-12-30): tech lead, tech admin, sales admin and CEO. */
export default function DailyReports() {
  const [params] = useSearchParams();
  const asked = params.get("month") || "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : undefined;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6">
      <div className="flex items-center gap-2">
        <FileText className="text-primary" aria-hidden />
        <h1 className="font-display text-xl font-bold text-foreground">Daily Reports</h1>
      </div>
      {/* A new link from a notification starts at its own month. */}
      <MonthReport key={month} firstMonth={month} />
    </div>
  );
}
