import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/services/publicIdCard", () => ({ readPublicIdCard: read }));
// jsdom has no canvas; the drawing itself is looked at in a real browser.
vi.mock("@/utils/idCardArt", () => ({ drawCardFront: vi.fn(async () => {}), drawCardBack: vi.fn(async () => {}) }));

import IdCardPage from "@/pages/public/IdCardPage";

configure({ testIdAttribute: "data-test" });
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const card = {
  uid: "u1", employeeId: "DTS-TECH-901", name: "Asha Devi", role: "AI Software Engineer", photoUrl: "https://cdn.test/a.jpg",
  joiningDate: "2026-01-10", phone: "9000000001", emergencyPhone: "9000000002", city: "Kakinada", active: true, lastWorkingDay: null,
};
const show = (path: string) => render(
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route path="/id/:employeeId" element={<IdCardPage />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => { vi.clearAllMocks(); read.mockResolvedValue(card); });
afterEach(cleanup);

describe("/id/:employeeId", () => {
  it("shows the card with everything on it, and turns on a tap, Enter and Space", async () => {
    show("/id/DTS-TECH-901");
    const el = await screen.findByTestId("id-card-3d");
    expect(screen.getByTestId("id-card-page")).toHaveAttribute("data-state", "valid");
    for (const text of ["Asha Devi", "9000000001", "9000000002", "10 Jan 2026", "Kakinada", "DTS-TECH-901"]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(el).toHaveAttribute("data-side", "front");
    fireEvent.click(el);
    expect(el).toHaveAttribute("data-side", "back");
    fireEvent.keyDown(el, { key: "Enter" });
    expect(el).toHaveAttribute("data-side", "front");
    fireEvent.keyDown(el, { key: " " });
    expect(el).toHaveAttribute("data-side", "back");
  });

  it("is kept out of search engines while it is open", async () => {
    const { unmount } = show("/id/DTS-TECH-901");
    await screen.findByTestId("id-card-3d");
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    unmount();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("reads the ID however it was typed", async () => {
    // The first is the address inside the printed code.
    for (const path of ["/ID/DTS-TECH-901", "/id/dts-tech-901", "/ID/dts-tech-901"]) {
      read.mockClear();
      show(path);
      await screen.findByTestId("id-card-3d");
      expect(read).toHaveBeenCalledWith("DTS-TECH-901");
      cleanup();
    }
  });

  it("says plainly when the person has left", async () => {
    read.mockResolvedValue({ ...card, active: false, lastWorkingDay: "2026-06-30" });
    show("/id/DTS-TECH-901");
    expect(await screen.findByText("This ID card is no longer valid")).toBeInTheDocument();
    expect(screen.getByTestId("id-card-status")).toHaveTextContent("Last working day: 30 Jun 2026");
    expect(screen.getAllByText("NO LONGER VALID")).toHaveLength(2);
  });

  it("tells an unknown ID from a lost connection", async () => {
    read.mockResolvedValue(null);
    show("/id/DTS-TECH-999");
    expect(await screen.findByText("No ID card found")).toBeInTheDocument();
    cleanup();
    read.mockClear();
    show("/id/something-else");
    expect(await screen.findByText("No ID card found")).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    cleanup();
    read.mockResolvedValue(card);
    read.mockRejectedValueOnce(new Error("offline"));
    show("/id/DTS-TECH-901");
    fireEvent.click(await screen.findByText("Try again"));
    expect(await screen.findByTestId("id-card-3d")).toBeInTheDocument();
  });
});
