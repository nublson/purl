"use client";

import { RETURN_REFRESH_AFTER_MS } from "@/lib/return-refresh";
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
    let hiddenAt: number | null = null;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= RETURN_REFRESH_AFTER_MS) {
        onReturnRef.current();
      }
      hiddenAt = null;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);
}
