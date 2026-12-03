import { toMentionLink } from "@/lib/idea-mentions";
import type { MentionLink } from "@/lib/ideas-shared";

/**
 * The links idea chips draw, by id, for the page's life: the links an idea
 * loaded with (`primeMentionLinks`), the ones picked in the `@` popup, and
 * any other a chip asked for once with `GET /api/links/<id>`.
 * `null` is a link that's gone (404); `"error"` a lookup that failed
 * otherwise (the chip keeps its label). An external store, so every chip
 * for one id shares one request and re-renders when it lands.
 */
export type MentionLinkEntry = MentionLink | null | "error";

const settled = new Map<string, MentionLinkEntry>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function subscribeMentionLinks(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The entry for `id`; `undefined` while it isn't known or still loading. */
export function peekMentionLink(id: string): MentionLinkEntry | undefined {
  return settled.get(id);
}

/** Records links already in hand (the idea's own, a popup pick). */
export function primeMentionLinks(
  links: readonly MentionLink[],
  { silent = false }: { silent?: boolean } = {},
): void {
  let changed = false;
  for (const link of links) {
    if (settled.get(link.id) !== link) {
      settled.set(link.id, link);
      changed = true;
    }
  }
  if (changed && !silent) notify();
}

/** Fetches `id` once; later calls reuse the answer or the request in flight. */
export function loadMentionLink(id: string): void {
  if (settled.has(id) || inflight.has(id)) return;
  const request = fetch(`/api/links/${encodeURIComponent(id)}`, {
    credentials: "same-origin",
  })
    .then(async (res): Promise<MentionLinkEntry> => {
      if (res.status === 404) return null;
      if (!res.ok) return "error";
      return toMentionLink(await res.json()) ?? "error";
    })
    .catch((): MentionLinkEntry => "error")
    .then((entry) => {
      settled.set(id, entry);
      inflight.delete(id);
      notify();
    });
  inflight.set(id, request);
}
