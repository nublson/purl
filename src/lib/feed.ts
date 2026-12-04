import "server-only";

import { deleteIdeasForUser, listIdeasPage, moveIdeasToFolder } from "@/lib/ideas";
import {
  deleteLinksForUser,
  listLinksForUser,
  mapRowToLink,
  MAX_LINK_SEARCH_RESULTS,
  moveLinksToFolder,
  searchLinksForUser,
} from "@/lib/links";
import type { MoveLinksResult } from "@/lib/bulk-links";
import prisma from "@/lib/prisma";
import { feedItemId, feedSortAt, type FeedItem } from "@/utils/feed";

export type FeedPageOptions = {
  /**
   * Whether ideas join the feed: `ideasEnabledFor(userId)`. When false the
   * ideas query never runs and the feed is links only.
   */
  includeIdeas: boolean;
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
  const { includeIdeas, limit, cursor = null, folderId, query } = opts;
  const [linkPage, ideas] = await Promise.all([
    listLinksForUser(userId, {
      limit: limit + 1,
      cursor,
      contentType: null,
      folderId,
      query,
    }),
    includeIdeas
      ? listIdeasPage(userId, { limit: limit + 1, cursor, folderId, query })
      : [],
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

/** `includeIdeas` is `ideasEnabledFor(userId)`: false tries every id as a link only. */
export type FeedBulkOptions = { includeIdeas: boolean };

/**
 * Bulk writes for the app's selection bar, which selects links and ideas
 * alike. Ids found among the user's links go through the links-only
 * `moveLinksToFolder` / `deleteLinksForUser` (which v1 and MCP keep using
 * directly, so they never touch ideas); only the rest are tried as ideas,
 * and only with `includeIdeas`.
 */
export async function moveFeedItemsToFolder(
  userId: string,
  ids: string[],
  folderId: string | null,
  { includeIdeas }: FeedBulkOptions,
): Promise<MoveLinksResult> {
  // Throws FolderNotFoundError before anything is written.
  const links = await moveLinksToFolder(userId, ids, folderId);
  if (!includeIdeas || links.notFound.length === 0) return links;
  const ideas = await moveIdeasToFolder(userId, links.notFound, folderId);
  const ideaIds = new Set(ideas.map((idea) => idea.id));
  const movedById = new Map(
    [...links.moved, ...ideas].map((entry) => [entry.id, entry]),
  );
  return {
    // Request order, as for links alone.
    moved: ids.flatMap((id) => {
      const entry = movedById.get(id);
      return entry ? [entry] : [];
    }),
    notFound: links.notFound.filter((id) => !ideaIds.has(id)),
  };
}

export async function deleteFeedItemsForUser(
  userId: string,
  ids: string[],
  { includeIdeas }: FeedBulkOptions,
): Promise<number> {
  if (!includeIdeas) return deleteLinksForUser(userId, ids);
  const linkRows = await prisma.link.findMany({
    where: { id: { in: ids }, userId },
    select: { id: true },
  });
  const linkIds = new Set(linkRows.map((row) => row.id));
  const [links, ideas] = await Promise.all([
    linkIds.size > 0 ? deleteLinksForUser(userId, [...linkIds]) : 0,
    deleteIdeasForUser(
      userId,
      ids.filter((id) => !linkIds.has(id)),
    ),
  ]);
  return links + ideas;
}

/**
 * The folder page's "Add to" search: links and ideas outside `notInFolderId`
 * matching `query`, newest first, up to `limit`. Each source supplies its own
 * top `limit`, so the merged top `limit` is exact.
 */
export async function searchFeedNotInFolder(
  userId: string,
  opts: {
    query: string;
    notInFolderId: string;
    limit: number;
    /** `ideasEnabledFor(userId)`; false searches links only (no ideas query). */
    includeIdeas: boolean;
  },
): Promise<{ items: FeedItem[]; hasMore: boolean }> {
  const { includeIdeas, ...search } = opts;
  const limit = Math.min(Math.max(Math.trunc(search.limit), 1), MAX_LINK_SEARCH_RESULTS);
  // Also checks the folder is the user's (FolderNotFoundError).
  const linkPage = await searchLinksForUser(userId, { ...search, limit });
  const ideas = includeIdeas
    ? await listIdeasPage(userId, {
        limit: limit + 1,
        notInFolderId: search.notInFolderId,
        query: search.query,
      })
    : [];
  const merged: FeedItem[] = [
    ...linkPage.links.map((link) => ({ kind: "link" as const, link })),
    ...ideas.map((idea) => ({ kind: "idea" as const, idea })),
  ].sort(compareFeed);
  return {
    items: merged.slice(0, limit),
    hasMore: linkPage.hasMore || ideas.length > limit || merged.length > limit,
  };
}
