"use client";

import { useSyncExternalStore } from "react";

/**
 * The folder the idea on screen is filed in (`/ideas/<id>`), or the one a
 * new idea will be filed in (`/ideas/new?folder=<id>`); null when unfiled
 * or off an idea page. The header's folder menu trigger reads it there,
 * since the header sits outside the page (no `CurrentFolderProvider`
 * reaches it, and wrapping the idea page in one would file the links
 * pasted into an idea into its folder: `saveLink` reads `useCurrentFolder`).
 * A store outside React, like `linkSelection`; the idea page sets it while
 * mounted.
 */
let current: string | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => current;
const serverSnapshot = () => null;

export function setIdeaPageFolderId(folderId: string | null): void {
  if (current === folderId) return;
  current = folderId;
  for (const listener of listeners) listener();
}

export function useIdeaPageFolderId(): string | null {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
