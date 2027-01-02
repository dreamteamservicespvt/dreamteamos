import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useShowMore } from "@/hooks/useShowMore";

// Browser check 2027-01-02: Show more (40) -> a search -> clearing the search must start again at 20.
describe("useShowMore", () => {
  it("starts at step and grows by step", () => {
    const { result } = renderHook(() => useShowMore(20, "a"));
    expect(result.current.count).toBe(20);
    act(() => result.current.showMore());
    expect(result.current.count).toBe(40);
  });

  it("a new key resets, and going back to the old key does not bring the old count back", () => {
    const { result, rerender } = renderHook(({ k }) => useShowMore(20, k), { initialProps: { k: "" } });
    act(() => result.current.showMore());
    expect(result.current.count).toBe(40);
    rerender({ k: "sri" });
    expect(result.current.count).toBe(20);
    rerender({ k: "" });
    expect(result.current.count).toBe(20);
  });
});
