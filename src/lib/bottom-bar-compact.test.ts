import { describe, expect, it } from "vitest";
import { INITIAL_COMPACT, nextCompact, type CompactState } from "./bottom-bar-compact";

const MAX = 2000;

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
  it("stays full until 24px of downward travel past 64px", () => {
    const states = run({ ...INITIAL_COMPACT, last: 100 }, [110, 120, 124]);
    expect(states.map((s) => s.compact)).toEqual([false, false, true]);
  });

  it("any 8px of upward travel brings it back", () => {
    const states = run({ last: 500, travel: 0, compact: true }, [496, 492]);
    expect(states.map((s) => s.compact)).toEqual([true, false]);
  });

  it("direction change resets travel", () => {
    const states = run({ ...INITIAL_COMPACT, last: 500 }, [520, 515, 535]);
    expect(states.map((s) => s.compact)).toEqual([false, false, false]);
  });

  it("near the top is always full", () => {
    const [s] = run({ last: 30, travel: 0, compact: true }, [60]);
    expect(s.compact).toBe(false);
  });

  it("the end of the list is full", () => {
    const [s] = run({ last: 1900, travel: 0, compact: true }, [1995]);
    expect(s.compact).toBe(false);
  });

  it("max <= 0 is full", () => {
    const [s] = run({ last: 0, travel: 0, compact: true }, [300], 0);
    expect(s.compact).toBe(false);
  });

  it("clamps overscroll", () => {
    const states = run({ ...INITIAL_COMPACT }, [-40, 0]);
    expect(states.map((s) => [s.travel, s.compact])).toEqual([
      [0, false],
      [0, false],
    ]);
    const [end] = run({ last: 2000, travel: 0, compact: true }, [2060]);
    expect(end.compact).toBe(false);
    expect(end.last).toBe(2000);
  });
});
