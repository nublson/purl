"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  clearDraft,
  draftKey,
  writeDraft,
} from "@/lib/idea-draft";
import { isEmptyIdea, type IdeaDoc } from "@/lib/ideas-shared";

export const AUTOSAVE_DEBOUNCE_MS = 800;
/** Browsers cap a keepalive body at ~64 KB; stay under it. */
const KEEPALIVE_MAX_BYTES = 60_000;
const SAVE_FAILED_MESSAGE = "Couldn't save. Your text is kept on this device.";

export type AutosaveStatus = "idle" | "saving" | "error";

type Options = { ideaId: string | null; onCreated(id: string): void };

export function useIdeaAutosave({ ideaId, onCreated }: Options): {
  schedule(content: IdeaDoc): void;
  flush(): Promise<void>;
  status: AutosaveStatus;
} {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const idRef = useRef<string | null>(ideaId);
  const onCreatedRef = useRef(onCreated);
  const latestRef = useRef<IdeaDoc | null>(null);
  const versionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const keepaliveRef = useRef(false);
  const failedRef = useRef(false);

  useEffect(() => {
    onCreatedRef.current = onCreated;
    if (ideaId) idRef.current = ideaId;
  }, [ideaId, onCreated]);

  const loop = useCallback(async () => {
    while (savedVersionRef.current < versionRef.current) {
      const version = versionRef.current;
      const content = latestRef.current;
      if (!content) return;
      const id = idRef.current;
      // The server refuses an empty new idea: never POST one.
      if (!id && isEmptyIdea(content)) {
        savedVersionRef.current = version;
        continue;
      }
      const body = JSON.stringify({ content });
      const keepalive =
        keepaliveRef.current && new Blob([body]).size < KEEPALIVE_MAX_BYTES;
      try {
        const res = await fetch(id ? `/api/ideas/${id}` : "/api/ideas", {
          method: id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (!id) {
          const data = (await res.json()) as { idea: { id: string } };
          idRef.current = data.idea.id;
          // The text typed while the POST ran must survive under the new key.
          if (version !== versionRef.current && latestRef.current) {
            writeDraft(draftKey(data.idea.id), {
              content: latestRef.current,
              editedAt: Date.now(),
            });
          }
          clearDraft(draftKey("new"));
          onCreatedRef.current(data.idea.id);
        }
        savedVersionRef.current = version;
        failedRef.current = false;
        // Clear only when the answer covers the latest scheduled content.
        if (version === versionRef.current && idRef.current) {
          clearDraft(draftKey(idRef.current));
        }
      } catch {
        setStatus("error");
        if (!failedRef.current) toast.error(SAVE_FAILED_MESSAGE);
        failedRef.current = true;
        return;
      }
    }
    setStatus("idle");
  }, []);

  const drain = useCallback((): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    if (savedVersionRef.current >= versionRef.current) return Promise.resolve();
    setStatus("saving");
    const p = loop().finally(() => {
      inFlightRef.current = null;
      keepaliveRef.current = false;
    });
    inFlightRef.current = p;
    return p;
  }, [loop]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const schedule = useCallback(
    (content: IdeaDoc) => {
      latestRef.current = content;
      versionRef.current += 1;
      const key = draftKey(idRef.current ?? "new");
      // A never-saved idea with no text leaves no draft behind.
      if (!idRef.current && isEmptyIdea(content)) clearDraft(key);
      else writeDraft(key, { content, editedAt: Date.now() });
      clearTimer();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void drain();
      }, AUTOSAVE_DEBOUNCE_MS);
    },
    [clearTimer, drain],
  );

  const flush = useCallback(async () => {
    clearTimer();
    // A request in flight loops until it has sent the latest content.
    await drain();
  }, [clearTimer, drain]);

  useEffect(() => {
    const flushOnHide = () => {
      clearTimer();
      keepaliveRef.current = true;
      void drain();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushOnHide();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flushOnHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flushOnHide);
      flushOnHide();
    };
  }, [clearTimer, drain]);

  return { schedule, flush, status };
}
