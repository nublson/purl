// The scroll rule for the bottom bar's compact state: turns scroll samples
// into how far the bar has collapsed, from 0 (full) to 1 (the "Search" pill).
// Pure and React-free; the hook that feeds it lives in
// src/hooks/use-compact-bar.ts.
// Spec: docs/superpowers/specs/2026-12-12-bottom-bar-shrink-on-scroll-design.md
//
// Like Safari's toolbar on iOS: the bar follows the list both ways (`distance`
// px of scroll takes it all the way), so a slow scroll down shrinks it slowly
// and a slow scroll up brings it back just as slowly. A scroll that stops
// part way settles on the nearer end (`settledProgress`), and the ends of the
// list (`atRest`) always show it full.

export const COMPACT_RULES = { top: 64, end: 8, distance: 64 } as const;

/** How long the bar takes to settle (a part-way stop, or an end of the list). */
export const BAR_SETTLE_MS = 280;

export type CompactState = { last: number; progress: number };

export const INITIAL_COMPACT: CompactState = { last: 0, progress: 0 };

/** `hasMore`: another page follows, so `max` isn't the list's real end yet. */
type Sample = { top: number; max: number; hasMore?: boolean };

/**
 * Where the bar is always full, however the list got there: near the top,
 * near the end, or a list that can't scroll. Reaching one is a jump, not a
 * tracked move, so the hook animates it. The end of what's loaded doesn't
 * count while there's more to load: the bar would expand there, then shrink
 * again as the next page moved the end away.
 */
export function atRest({ top, max, hasMore = false }: Sample): boolean {
  return (
    max <= 0 ||
    top <= COMPACT_RULES.top ||
    (!hasMore && top >= max - COMPACT_RULES.end)
  );
}

/**
 * `top` is `scrollTop`, `max` is `scrollHeight - clientHeight`. `top` is
 * clamped to `[0, max]` so rubber-banding past the ends never moves the bar.
 *
 * Outside `atRest`, progress follows the scroll 1:1 in both directions:
 * down collapses it, up expands it, `distance` px for the whole way.
 */
export function nextCompact(state: CompactState, sample: Sample): CompactState {
  const max = Math.max(sample.max, 0);
  const top = Math.min(Math.max(sample.top, 0), max);

  let progress = state.progress;
  if (atRest({ top, max, hasMore: sample.hasMore })) {
    progress = 0;
  } else {
    // Only the part of the move past the top zone counts.
    const moved = top - Math.max(state.last, COMPACT_RULES.top);
    progress = Math.min(1, Math.max(0, progress + moved / COMPACT_RULES.distance));
  }

  return { last: top, progress };
}

/** Where a collapse that stopped part way comes to rest: the nearer end. */
export function settledProgress(progress: number): 0 | 1 {
  return progress >= 0.5 ? 1 : 0;
}
