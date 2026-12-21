import { describe, it, expect } from "vitest";
import { getNavItems } from "@/utils/roleHelpers";

describe("tech admin menu (2026-12-21)", () => {
  const all = { invoiceBuilder: true, dailyOps: true };
  it("keeps seven links on the bar and the rest in one More dropdown", () => {
    const items = getNavItems("tech_admin", { menuAccess: [] }, all);
    expect(items.map((i) => i.title)).toEqual(["Dashboard", "My Team", "Orders", "Work Assign", "Attendance", "Income & Expenses", "Pay Salary", "More"]);
    const more = items[items.length - 1].children!.map((c) => c.title);
    for (const t of ["Daily Operations", "Social Media", "Payroll", "Invoices", "AI Influencers & Products", "Settings", "Development OS"]) expect(more).toContain(t);
  });
  it("a switch that is off hides the link inside the dropdown too", () => {
    const more = getNavItems("tech_admin", { menuAccess: [] }, { invoiceBuilder: false, dailyOps: false }).pop()!.children!.map((c) => c.title);
    expect(more).not.toContain("Daily Operations");
    expect(more).not.toContain("AI Influencers & Products");
  });
});
