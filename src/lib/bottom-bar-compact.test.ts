import { describe, expect, it } from "vitest";
import {
  atRest,
  COMPACT_RULES,
  INITIAL_COMPACT,
  nextCompact,
  settledProgress,
  type CompactState,
} from "./bottom-bar-compact";

const MAX = 2000;
const D = COMPACT_RULES.distance;

function run(start: CompactState, tops: number[], max = MAX): CompactState[] {
  const out: CompactState[] = [];
  let state = start;
  for (const top of tops) {
    state = nextCompact(state, { top, max });
    out.push(state);
  }
  return out;
}

describe("nextCompact", () => {
  it("collapses in step with downward scroll past the top zone", () => {
    const states = run({ ...INITIAL_COMPACT, last: 100 }, [100 + D / 4, 100 + D / 2, 100 + D]);
    expect(states.map((s) => s.progress)).toEqual([0.25, 0.5, 1]);
  });

  it("never goes past fully compact", () => {
    const [s] = run({ ...INITIAL_COMPACT, last: 100 }, [100 + 3 * D]);
    expect(s.progress).toBe(1);
  });

  it("only counts the part of a move past the top zone", () => {
    const [s] = run({ ...INITIAL_COMPACT, last: 0 }, [COMPACT_RULES.top + D / 2]);
    expect(s.progress).toBe(0.5);
  });

  it("expands in step with upward scroll", () => {
    const states = run({ last: 500, progress: 1 }, [500 - D / 4, 500 - D / 2, 500 - D]);
    expect(states.map((s) => s.progress)).toEqual([0.75, 0.5, 0]);
  });

  it("never goes past full", () => {
    const [s] = run({ last: 500, progress: 0.5 }, [500 - 3 * D]);
    expect(s.progress).toBe(0);
  });

  it("turning round part way carries on from there", () => {
    const states = run({ last: 500, progress: 0.5 }, [500 - D / 4, 500]);
    expect(states.map((s) => s.progress)).toEqual([0.25, 0.5]);
  });

  it("near the top is always full", () => {
    const [s] = run({ last: 30, progress: 1 }, [60]);
    expect(s.progress).toBe(0);
  });

  it("the end of the list is full", () => {
    const [s] = run({ last: 1900, progress: 1 }, [1995]);
    expect(s.progress).toBe(0);
  });

  it("the end of what's loaded is not the end while more is on its way", () => {
    let state: CompactState = { last: 1900, progress: 1 };
    state = nextCompact(state, { top: MAX, max: MAX, hasMore: true });
    expect(state.progress).toBe(1);
    // The next page lands (a longer list), and the scroll carries on.
    state = nextCompact(state, { top: MAX + 100, max: 2 * MAX, hasMore: true });
    expect(state.progress).toBe(1);
    // The last page's end is the real one.
    state = nextCompact(state, { top: 2 * MAX, max: 2 * MAX, hasMore: false });
    expect(state.progress).toBe(0);
  });

  it("max <= 0 is full", () => {
    const [s] = run({ last: 0, progress: 1 }, [300], 0);
    expect(s.progress).toBe(0);
  });

  it("clamps overscroll", () => {
    const states = run({ ...INITIAL_COMPACT }, [-40, 0]);
    expect(states.map((s) => [s.last, s.progress])).toEqual([
      [0, 0],
      [0, 0],
    ]);
    const [end] = run({ last: 2000, progress: 1 }, [2060]);
    expect(end.progress).toBe(0);
    expect(end.last).toBe(2000);
  });
});

describe("atRest", () => {
  it("is the top zone, the end zone, and a list that can't scroll", () => {
    expect(atRest({ top: COMPACT_RULES.top, max: MAX })).toBe(true);
    expect(atRest({ top: COMPACT_RULES.top + 1, max: MAX })).toBe(false);
    expect(atRest({ top: MAX - COMPACT_RULES.end, max: MAX })).toBe(true);
    expect(atRest({ top: 300, max: 0 })).toBe(true);
  });

  it("leaves out the end zone, and only that, while there's more to load", () => {
    expect(atRest({ top: MAX, max: MAX, hasMore: true })).toBe(false);
    expect(atRest({ top: COMPACT_RULES.top, max: MAX, hasMore: true })).toBe(true);
    expect(atRest({ top: 0, max: 0, hasMore: true })).toBe(true);
  });
});

describe("settledProgress", () => {
  it("settles on the nearer end", () => {
    expect([0.1, 0.49, 0.5, 0.9].map(settledProgress)).toEqual([0, 0, 1, 1]);
  });
});
