import { useEffect, useState, type RefObject } from "react";

/** How far past the visible area still counts as near: one screen. */
const NEAR_MARGIN = "100% 0px";

type Watcher = (near: boolean) => void;

/** The watchers of each observed row (a row can hold more than one). */
const watchers = new WeakMap<Element, Set<Watcher>>();
/** One observer per scroller, shared by every row in it. */
const observers = new WeakMap<Element, IntersectionObserver>();

function observerFor(scroller: Element) {
  let observer = observers.get(scroller);
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          watchers.get(target)?.forEach((watch) => watch(isIntersecting));
        }
      },
      // The margin only grows the root's own box, so the root has to be the
      // element that scrolls, not the window.
      { root: scroller, rootMargin: NEAR_MARGIN },
    );
    observers.set(scroller, observer);
  }
  return observer;
}

/**
 * Whether the list row or grid card around `ref` is within a screen of the
 * visible area. True until it's known to be far, so what depends on it is
 * there from the first paint (and always, outside a list or a scroller).
 *
 * It watches the list item, not `ref`: rows have `content-visibility: auto`,
 * and nothing inside a skipped row counts as intersecting.
 */
export function useNearScreen(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(true);
  useEffect(() => {
    const item = ref.current?.closest('[role="listitem"], li');
    const scroller = item?.closest("main");
    if (!item || !scroller) return;
    const observer = observerFor(scroller);
    const watching = watchers.get(item) ?? new Set<Watcher>();
    watchers.set(item, watching);
    watching.add(setNear);
    // Observing again reports the row's position to a watcher that joins late.
    observer.unobserve(item);
    observer.observe(item);
    return () => {
      watching.delete(setNear);
      if (watching.size === 0) observer.unobserve(item);
    };
  }, [ref]);
  return near;
}
