import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Every switch on the three team pages that ends somebody's time here also ends their public ID card, and
 * the admin is told when that did not work. Made-up people only.
 */
vi.mock("firebase/firestore", () => import("./memoryFirestore"));
vi.mock("@/services/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/services/secondaryAuth", () => ({ createUserWithoutSignOut: vi.fn() }));
vi.mock("firebase/auth", () => ({ sendPasswordResetEmail: vi.fn() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }));

import * as memory from "./memoryFirestore";
import TechTeam from "@/pages/tech-admin/MyTeam";
import SalesTeam from "@/pages/sales-admin/MyTeam";
import AllTeam from "@/pages/main-admin/TeamManagement";
import { useAuthStore } from "@/store/authStore";

const CARD = "public_id_cards/DTS-TECH-901-ABCDEFGHJK";
const active = () => memory.__read(CARD)?.active;
const OLD_CARD = "public_badges/u1";
const PAGES = [
  ["tech admin", TechTeam, "tech_admin", "tech_member"], ["sales admin", SalesTeam, "sales_admin", "sales_member"], ["main admin", AllTeam, "main_admin", "tech_member"],
] as const;

const open = (Page: () => JSX.Element, admin: string, role: string) => {
  memory.__seed("users/u1", { name: "Asha Devi", email: "asha@company.test", role, createdBy: "boss", isActive: true, employeeId: "DTS-TECH-901", salary: 1 });
  useAuthStore.setState({ user: { uid: "boss", name: "Boss", role: admin } as never, loading: false });
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Page /></MemoryRouter>);
};
const press = async (title: string) => fireEvent.click((await screen.findAllByTitle(title))[0]);
const confirmDelete = async () => {
  await press("Delete");
  fireEvent.click(screen.getAllByRole("button", { name: "Delete" }).slice(-1)[0]);
};

beforeEach(() => {
  memory.__reset();
  toast.mockClear();
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  memory.__seed(CARD, { uid: "u1", employeeId: "DTS-TECH-901", name: "Asha Devi", active: true, lastWorkingDay: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); useAuthStore.setState({ user: null }); });

describe.each(PAGES)("the %s's team page", (_name, Page, admin, role) => {
  it("ends the card with Deactivate, and says when it could not", async () => {
    open(Page, admin, role);
    await press("Deactivate");
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Deactivated" })));
    expect(active()).toBe(false);

    cleanup();
    memory.__seed(CARD, { uid: "u1", employeeId: "DTS-TECH-901", active: true, lastWorkingDay: null });
    memory.__refuseWrites("public_id_cards");
    toast.mockClear();
    open(Page, admin, role);
    await press("Deactivate");
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "The public ID card was not updated", variant: "destructive" })));
  });

  it("ends the card with Delete, and deletes nobody whose card stays valid", async () => {
    open(Page, admin, role);
    memory.__failReads("public_id_cards");
    await confirmDelete();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Not deleted" })));
    expect(memory.__read("users/u1")).toBeTruthy();
    cleanup();

    memory.__reset();
    toast.mockClear();
    memory.__seed(CARD, { uid: "u1", employeeId: "DTS-TECH-901", active: true, lastWorkingDay: null });
    open(Page, admin, role);
    await confirmDelete();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Deleted" })));
    expect(memory.__read("users/u1")).toBeUndefined();
    expect(active()).toBe(false);
    expect(memory.__read(OLD_CARD)).toBeUndefined(); // they had none, and get none
  });

  it("ends the old card with Delete too, and deletes nobody while either card stays valid", async () => {
    memory.__seed(OLD_CARD, { name: "Asha Devi", active: true });
    memory.__refuseWrites("public_badges");
    open(Page, admin, role);
    await confirmDelete();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Not deleted" })));
    expect(memory.__read("users/u1")).toBeTruthy();
    expect(active()).toBe(true); // still here, so the new card counts again
    cleanup();

    memory.__reset();
    toast.mockClear();
    memory.__seed(CARD, { uid: "u1", employeeId: "DTS-TECH-901", active: true, lastWorkingDay: null });
    memory.__seed(OLD_CARD, { name: "Asha Devi", active: true });
    open(Page, admin, role);
    await confirmDelete();
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Deleted" })));
    expect(memory.__read("users/u1")).toBeUndefined();
    expect(memory.__read(OLD_CARD)).toMatchObject({ name: "Asha Devi", active: false });
    expect(active()).toBe(false);
  });
});

it("an outside creator's card ends, and comes back with the team member", async () => {
  localStorage.setItem("viewMode:techTeam", "list");
  open(TechTeam, "tech_admin", "tech_member");
  await press("Mark as external creator (ad access only)");
  await waitFor(() => expect(active()).toBe(false));
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Marked as external creator" }));
  cleanup();
  memory.__seed("users/u1", { ...memory.__read("users/u1"), name: "Asha Devi" });
  render(<MemoryRouter initialEntries={["/?type=external"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><TechTeam /></MemoryRouter>);
  await press("Make a team member again");
  await waitFor(() => expect(active()).toBe(true));
});
