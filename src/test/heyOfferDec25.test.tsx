import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

/** The bubble "Call me without tapping the mic" covered the first lines of Home at every opening until somebody closed it (2026-12-25). */
describe("she offers her name on one visit only", () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules(); });
  const visit = async () => {
    const name = await import("@/components/money/nidhi/herName");
    return { name, offer: renderHook(() => name.useHeyOffer()).result };
  };

  it("stays while it is looked at, and is not there at the next opening", async () => {
    const first = await visit();
    expect(first.offer.current).toBe(true);
    act(() => first.name.heyShown());
    expect(first.offer.current).toBe(true);
    vi.resetModules();
    expect((await visit()).offer.current).toBe(false);
  });

  it("goes at once when it is answered", async () => {
    const { name, offer } = await visit();
    act(() => name.heyOffered());
    expect(offer.current).toBe(false);
  });
});
