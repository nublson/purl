"use client";

import { useSyncExternalStore } from "react";

/** How often the shared clock checks whether the minute changed. */
const TICK_MS = 15_000;
const MINUTE_MS = 60_000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const notify of listeners) notify();
  }, TICK_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** The time, to the minute: stable between reads within a minute. */
function currentMinute() {
  return Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
}

/**
 * Now, in epoch ms rounded down to the minute, re-rendering when the minute
 * changes: one clock for every "edited 2h ago" on the page. The server and
 * the client can straddle a minute, so text drawn from it takes
 * `suppressHydrationWarning`.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, currentMinute, currentMinute);
}
