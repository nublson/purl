import {
  isHttpUrl,
  type MentionAttrs,
  type MentionLink,
} from "@/lib/ideas-shared";

/** Folders the `@` popup lists at most (matching names, or the first ones). */
export const MENTION_MAX_FOLDERS = 5;
/** Links the `@` popup lists at most for a query. */
export const MENTION_MAX_LINKS = 8;
/** Recent links the `@` popup lists for an empty query. */
export const MENTION_RECENT_LINKS = 5;

/** The folder fields a mention needs (a `FolderSummary` fits). */
export type MentionFolder = {
  id: string;
  name: string;
  emoji: string;
  slug: string;
};

export type MentionResult =
  | { kind: "folder"; folder: MentionFolder }
  | { kind: "link"; link: MentionLink };

/**
 * The `@` popup's rows: folders whose name contains the query (in menu
 * order, at most 5), then the links the search endpoint answered (at most 8,
 * or 5 recent ones for an empty query). An empty query lists the first 5
 * folders. Links repeated in the answer are listed once.
 */
export function rankMentionResults(
  query: string,
  folders: readonly MentionFolder[],
  links: readonly MentionLink[],
): MentionResult[] {
  const q = query.trim().toLocaleLowerCase();
  const folderRows: MentionResult[] = folders
    .filter((folder) => !q || folder.name.toLocaleLowerCase().includes(q))
    .slice(0, MENTION_MAX_FOLDERS)
    .map((folder) => ({ kind: "folder", folder }));
  const seen = new Set<string>();
  const linkRows: MentionResult[] = [];
  const maxLinks = q ? MENTION_MAX_LINKS : MENTION_RECENT_LINKS;
  for (const link of links) {
    if (linkRows.length >= maxLinks) break;
    if (seen.has(link.id)) continue;
    seen.add(link.id);
    linkRows.push({ kind: "link", link });
  }
  return [...folderRows, ...linkRows];
}

/** The attributes a chosen popup row inserts. */
export function mentionAttrsFor(result: MentionResult): MentionAttrs {
  if (result.kind === "folder") {
    return {
      kind: "folder",
      id: result.folder.id,
      label: result.folder.name,
      url: null,
    };
  }
  return {
    kind: "link",
    id: result.link.id,
    label: result.link.title || result.link.url,
    url: result.link.url,
  };
}

/**
 * What a chip shows and where a tap goes:
 * - `pending`: a pasted URL still saving (`id: null`), drawn with its URL.
 * - `folder`: the folder's page.
 * - `link`: the URL in a new tab, or the media viewer's deep link
 *   (`/home?pearl=<id>`) for an uploaded image or video.
 * - `unknown`: the id isn't in the lists yet (still loading, or a link not
 *   fetched yet); the caller decides whether that means removed.
 */
export type MentionTarget =
  | { state: "pending"; url: string | null }
  | {
      state: "folder";
      folder: MentionFolder;
      href: string;
    }
  | {
      state: "link";
      link: MentionLink;
      href: string;
      newTab: boolean;
    }
  | { state: "unknown" };

export function mentionHref(
  attrs: MentionAttrs,
  folders: readonly MentionFolder[],
  links: readonly MentionLink[],
): MentionTarget {
  if (attrs.id === null) return { state: "pending", url: attrs.url };
  if (attrs.kind === "folder") {
    const folder = folders.find((f) => f.id === attrs.id);
    if (!folder) return { state: "unknown" };
    return {
      state: "folder",
      folder,
      href: `/folders/${encodeURIComponent(folder.slug)}`,
    };
  }
  const link = links.find((l) => l.id === attrs.id);
  if (!link) return { state: "unknown" };
  if (isPearlMention(link)) {
    return {
      state: "link",
      link,
      href: `/home?pearl=${encodeURIComponent(link.id)}`,
      newTab: false,
    };
  }
  return { state: "link", link, href: link.url, newTab: true };
}

/** An uploaded image or video: it opens in the media viewer, not a tab. */
export function isPearlMention(
  link: Pick<MentionLink, "upload" | "contentType">,
): boolean {
  return link.upload && (link.contentType === "IMAGE" || link.contentType === "VIDEO");
}

/** The `MentionLink` fields of a serialized link (`serializeLink`). */
export function toMentionLink(raw: unknown): MentionLink | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.url !== "string") return null;
  return {
    id: r.id,
    url: r.url,
    title: typeof r.title === "string" ? r.title : "",
    favicon: typeof r.favicon === "string" ? r.favicon : "",
    thumbnail: typeof r.thumbnail === "string" ? r.thumbnail : null,
    contentType: (typeof r.contentType === "string"
      ? r.contentType
      : "WEB") as MentionLink["contentType"],
    upload: r.upload === true,
  };
}

/**
 * A mention read from pasted HTML (`span[data-type="purlMention"]`), or
 * null when it would fail the idea validator: a kind other than link or
 * folder, an empty label, or no id and no http(s) URL. A non-http(s)
 * `data-url` (a `javascript:` one) is dropped. The label falls back to the
 * chip's text without its `@`.
 */
export function mentionAttrsFromHtml(
  attr: (name: string) => string | null,
  text: string | null,
): MentionAttrs | null {
  const kind = attr("data-kind");
  if (kind !== "link" && kind !== "folder") return null;
  const rawUrl = attr("data-url");
  const url = isHttpUrl(rawUrl) ? rawUrl : null;
  const id = attr("data-id") || null;
  const label = attr("data-label") || (text ?? "").replace(/^@/, "");
  if (!label) return null;
  if (id === null && url === null) return null;
  return { kind, id, label, url };
}
