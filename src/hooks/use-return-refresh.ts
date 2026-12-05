"use client";

import { createReturnTracker } from "@/lib/return-refresh";
import { useEffect, useRef } from "react";

/**
 * Calls `onReturn` when the tab becomes visible again after at least
 * `RETURN_REFRESH_AFTER_MS` hidden (an installed app resumed on iOS may
 * have missed changes made elsewhere meanwhile).
 */
export function useReturnRefresh(onReturn: () => void): void {
  const onReturnRef = useRef(onReturn);
  useEffect(() => {
    onReturnRef.current = onReturn;
  });

  useEffect(() => {
    const tracker = createReturnTracker();
    const onVisibilityChange = () => {
      if (tracker.visibilityChanged(document.visibilityState, Date.now())) {
        onReturnRef.current();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);
}
