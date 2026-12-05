"use client";

import {
  loadMentionLink,
  peekMentionLink,
  subscribeMentionLinks,
  type MentionLinkEntry,
} from "@/lib/idea-mention-link-cache";
import { useEffect, useSyncExternalStore } from "react";

/**
 * The link an idea chip points at: the link, `null` when it's gone,
 * `"error"` when the lookup failed, `undefined` while loading. A link the
 * cache doesn't have is fetched once (`GET /api/links/<id>`).
 */
export function useMentionLink(id: string | null): MentionLinkEntry | undefined {
  const entry = useSyncExternalStore(
    subscribeMentionLinks,
    () => (id ? peekMentionLink(id) : undefined),
    () => undefined,
  );
  useEffect(() => {
    if (id) loadMentionLink(id);
  }, [id]);
  return entry;
}
