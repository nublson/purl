// The scroll rule for the bottom bar's compact state: turns scroll samples
// into how far the bar has collapsed, from 0 (full) to 1 (the "Search" pill).
// Pure and React-free; the hook that feeds it lives in
// src/hooks/use-compact-bar.ts.
// Spec: docs/superpowers/specs/2026-12-12-bottom-bar-shrink-on-scroll-design.md
//
// Like Safari's toolbar on iOS: scrolling down collapses the bar in step with
// the list (`distance` px of scroll takes it all the way), so a slow scroll
// shrinks it slowly. Scrolling back up brings it back in one animated move,
// and a scroll that stops part way settles on the nearer end
// (`settledProgress`).

export const COMPACT_RULES = { top: 64, end: 8, up: 8, distance: 64 } as const;

/** How long the bar takes to settle (expand, or finish a part-way collapse). */
export const BAR_SETTLE_MS = 280;

export type CompactState = { last: number; travel: number; progress: number };

export const INITIAL_COMPACT: CompactState = { last: 0, travel: 0, progress: 0 };

/**
 * `top` is `scrollTop`, `max` is `scrollHeight - clientHeight`. `top` is
 * clamped to `[0, max]` so rubber-banding past the ends never moves the bar.
 * `travel` is the signed distance since the last change of direction.
 *
 * Progress rises with downward scroll past `top` (tracked, frame by frame)
 * and only ever drops to 0 (animated): after `up` px of upward travel, near
 * the top, near the end, or when the list can't scroll.
 */
export function nextCompact(
  state: CompactState,
  sample: { top: number; max: number },
): CompactState {
  const max = Math.max(0, sample.max);
  const top = Math.min(Math.max(sample.top, 0), max);
  const dy = top - state.last;

  const turned = dy !== 0 && state.travel !== 0 && Math.sign(dy) !== Math.sign(state.travel);
  const travel = (turned ? 0 : state.travel) + dy;

  let progress = state.progress;
  if (max <= 0 || top <= COMPACT_RULES.top || top >= max - COMPACT_RULES.end) {
    progress = 0;
  } else if (dy > 0) {
    // Only the part of the move past the top zone counts.
    const moved = top - Math.max(state.last, COMPACT_RULES.top);
    progress = Math.min(1, progress + moved / COMPACT_RULES.distance);
  } else if (travel <= -COMPACT_RULES.up) {
    progress = 0;
  }

  return { last: top, travel, progress };
}

/** Where a collapse that stopped part way comes to rest: the nearer end. */
export function settledProgress(progress: number): 0 | 1 {
  return progress >= 0.5 ? 1 : 0;
}
