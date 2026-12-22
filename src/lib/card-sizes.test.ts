import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Stands in for the browser's: records what's observed, delivers on demand. */
class FakeResizeObserver {
  static last: FakeResizeObserver;
  observed: Element[] = [];
  unobserved: Element[] = [];
  constructor(private callback: (entries: unknown[]) => void) {
    FakeResizeObserver.last = this;
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  unobserve(element: Element) {
    this.unobserved.push(element);
  }
  deliver(...sizes: [Element, number][]) {
    this.callback(
      sizes.map(([target, blockSize]) => ({
        target,
        borderBoxSize: [{ blockSize, inlineSize: 180 }],
      })),
    );
  }
}

const element = () => ({}) as Element;
const watcher = () => ({ onResize: vi.fn(), onSettled: vi.fn() });

describe("watchCardSize", () => {
  let watchCardSize: typeof import("./card-sizes").watchCardSize;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    ({ watchCardSize } = await import("./card-sizes"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reports the exact height once it has held for 300ms", () => {
    const [card, seen] = [element(), watcher()];
    watchCardSize(card, seen);
    FakeResizeObserver.last.deliver([card, 201.25]);
    expect(seen.onResize).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(299);
    expect(seen.onSettled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(seen.onSettled.mock.calls).toEqual([[201.25]]);
  });

  it("starts the wait again when the size changes", () => {
    const [card, seen] = [element(), watcher()];
    watchCardSize(card, seen);
    FakeResizeObserver.last.deliver([card, 200]);
    vi.advanceTimersByTime(200);
    FakeResizeObserver.last.deliver([card, 240]);
    vi.advanceTimersByTime(299);
    expect(seen.onSettled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(seen.onSettled.mock.calls).toEqual([[240]]);
  });

  it("settles cards resized together in one task", () => {
    const [a, b, seenA, seenB] = [element(), element(), watcher(), watcher()];
    watchCardSize(a, seenA);
    watchCardSize(b, seenB);
    FakeResizeObserver.last.deliver([a, 200], [b, 300]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersToNextTimer();
    expect(seenA.onSettled).toHaveBeenCalledWith(200);
    expect(seenB.onSettled).toHaveBeenCalledWith(300);
  });

  it("goes quiet once stopped, even mid-wait", () => {
    const [card, seen] = [element(), watcher()];
    const stop = watchCardSize(card, seen);
    FakeResizeObserver.last.deliver([card, 200]);
    stop();
    FakeResizeObserver.last.deliver([card, 220]);
    vi.advanceTimersByTime(1000);
    expect(seen.onResize).toHaveBeenCalledTimes(1);
    expect(seen.onSettled).not.toHaveBeenCalled();
    expect(FakeResizeObserver.last.unobserved).toEqual([card]);
  });

  it("observes again when watched again, so an unchanged size is reported", () => {
    const card = element();
    watchCardSize(card, watcher())();
    watchCardSize(card, watcher());
    expect(FakeResizeObserver.last.observed).toEqual([card, card]);
  });
});
