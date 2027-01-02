/** "Total Videos" counts videos, not clips (owner, 2027-01-02): the rule, and the Tech Dashboard showing it. */
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { __reset, __seed } from "./memoryFirestore";

vi.mock("firebase/firestore", async () => await import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: {} }));
vi.mock("@/store/authStore", () => {
  const state = { user: { uid: "a1", role: "tech_admin", name: "Admin" } };
  return { useAuthStore: Object.assign((pick?: (s: typeof state) => unknown) => (pick ? pick(state) : state), { getState: () => state }) };
});

import TechDashboard from "@/pages/tech-admin/Dashboard";
import { countVideos, isFinishedVideo } from "@/utils/videoCount";
import { format } from "date-fns";

const job = (o: object) => ({ status: "verified", category: "promotional", clipCount: 4, assignedTo: "m1", date: format(new Date(), "yyyy-MM-dd"), ...o });

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
/** What a number box on top says: label and number. */
const box = (label: string) => screen.getAllByText(label)[0].parentElement?.parentElement?.textContent ?? "";

describe("videos, not clips", () => {
  beforeEach(() => __reset());
  it("one finished ad is one, however many clips; posters, services and open work are none", () => {
    expect(countVideos([job({ clipCount: 6 }), job({ status: "completed" }), job({ category: "wishes", clipCount: 0 })] as never)).toBe(3);
    for (const o of [{ status: "assigned" }, { status: "in_progress" }, { status: "editing" }, { category: "poster" }, { category: "website" }, { category: "social_media_management", tracks: ["posting"] }])
      expect([o, isFinishedVideo(job(o) as never)]).toEqual([o, false]);
    expect(isFinishedVideo(job({ category: "digital_marketing", tracks: ["ad_creation"] }) as never)).toBe(true);
  });
  it("the Tech Dashboard says so", async () => {
    __seed("users/m1", { uid: "m1", name: "Ravi Kumar", role: "tech_member", createdBy: "a1", isActive: true });
    [{ clipCount: 6 }, { clipCount: 5 }, { status: "completed", clipCount: 7 }, { category: "poster", clipCount: 0 }, { status: "in_progress" }].forEach((o, i) => __seed(`work_assignments/j${i}`, job(o)));
    render(<MemoryRouter><TechDashboard /></MemoryRouter>);
    await waitFor(() => expect(box("Total Videos")).toMatch(/Total Videos\D*3$/));
    expect(box("Verified")).toMatch(/Verified\D*2\+ 1 poster or service$/);
    expect(box("In Progress")).toMatch(/In Progress\D*1$/);
  });
});
