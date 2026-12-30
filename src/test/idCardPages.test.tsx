import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/services/publicIdCard", () => ({ readPublicIdCard: read }));
// jsdom has no canvas; the drawing itself is looked at in a real browser.
vi.mock("@/utils/idCardArt", async (original) => ({ ...(await original<object>()), drawCardFront: vi.fn(async () => {}), drawCardBack: vi.fn(async () => {}) }));

import IdCardPage from "@/pages/public/IdCardPage";
import { dialPlace, restingSide } from "@/components/idcard/useCardMotion";

configure({ testIdAttribute: "data-test" });
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const card = {
  uid: "u1", employeeId: "DTS-TECH-901", name: "Asha Devi", role: "AI Software Engineer", photoUrl: "https://cdn.test/a.jpg",
  joiningDate: "2026-01-10", phone: "9000000001", emergencyPhone: "9000000002", city: "Kakinada", code: "ABCDEFGHJK", active: true, lastWorkingDay: null,
};
const ADDRESS = "/id/DTS-TECH-901-ABCDEFGHJK";
const show = (path: string) => render(
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route path="/id/:employeeId" element={<IdCardPage />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => { vi.clearAllMocks(); read.mockResolvedValue(card); });
afterEach(cleanup);

describe("/id/:employeeId", () => {
  it("shows the card with everything on it, and turns on a tap, Enter and Space", async () => {
    show(ADDRESS);
    const el = await screen.findByTestId("id-card-3d");
    expect(screen.getByTestId("id-card-page")).toHaveAttribute("data-state", "valid");
    expect(screen.getByRole("heading", { name: "Asha Devi" })).toBeInTheDocument();
    for (const text of ["9000000001", "9000000002", "10 Jan 2026", "Kakinada", "DTS-TECH-901"]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(el).toHaveAttribute("data-side", "front");
    await waitFor(() => expect(el).toHaveAttribute("data-ready", "true"));
    fireEvent.click(el);
    expect(el).toHaveAttribute("data-side", "back");
    fireEvent.keyDown(el, { key: "Enter" });
    expect(el).toHaveAttribute("data-side", "front");
    fireEvent.keyDown(el, { key: " " });
    expect(el).toHaveAttribute("data-side", "back");
  });

  it("turns with its two buttons and the arrow keys, and says which side is up", async () => {
    show(ADDRESS);
    const el = await screen.findByTestId("id-card-3d");
    await waitFor(() => expect(el).toHaveAttribute("data-ready", "true"));
    const [front, back] = [screen.getByRole("button", { name: "Front" }), screen.getByRole("button", { name: "Back" })];
    expect(front).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(back);
    fireEvent.click(back); // already there
    expect(back).toHaveAttribute("aria-pressed", "true");
    expect(el).toHaveAccessibleName(/^Back of the ID card/);
    fireEvent.keyDown(el, { key: "ArrowLeft" });
    expect(front).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(el, { key: "ArrowRight" });
    expect(el).toHaveAttribute("data-side", "back");
  });

  it("gives the company's phone and website, whoever's card it is", async () => {
    show(ADDRESS);
    expect(await screen.findByRole("link", { name: "99599 35203" })).toHaveAttribute("href", "tel:+919959935203");
    expect(screen.getByRole("link", { name: "thedreamteamservices.com" })).toHaveAttribute("href", "https://www.thedreamteamservices.com");
  });

  it("is kept out of search engines while it is open", async () => {
    const { unmount } = show(ADDRESS);
    await screen.findByTestId("id-card-3d");
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    unmount();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("reads the address however it was typed", async () => {
    // The first is the address inside the printed code.
    for (const path of ["/ID/DTS-TECH-901-ABCDEFGHJK", "/id/dts-tech-901-abcdefghjk", "/ID/dts-tech-901-abcdefghjk"]) {
      read.mockClear();
      show(path);
      await screen.findByTestId("id-card-3d");
      expect(read).toHaveBeenCalledWith("DTS-TECH-901-ABCDEFGHJK");
      cleanup();
    }
  });

  it("says plainly when the person has left", async () => {
    read.mockResolvedValue({ ...card, active: false, lastWorkingDay: "2026-06-30" });
    show(ADDRESS);
    expect(await screen.findByText("This ID card is no longer valid")).toBeInTheDocument();
    expect(screen.getByTestId("id-card-status")).toHaveTextContent("Last working day: 30 Jun 2026");
    expect(screen.getAllByText("NO LONGER VALID")).toHaveLength(2);
  });

  it("gives one and the same answer to an unknown card, an ID without its code and nonsense", async () => {
    read.mockResolvedValue(null);
    const answers: string[] = [];
    for (const path of ["/id/DTS-TECH-999-ABCDEFGHJK", "/id/DTS-TECH-901", "/ID/DTS-TECH-901-ABC", "/id/something-else"]) {
      show(path);
      await screen.findByText("No ID card found");
      answers.push(screen.getByTestId("id-card-page").outerHTML);
      cleanup();
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).not.toContain("901");
    // Only a whole address is ever asked for.
    expect(read.mock.calls).toEqual([["DTS-TECH-999-ABCDEFGHJK"]]);
  });

  it("never puts the code in the page's title", async () => {
    show(ADDRESS);
    await screen.findByTestId("id-card-3d");
    expect(document.title).toContain("Asha Devi");
    expect(document.title).not.toContain("ABCDEFGHJK");
  });

  it("tells a lost connection from an unknown card", async () => {
    read.mockResolvedValue(card);
    read.mockRejectedValueOnce(new Error("offline"));
    show(ADDRESS);
    fireEvent.click(await screen.findByText("Try again"));
    expect(await screen.findByTestId("id-card-3d")).toBeInTheDocument();
  });
});

describe("how the card moves", () => {
  it("comes to rest on a side, where a throw would carry it, but never past the next one", () => {
    expect(restingSide(60, 0)).toBe(0);
    expect(restingSide(60, 400)).toBe(1);
    expect(restingSide(-120, 0)).toBe(-1);
    expect(restingSide(130, 1500)).toBe(1);
    expect(restingSide(-20, -1500)).toBe(-1);
  });
  it("shows the true angle on its dial, whichever way round", () => {
    for (const [angle, degrees] of [[0, 0], [45, 45], [180, 180], [-90, 90], [270, 90], [360, 0], [-540, 180]]) expect(dialPlace(angle) * 180).toBeCloseTo(degrees);
  });
});
