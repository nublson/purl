/**
 * Coming back to the app after at least this long away refreshes what the
 * page shows (Home and folder lists, the ideas list, an open idea).
 */
export const RETURN_REFRESH_AFTER_MS = 30_000;

/**
 * Follows a tab's visibility. `visibilityChanged` returns true when the tab
 * becomes visible after at least `afterMs` hidden: time to refresh.
 */
export function createReturnTracker(afterMs = RETURN_REFRESH_AFTER_MS) {
  let hiddenAt: number | null = null;
  return {
    visibilityChanged(state: DocumentVisibilityState, now: number): boolean {
      if (state === "hidden") {
        hiddenAt = now;
        return false;
      }
      const due = hiddenAt !== null && now - hiddenAt >= afterMs;
      hiddenAt = null;
      return due;
    },
  };
}
