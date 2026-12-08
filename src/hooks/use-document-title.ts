"use client";

import { useLayoutEffect } from "react";

/**
 * Keeps the tab title at `title` while mounted (null leaves it to the
 * route's metadata). Setting `document.title` once isn't enough: Next
 * remounts the route's metadata `<title>` whenever the router re-renders
 * the head (a refresh, or a dev HMR refresh when any page compiles), and
 * React puts the new element first in `<head>`, so the metadata's title
 * (a new idea's "New idea") would win again. Any change to `<head>` puts
 * this one back. A layout effect, so a page that unmounts stops before the
 * next route's title lands.
 */
export function useDocumentTitle(title: string | null): void {
  useLayoutEffect(() => {
    if (title === null) return;
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [title]);
}
