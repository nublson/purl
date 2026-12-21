import { describe, expect, it } from "vitest";
import {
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

  it("a little upward scroll holds it where it is", () => {
    const [s] = run({ last: 500, travel: 10, progress: 0.6 }, [496]);
    expect(s.progress).toBe(0.6);
  });

  it("8px of upward travel brings it all the way back", () => {
    const states = run({ last: 500, travel: 0, progress: 1 }, [496, 492]);
    expect(states.map((s) => s.progress)).toEqual([1, 0]);
  });

  it("scrolling down again after a small upward move carries on from there", () => {
    const states = run({ last: 500, travel: 20, progress: 0.5 }, [496, 496 + D / 4]);
    expect(states.map((s) => s.progress)).toEqual([0.5, 0.75]);
  });

  it("near the top is always full", () => {
    const [s] = run({ last: 30, travel: 0, progress: 1 }, [60]);
    expect(s.progress).toBe(0);
  });

  it("the end of the list is full", () => {
    const [s] = run({ last: 1900, travel: 0, progress: 1 }, [1995]);
    expect(s.progress).toBe(0);
  });

  it("max <= 0 is full", () => {
    const [s] = run({ last: 0, travel: 0, progress: 1 }, [300], 0);
    expect(s.progress).toBe(0);
  });

  it("clamps overscroll", () => {
    const states = run({ ...INITIAL_COMPACT }, [-40, 0]);
    expect(states.map((s) => [s.travel, s.progress])).toEqual([
      [0, 0],
      [0, 0],
    ]);
    const [end] = run({ last: 2000, travel: 0, progress: 1 }, [2060]);
    expect(end.progress).toBe(0);
    expect(end.last).toBe(2000);
  });
});

describe("settledProgress", () => {
  it("settles on the nearer end", () => {
    expect([0.1, 0.49, 0.5, 0.9].map(settledProgress)).toEqual([0, 0, 1, 1]);
  });
});
