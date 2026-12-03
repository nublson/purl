"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { createIdeaSaver, type AutosaveStatus, type IdeaSaver } from "@/lib/idea-saver";
import type { IdeaDoc } from "@/lib/ideas-shared";

export type { AutosaveStatus };

type Options = {
  ideaId: string | null;
  /** Server `updatedAt` the editor opened with; null for a new idea. */
  initialUpdatedAt: number | null;
  onCreated(id: string): void;
};

/**
 * One instance serves one idea. The only `ideaId` change it follows is
 * null -> the id it created itself; the page shell is keyed by idea id.
 */
export function useIdeaAutosave({ ideaId, initialUpdatedAt, onCreated }: Options): {
  schedule(content: IdeaDoc): void;
  flush(): Promise<void>;
  status: AutosaveStatus;
} {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const saverRef = useRef<IdeaSaver | null>(null);
  const onCreatedRef = useRef(onCreated);
  const initial = useRef({ ideaId, initialUpdatedAt });

  useEffect(() => {
    onCreatedRef.current = onCreated;
  }, [onCreated]);

  useEffect(() => {
    const saver = createIdeaSaver({
      ideaId: initial.current.ideaId,
      baseUpdatedAt: initial.current.initialUpdatedAt,
      onCreated: (id) => onCreatedRef.current(id),
      onStatus: (s, message) => {
        setStatus(s);
        if (message) toast.error(message);
      },
      fetch: (...args) => fetch(...args),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      storage: localStorage,
    });
    saverRef.current = saver;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") saver.flushOnHide();
    };
    const onPageHide = () => saver.flushOnHide();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      saver.dispose();
      saverRef.current = null;
    };
  }, []);

  const schedule = useCallback((content: IdeaDoc) => {
    saverRef.current?.schedule(content);
  }, []);
  const flush = useCallback(async () => {
    await saverRef.current?.flush();
  }, []);

  return { schedule, flush, status };
}
