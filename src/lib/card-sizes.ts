/** How long a card's size must hold before it counts as its height. */
export const CARD_SETTLE_MS = 300;

type CardSizeWatcher = {
  /** The size changed (or was first read): the last height no longer holds. */
  onResize: () => void;
  /** The size has held for `CARD_SETTLE_MS`: its exact height. */
  onSettled: (height: number) => void;
};

const watchers = new Map<Element, CardSizeWatcher>();
/** Sizes still to settle: the height, and when it will have held. */
const pending = new Map<Element, { height: number; due: number }>();
let timer: ReturnType<typeof setTimeout> | undefined;
// Made on first use: the server imports this file too.
let observer: ResizeObserver | null = null;

/** One timer for every card, so cards that settle together render together. */
function schedule() {
  clearTimeout(timer);
  timer = undefined;
  if (pending.size === 0) return;
  let next = Infinity;
  for (const { due } of pending.values()) next = Math.min(next, due);
  timer = setTimeout(settle, Math.max(0, next - Date.now()));
}

function settle() {
  const now = Date.now();
  for (const [element, { height, due }] of [...pending]) {
    if (due > now) continue;
    pending.delete(element);
    watchers.get(element)?.onSettled(height);
  }
  schedule();
}

function onEntries(entries: ResizeObserverEntry[]) {
  const due = Date.now() + CARD_SETTLE_MS;
  for (const { target, borderBoxSize } of entries) {
    const watcher = watchers.get(target);
    if (!watcher) continue;
    // Not `offsetHeight`: it rounds, and a card a fraction off its real
    // height makes the masonry place every card again.
    pending.set(target, { height: borderBoxSize[0].blockSize, due });
    watcher.onResize();
  }
  schedule();
}

/**
 * Watches one card's size. Watching starts by reporting the size it has, so
 * stopping and watching again measures a card whose size didn't change.
 */
export function watchCardSize(element: Element, watcher: CardSizeWatcher): () => void {
  observer ??= new ResizeObserver(onEntries);
  watchers.set(element, watcher);
  observer.observe(element);
  return () => {
    watchers.delete(element);
    pending.delete(element);
    observer?.unobserve(element);
  };
}
