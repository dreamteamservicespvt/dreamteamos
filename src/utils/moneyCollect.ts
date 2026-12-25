import type { Lead } from "@/types";
import { formatMoney } from "@/utils/formatters";
import { pendingSales, type PendingSale } from "@/utils/salePayments";
import { categoryLabel } from "@/utils/serviceCatalog";
import { isApprovedSale } from "@/utils/salesRevenue";

/** What one client still has to pay (2026-12-25, owner's plan part 7), with everything a reminder needs. */
export interface Owing {
  id: string; name: string; phone: string; total: number;
  sales: { service: string; pending: number; price: number; collected: number; soldOn: string | null }[];
}

const serviceOf = (s: PendingSale): string => categoryLabel(s.item.category) || "the work";

/** One line for each client, however many sales are open; the largest first. Approved sales only: nobody is reminded of a sale that may not be one. */
export function owingClients(leads: Lead[]): Owing[] {
  const clients = new Map<string, Owing>();
  for (const s of pendingSales(leads).filter((p) => isApprovedSale(p.item))) {
    const had = clients.get(s.lead.id) ?? { id: s.lead.id, name: (s.lead.realName || s.lead.displayName || "").trim() || "A client", phone: s.lead.phone ?? "", total: 0, sales: [] };
    had.total = Math.round((had.total + s.pending) * 100) / 100;
    had.sales.push({ service: serviceOf(s), pending: s.pending, price: s.price, collected: s.collected, soldOn: s.soldOn });
    clients.set(s.lead.id, had);
  }
  return [...clients.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** A name that is only a number, or the word for "no name", is not said to the client. */
const spoken = (name: string): string => (/\p{L}{2}/u.test(name) && name !== "A client" ? ` ${name}` : "");

/** Ready to send: friendly, exact, in simple English (what the app writes to clients always is). */
export function reminderText(o: Owing, company: string): string {
  const [one] = o.sales;
  const what = o.sales.length === 1
    ? `${formatMoney(one.pending)} is still to be paid for ${one.service}${one.collected > 0 ? ` (${formatMoney(one.collected)} of ${formatMoney(one.price)} received, thank you)` : ""}.`
    : `${formatMoney(o.total)} is still to be paid:\n${o.sales.map((s) => `• ${s.service}: ${formatMoney(s.pending)}`).join("\n")}`;
  return `Hello${spoken(o.name)}, this is ${company}. A small reminder: ${what}\n\nPlease pay when it is convenient for you. If you have paid already, just send us the screenshot. Thank you!`;
}
