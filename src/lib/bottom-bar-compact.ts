// The scroll rule for the bottom bar's compact state: turns scroll samples
// into "compact or full". Pure and React-free; the hook that feeds it lives in
// src/hooks/use-compact-bar.ts.
// Spec: docs/superpowers/specs/2026-12-12-bottom-bar-shrink-on-scroll-design.md

export const COMPACT_RULES = { top: 64, end: 8, down: 24, up: 8 } as const;

export type CompactState = { last: number; travel: number; compact: boolean };

export const INITIAL_COMPACT: CompactState = { last: 0, travel: 0, compact: false };

/**
 * `top` is `scrollTop`, `max` is `scrollHeight - clientHeight`. `top` is
 * clamped to `[0, max]` so rubber-banding past the ends never flips the state.
 * `travel` is the signed distance since the last change of direction.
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

  let compact = state.compact;
  if (max <= 0 || top <= COMPACT_RULES.top || top >= max - COMPACT_RULES.end) {
    compact = false;
  } else if (travel >= COMPACT_RULES.down) {
    compact = true;
  } else if (travel <= -COMPACT_RULES.up) {
    compact = false;
  }

  return { last: top, travel, compact };
}
