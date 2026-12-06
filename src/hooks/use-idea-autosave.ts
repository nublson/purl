"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { setIdeaPageFolderId } from "@/lib/idea-page-folder";
import { useCurrentUser } from "@/hooks/use-current-user";
import { createIdeaSaver, type AutosaveStatus, type IdeaSaver } from "@/lib/idea-saver";
import type { IdeaEdit } from "@/lib/ideas-shared";

export type { AutosaveStatus };

type Options = {
  ideaId: string | null;
  /** A new idea's draft nonce (see `IdeaSaverOptions.clientId`); null for a saved idea. */
  clientId: string | null;
  /** A new idea's folder (see `IdeaSaverOptions.folderId`); null otherwise. */
  folderId?: string | null;
  /** Server `updatedAt` the editor opened with; null for a new idea. */
  initialUpdatedAt: number | null;
  onCreated(id: string, title: string | null): void;
};

/**
 * One instance serves one idea. The only `ideaId` change it follows is
 * null -> the id it created itself; the page shell is keyed by idea id.
 */
export function useIdeaAutosave({
  ideaId,
  clientId,
  folderId = null,
  initialUpdatedAt,
  onCreated,
}: Options): {
  schedule(edit: IdeaEdit): void;
  flush(): Promise<void>;
  /** Unsaved text on this device (debouncing, in flight or failed). */
  hasUnsaved(): boolean;
  /** The server `updatedAt` this device last saw. */
  baseUpdatedAt(): number | null;
  /** Take the server's newer copy as the base (refresh on return). */
  adopt(edit: IdeaEdit, updatedAt: number): void;
  status: AutosaveStatus;
} {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const ownerId = useCurrentUser().user?.id ?? "";
  const saverRef = useRef<IdeaSaver | null>(null);
  // An edit made before the saver exists (a child's mount effect runs
  // first: the title taking what was typed into the held keyboard field),
  // replayed by each saver created until the next edit. Not dropped on
  // replay: StrictMode disposes the first saver at once, and a new idea's
  // repeated create is the same idea (`clientId`).
  const early = useRef<IdeaEdit | null>(null);
  const onCreatedRef = useRef(onCreated);
  const initial = useRef({ ideaId, clientId, folderId, initialUpdatedAt, ownerId });

  useEffect(() => {
    onCreatedRef.current = onCreated;
  }, [onCreated]);

  useEffect(() => {
    const saver = createIdeaSaver({
      ownerId: initial.current.ownerId,
      ideaId: initial.current.ideaId,
      clientId: initial.current.clientId,
      folderId: initial.current.folderId,
      // Created unfiled after all: the header's folder menu shows Home.
      onFolderDropped: () => setIdeaPageFolderId(null),
      baseUpdatedAt: initial.current.initialUpdatedAt,
      onCreated: (id, title) => onCreatedRef.current(id, title),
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
    if (early.current) saver.schedule(early.current);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") saver.flushOnHide();
    };
    const onPageHide = () => saver.flushOnHide();
    // Back online after a failed save: retry now, not on the next edit.
    const onOnline = () => void saver.flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
      saver.dispose();
      saverRef.current = null;
    };
  }, []);

  const schedule = useCallback((edit: IdeaEdit) => {
    if (saverRef.current) {
      early.current = null;
      saverRef.current.schedule(edit);
    } else early.current = edit;
  }, []);
  const flush = useCallback(async () => {
    await saverRef.current?.flush();
  }, []);

  const hasUnsaved = useCallback(
    () => saverRef.current?.hasUnsaved() ?? false,
    [],
  );
  const baseUpdatedAt = useCallback(
    () => saverRef.current?.baseUpdatedAt() ?? initial.current.initialUpdatedAt,
    [],
  );
  const adopt = useCallback((edit: IdeaEdit, updatedAt: number) => {
    saverRef.current?.adopt(edit, updatedAt);
  }, []);

  return { schedule, flush, hasUnsaved, baseUpdatedAt, adopt, status };
}
