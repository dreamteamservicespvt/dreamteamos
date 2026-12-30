import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/** My Profile shows ONE ID card: the new one once an admin has published it, the old one until then. Made-up people only. */
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/utils/idCardArt", async (original) => ({ ...(await original<object>()), drawCardFront: vi.fn(async () => {}), drawCardBack: vi.fn(async () => {}) }));

import * as memory from "./memoryFirestore";
import MyEmploymentPanel from "@/components/hr/MyEmploymentPanel";
import { useAuthStore } from "@/store/authStore";

configure({ testIdAttribute: "data-test" });
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const CARD = "public_id_cards/DTS-TECH-901-ABCDEFGHJK";
const card = {
  uid: "u1", employeeId: "DTS-TECH-901", name: "Asha Devi", role: "AI Software Engineer", photoUrl: "https://cdn.test/a.jpg",
  joiningDate: "2026-01-10", phone: "9000000001", emergencyPhone: "9000000002", city: "Kakinada", active: true, lastWorkingDay: null,
};
const openProfile = async () => {
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><MyEmploymentPanel /></MemoryRouter>);
  fireEvent.click(await screen.findByTestId("my-tab-idcard"));
};

beforeEach(() => {
  memory.__reset();
  const user = { name: "Asha Devi", role: "tech_member", employeeId: "DTS-TECH-901", isActive: true };
  memory.__seed("users/u1", user);
  useAuthStore.setState({ user: { uid: "u1", ...user } as never, loading: false });
});
afterEach(() => { cleanup(); useAuthStore.setState({ user: null }); });

it("shows only the new card once it is published", async () => {
  memory.__seed(CARD, card);
  await openProfile();
  expect(await screen.findByTestId("new-id-card-panel")).toBeInTheDocument();
  expect(screen.queryByTestId("id-card-panel")).toBeNull();
  expect(screen.getAllByTestId("id-card-3d")).toHaveLength(1);
});

it("keeps the old card for everybody else, also while another person's new card is out", async () => {
  memory.__seed(CARD, { ...card, uid: "u2" });
  await openProfile();
  expect(await screen.findByTestId("id-card-panel")).toBeInTheDocument();
  expect(screen.queryByTestId("new-id-card-panel")).toBeNull();
});

it("changes over by itself the moment the card is published", async () => {
  await openProfile();
  await screen.findByTestId("id-card-panel");
  const { setDoc, doc } = await import("./memoryFirestore");
  await act(async () => { await setDoc(doc({} as never, CARD) as never, card as never); });
  expect(await screen.findByTestId("new-id-card-panel")).toBeInTheDocument();
  expect(screen.queryByTestId("id-card-panel")).toBeNull();
});
