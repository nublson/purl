"use client";

import { draggingFiles } from "@/lib/drop-classify";
import { useEffect } from "react";

/**
 * A file dropped where nothing takes it would make the browser open it,
 * leaving the app. While mounted, every file drag is allowed to drop
 * (`dragover`) and any file drop nothing handled (no `preventDefault` by the
 * time it reaches the window, e.g. outside the idea editor) is cancelled.
 * Same pattern as the Settings Import tab's guard.
 */
export function useStrayFileDropGuard(): void {
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (draggingFiles(event.dataTransfer)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      if (event.defaultPrevented) return;
      if (draggingFiles(event.dataTransfer)) event.preventDefault();
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
}
