import type { IdeaCover } from "@/lib/ideas-shared";
import { createDateGroupLabeler } from "./formatter";
import type { Link } from "./links";
import { isValidTimeZone } from "./time-zone";

export type IdeaItem = {
  id: string;
  title: string | null;
  snippet: string;
  /** The card's image: the idea's first block, when it's an image. */
  cover: IdeaCover | null;
  folderId: string | null;
  updatedAt: Date;
};

export type FeedItem =
  | { kind: "link"; link: Link }
  | { kind: "idea"; idea: IdeaItem };

export type FeedGroup = {
  label: string;
  items: FeedItem[];
};

export function feedItemId(item: FeedItem): string {
  return item.kind === "link" ? item.link.id : item.idea.id;
}

/** What copy calls the item: "link" or "idea" (see `ItemNoun`). */
export function feedItemNoun(item: FeedItem): "link" | "idea" {
  return item.kind;
}

/** Links sort by when they were saved, ideas by when they were last edited. */
export function feedSortAt(item: FeedItem): Date {
  return item.kind === "link" ? item.link.createdAt : item.idea.updatedAt;
}

function feedKey(item: FeedItem): string {
  return `${item.kind}:${feedItemId(item)}`;
}

export function groupFeedByDate(
  items: FeedItem[],
  options: { now?: Date; timeZone: string },
): FeedGroup[] {
  const now = options.now ?? new Date();
  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : "UTC";
  const getLabel = createDateGroupLabeler(now, timeZone);
  const sorted = [...items].sort((a, b) => {
    const diff = feedSortAt(b).getTime() - feedSortAt(a).getTime();
    if (diff !== 0) return diff;
    const ia = feedItemId(a);
    const ib = feedItemId(b);
    return ia < ib ? 1 : ia > ib ? -1 : 0;
  });
  const byLabel = new Map<string, FeedItem[]>();
  for (const item of sorted) {
    const label = getLabel(feedSortAt(item));
    const bucket = byLabel.get(label) ?? [];
    bucket.push(item);
    byLabel.set(label, bucket);
  }
  return [...byLabel.entries()].map(([label, items]) => ({ label, items }));
}

/**
 * Appends `next` groups (an older page) to `current`, merging same-label
 * groups and dropping items already present (by `kind:id`, first copy wins).
 */
export function mergeFeedGroups(
  current: FeedGroup[],
  next: FeedGroup[],
): FeedGroup[] {
  const seen = new Set<string>();
  const byLabel = new Map<string, FeedItem[]>();
  for (const group of [...current, ...next]) {
    const bucket = byLabel.get(group.label) ?? [];
    for (const item of group.items) {
      const key = feedKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      bucket.push(item);
    }
    byLabel.set(group.label, bucket);
  }
  return [...byLabel.entries()]
    .map(([label, items]) => ({ label, items }))
    .filter((group) => group.items.length > 0);
}

export function countFeedItems(groups: FeedGroup[]): number {
  return groups.reduce((sum, group) => sum + group.items.length, 0);
}

/** Link items only, in display order. */
export function feedLinks(groups: FeedGroup[]): Link[] {
  const links: Link[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      if (item.kind === "link") links.push(item.link);
    }
  }
  return links;
}

type JsonFeedItem =
  | { kind: "link"; link: Omit<Link, "createdAt"> & { createdAt: string | Date } }
  | {
      kind: "idea";
      idea: Omit<IdeaItem, "updatedAt"> & { updatedAt: string | Date };
    };

/** Restores `createdAt` / `updatedAt` Dates on groups parsed from JSON. */
export function parseJsonFeedGroups(groups: unknown): FeedGroup[] {
  return (groups as { label: string; items: JsonFeedItem[] }[]).map(
    (group) => ({
      label: group.label,
      items: group.items.map((item): FeedItem =>
        item.kind === "link"
          ? {
              kind: "link",
              link: { ...item.link, createdAt: new Date(item.link.createdAt) },
            }
          : {
              kind: "idea",
              idea: { ...item.idea, updatedAt: new Date(item.idea.updatedAt) },
            },
      ),
    }),
  );
}
