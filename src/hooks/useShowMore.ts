import { useCallback, useState } from "react";

/**
 * Paging for long lists, with `components/common/ShowMoreButton` (2027-01-02).
 *
 * How many rows of a list to draw: `step` at first, `step` more per "Show more", and back to `step`
 * whenever `resetKey` changes (a new search, filter, sort or tab — a new list starts at its top).
 *
 * The reset is derived during render rather than done in an effect, so the first frame of a new
 * search already draws the short list instead of one frame of the old, longer one.
 *
 * The stored state is reset too (React's "adjust state while rendering" pattern), not only the returned
 * count: otherwise "Show more" (40) -> a search (20) -> clearing the box brought the old 40 back, because
 * the state still held the first key with 40 (found in the browser check, 2027-01-02).
 */
export function useShowMore(step: number, resetKey: string): { count: number; showMore: () => void } {
  const [state, setState] = useState({ key: resetKey, count: step });
  if (state.key !== resetKey) setState({ key: resetKey, count: step });
  const count = state.key === resetKey ? state.count : step;
  const showMore = useCallback(
    () => setState((s) => ({ key: resetKey, count: (s.key === resetKey ? s.count : step) + step })),
    [resetKey, step],
  );
  return { count, showMore };
}
