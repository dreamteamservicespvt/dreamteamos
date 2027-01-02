import { ChevronDown } from "lucide-react";

/**
 * "Show 20 more (134 remaining)" — the paging button of long lists.
 *
 * ── Why (2027-01-02, performance audit) ───────────────────────────────────────────────────────
 * My Clients, Clients and the Orders queue rendered EVERY card at once (a member with 700 clients,
 * 300 history orders) and re-rendered them all on each keystroke in the search. My Leads already pages
 * its lists (10 / 20 at a time, 2026-10-19); this is the same button — same look, same words — so the
 * pages behave alike. Counts and totals on a page still count every matching row; only the drawing is
 * paged (the count comes from `hooks/useShowMore`). (My Leads keeps its own copy for now: another session is editing that file.)
 */
export default function ShowMoreButton({ remaining, step, onClick }: { remaining: number; step: number; onClick: () => void }) {
  return (
    <button
      type="button"
      data-test="show-more"
      onClick={onClick}
      className="w-full h-10 rounded-xl bg-card border border-border text-foreground text-sm font-medium hover:bg-accent transition-colors flex items-center justify-center gap-2"
    >
      <ChevronDown size={15} /> Show {Math.min(step, remaining)} more ({remaining} remaining)
    </button>
  );
}
