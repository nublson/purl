import type { ContentType } from "@/generated/prisma/enums";
import { createDateGroupLabeler } from "./formatter";
import { isValidTimeZone } from "./time-zone";

export type Link = {
  id: string;
  favicon: string;
  title: string;
  description: string | null;
  thumbnail: string | null;
  url: string;
  domain: string;
  contentType: ContentType;
  createdAt: Date;
  folderId: string | null;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  frameable: boolean | null;
  embed: boolean;
  /** An uploaded file (derived from `fileKey`, which is never sent to clients). */
  upload: boolean;
};

export type LinkGroup = {
  label: string;
  links: Link[];
};

export function groupLinksByDate(
  links: Link[],
  options: { now?: Date; timeZone: string },
): LinkGroup[] {
  const now = options.now ?? new Date();
  // Grouping must never throw on a bad zone (e.g. a stale/tampered cookie).
  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : "UTC";
  const getLabel = createDateGroupLabeler(now, timeZone);
  const sorted = [...links].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
  const byLabel = new Map<string, Link[]>();
  for (const link of sorted) {
    const label = getLabel(link.createdAt);
    const bucket = byLabel.get(label) ?? [];
    bucket.push(link);
    byLabel.set(label, bucket);
  }
  return [...byLabel.entries()].map(([label, links]) => ({ label, links }));
}

type JsonLink = Omit<Link, "createdAt"> & {
  createdAt: string | Date;
};

/** Restores `createdAt` Dates on links parsed from a JSON API response. */
export function parseJsonLinks(links: JsonLink[]): Link[] {
  return links.map((link) => ({
    ...link,
    createdAt: new Date(link.createdAt),
  }));
}
