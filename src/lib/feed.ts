import "server-only";

import { listIdeasPage } from "@/lib/ideas";
import { listLinksForUser, mapRowToLink } from "@/lib/links";
import { feedItemId, feedSortAt, type FeedItem } from "@/utils/feed";

export type FeedPageOptions = {
  limit: number;
  cursor?: string | null;
  folderId?: string;
  query?: string;
};

function compareFeed(a: FeedItem, b: FeedItem): number {
  const diff = feedSortAt(b).getTime() - feedSortAt(a).getTime();
  if (diff !== 0) return diff;
  const ia = feedItemId(a);
  const ib = feedItemId(b);
  return ia < ib ? 1 : ia > ib ? -1 : 0;
}

/**
 * One page of links and ideas together, newest first (links by `createdAt`,
 * ideas by `updatedAt`). Each source is asked for `limit + 1` past the shared
 * cursor `<ISO sortAt>_<id>`; the merged page keeps `limit`, and the cursor
 * is the last kept item's key when anything was left over.
 */
export async function getFeedPage(
  userId: string,
  opts: FeedPageOptions,
): Promise<{ items: FeedItem[]; nextCursor: string | null }> {
  const { limit, cursor = null, folderId, query } = opts;
  const [linkPage, ideas] = await Promise.all([
    listLinksForUser(userId, {
      limit: limit + 1,
      cursor,
      contentType: null,
      folderId,
      query,
    }),
    listIdeasPage(userId, { limit: limit + 1, cursor, folderId, query }),
  ]);
  const merged: FeedItem[] = [
    ...linkPage.links.map((row) => ({
      kind: "link" as const,
      link: mapRowToLink(row),
    })),
    ...ideas.map((idea) => ({ kind: "idea" as const, idea })),
  ].sort(compareFeed);
  const items = merged.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor =
    merged.length > limit && last
      ? `${feedSortAt(last).toISOString()}_${feedItemId(last)}`
      : null;
  return { items, nextCursor };
}
