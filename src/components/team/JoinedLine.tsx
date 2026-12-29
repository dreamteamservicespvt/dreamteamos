import { CalendarDays } from "lucide-react";
import { useToday } from "@/hooks/useToday";
import { dayLabelOf, joinedOf, tenureText } from "@/utils/memberTenure";
import type { AppUser } from "@/types";

/**
 * "Joined 12 Aug 2026 · 4 months 17 days": the same words on every card, table and profile (owner, 2026-12-29).
 *
 * Without a joining date in the HR record it is the day the login was made, and it says so.
 */
export default function JoinedLine({ member, profile, layout = "line", className = "" }: {
  member: Pick<AppUser, "createdAt">;
  profile?: { joiningDate?: string | null } | null;
  /** `line` = one line under a name; `cell` = a table cell, the time with us on its own line. */
  layout?: "line" | "cell";
  className?: string;
}) {
  const today = useToday();
  const joined = joinedOf(member, profile);
  if (!joined) {
    return <p className={`text-[11px] text-muted-foreground ${className}`} data-test="joined">Joining date not set</p>;
  }
  const tenure = tenureText(joined.day, today);
  const word = joined.source === "account" ? "Login made" : joined.day > today ? "Joins" : "Joined";
  const title = joined.source === "account"
    ? "No joining date is saved, so this is the day the login was made. An admin can set the joining date in the profile (Overview)."
    : "Joining date from the employment record";

  if (layout === "cell") {
    return (
      <div className={`whitespace-nowrap ${className}`} title={title} data-test="joined">
        <p className="text-xs font-medium text-foreground">{dayLabelOf(joined.day)}</p>
        <p className="text-[11px] text-muted-foreground">
          {joined.source === "account" ? "Login made" : tenure || "Not joined yet"}
          {joined.source === "account" && tenure ? ` · ${tenure}` : ""}
        </p>
      </div>
    );
  }
  return (
    <p className={`flex min-w-0 items-start gap-1.5 text-[11px] text-muted-foreground ${className}`} title={title} data-test="joined">
      <CalendarDays size={12} className="mt-0.5 shrink-0 text-primary" />
      <span className="min-w-0">
        {word} <span className="font-semibold text-foreground">{dayLabelOf(joined.day)}</span>{tenure ? ` · ${tenure}` : ""}
      </span>
    </p>
  );
}
