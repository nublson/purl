import type { ContentType } from "@/generated/prisma/enums";
import type { MoveLinksResult } from "@/lib/bulk-links";
import { assertCanSaveLink, insertWithinSaveLimit } from "@/lib/entitlements";
import { DEFAULT_FOLDER_EMOJI } from "@/lib/folder-display";
import { assertFolderOwned, FolderNotFoundError } from "@/lib/folders";
import { MAX_SAVED_LINKS } from "@/lib/limits";
import {
  OG_HTML_READ_MAX_BYTES,
  readHtmlForOpenGraph,
  readYouTubeHtmlForOpenGraph,
} from "@/lib/og-html";
import { validateOgThumbnailUrl } from "@/lib/og-thumbnail-probe";
import prisma, { type Prisma } from "@/lib/prisma";
import { safeFetch } from "@/lib/safe-outbound-fetch";
import { getSessionUser } from "@/lib/session";
import { detectContentType } from "@/lib/server-detect-content-type";
import { deleteBlobsFor, InvalidUploadError } from "@/lib/uploads";
import { getDefaultFaviconUrl } from "@/utils/default-favicon";
import { timeoutSignal } from "@/utils/abort-signal";
import { getUrlDomain } from "@/utils/formatter";
import { detectContentTypeFromUrlRules } from "@/utils/link-content-type-shared";
import type { Link } from "@/utils/links";
import { mediaTitleFromUrl } from "@/utils/media-title";
import { isPdfUrl } from "@/utils/pdf";
import { derivePdfTitleFromUrl } from "@/utils/pdf-title";
import { getXPostId, xPostText } from "@/utils/x-post";
import { isYouTubeHost, isYouTubeUrl } from "@/utils/youtube";
import { cache } from "react";

/** Metadata HTML fetch budget (head-only read; allow slower proxy egress). */
const OGS_FETCH_TIMEOUT_MS = 15_000;

/**
 * Normalizes a URL so we can tell if og:image mistakenly points at the HTML
 * document (same as the page or og:url) instead of a real image asset.
 */
function normalizeOpenGraphResourceUrl(href: string): string {
  const u = new URL(href);
  u.hash = "";
  let path = u.pathname;
  if (path.length > 1 && path.endsWith("/")) {
    path = path.slice(0, -1);
  }
  return `${u.protocol}//${u.host}${path}${u.search}`;
}

function collectOpenGraphPageIdentityUrls(
  requestUrl: string,
  responseUrl: string,
  ogUrl: string | undefined,
): Set<string> {
  const set = new Set<string>();
  const candidates = [requestUrl, ogUrl].filter(
    (x): x is string => typeof x === "string" && x.length > 0,
  );
  if (responseUrl) {
    candidates.push(responseUrl);
  }
  for (const raw of candidates) {
    try {
      const absolute = new URL(raw, requestUrl).href;
      set.add(normalizeOpenGraphResourceUrl(absolute));
    } catch {
      // ignore invalid URLs from metadata
    }
  }
  return set;
}

/** Returns null when og:image is the page URL / og:url (common misconfiguration). */
function resolveWebOgThumbnail(
  rawImageUrl: string | null | undefined,
  requestUrl: string,
  responseUrl: string,
  ogUrl: string | undefined,
): string | null {
  const trimmed = rawImageUrl?.trim();
  if (!trimmed) return null;
  try {
    const absoluteThumb = new URL(trimmed, requestUrl).href;
    const normalizedThumb = normalizeOpenGraphResourceUrl(absoluteThumb);
    const pageIds = collectOpenGraphPageIdentityUrls(
      requestUrl,
      responseUrl,
      ogUrl,
    );
    if (pageIds.has(normalizedThumb)) return null;
    return absoluteThumb;
  } catch {
    return null;
  }
}

/** oEmbed JSON is small; cap avoids unbounded reads. */
const OEMBED_MAX_BYTES = 256 * 1024;

/** Thrown when link helpers are called without an authenticated user. */
export class UnauthorizedError extends Error {
  readonly name = "UnauthorizedError";
  constructor() {
    super("Unauthorized");
  }
}

/**
 * Thrown by `updateLinkForUser` when `expectedUrl` is set and the link's url
 * is no longer that one: it changed after the caller checked it (routes
 * answer 409 CHANGED).
 */
export class LinkChangedError extends Error {
  readonly name = "LinkChangedError";
  constructor() {
    super("This link changed. Try again.");
  }
}

function formatFileSize(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

async function scrapePdfMetadata(
  url: string,
  domain: string,
  signal?: AbortSignal,
): Promise<{
  title: string;
  description: string | null;
  thumbnail: string | null;
}> {
  let contentLengthBytes: number | null = null;
  let contentDisposition: string | null = null;

  try {
    const headResponse = await safeFetch(url, {
      method: "HEAD",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Purl/1.0; +https://github.com/nublson/purl)",
      },
      signal: timeoutSignal(8000, signal),
    });
    await headResponse.body?.cancel();
    contentLengthBytes = Number(
      headResponse.headers.get("content-length") ?? "",
    );
    if (!Number.isFinite(contentLengthBytes) || contentLengthBytes <= 0) {
      contentLengthBytes = null;
    }
    contentDisposition = headResponse.headers.get("content-disposition");
  } catch {}

  const dispositionTitle =
    contentDisposition
      ?.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)/i)?.[1]
      ?.replace(/"/g, "") ?? null;

  const title = (
    dispositionTitle
      ? decodeURIComponent(dispositionTitle).replace(/\.pdf$/i, "")
      : derivePdfTitleFromUrl(url, domain)
  ).slice(0, 500);
  const formattedSize = formatFileSize(contentLengthBytes);
  const description = formattedSize
    ? `PDF Document - ${formattedSize}`
    : "PDF Document";
  const thumbnail = null;

  return { title, description, thumbnail };
}

async function scrapeYouTubeMetadata(
  url: string,
  defaultFavicon: string,
  signal?: AbortSignal,
): Promise<{
  title: string;
  description: string | null;
  favicon: string;
  thumbnail: string | null;
} | null> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await safeFetch(oembedUrl, {
      headers: {
        Accept: "application/json",
        "User-Agent":
          "Mozilla/5.0 (compatible; Purl/1.0; +https://github.com/nublson/purl)",
      },
      signal: timeoutSignal(8000, signal),
      maxRedirects: 4,
      maxResponseBytes: OEMBED_MAX_BYTES,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const title = (data.title ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!title) return null;
    const description = data.author_name?.replace(/\s+/g, " ").trim() || null;
    const thumbnail = data.thumbnail_url?.trim() || null;
    return { title, description, favicon: defaultFavicon, thumbnail };
  } catch {
    return null;
  }
}

/**
 * An X post's author and text, from X's own oEmbed endpoint: its pages are an
 * empty shell titled "X" without JavaScript. oEmbed names no image and cuts
 * long posts. Null when it has no such post (deleted, private) or fails.
 */
async function scrapeXPostMetadata(
  postId: string,
  defaultFavicon: string,
  signal?: AbortSignal,
): Promise<ScrapedLinkMetadata | null> {
  try {
    // `/i/status/<id>` works for every post and leaves out the saved URL's
    // tracking parameters.
    const postUrl = `https://x.com/i/status/${postId}`;
    const res = await safeFetch(
      `https://publish.x.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(postUrl)}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent":
            "Mozilla/5.0 (compatible; Purl/1.0; +https://github.com/nublson/purl)",
        },
        signal: timeoutSignal(8000, signal),
        maxRedirects: 4,
        maxResponseBytes: OEMBED_MAX_BYTES,
      },
    );
    if (!res.ok) {
      await res.body?.cancel();
      console.warn(`[scrapeXPostMetadata] oEmbed answered ${res.status}`);
      return null;
    }
    const data = (await res.json()) as {
      author_name?: string;
      author_url?: string;
      html?: string;
    };
    const name = data.author_name?.replace(/\s+/g, " ").trim();
    if (!name) return null;
    const handle = data.author_url?.split("/").filter(Boolean).pop();
    return {
      title: `${name}${handle ? ` (@${handle})` : ""} on X`.slice(0, 500),
      description: xPostText(data.html ?? ""),
      favicon: defaultFavicon,
      thumbnail: null,
    };
  } catch (error) {
    console.warn(
      `[scrapeXPostMetadata] oEmbed failed (${describeFetchError(error)})`,
    );
    return null;
  }
}

type LinkRow = {
  id: string;
  url: string;
  title: string;
  favicon: string;
  domain: string;
  contentType: ContentType;
  description: string | null;
  thumbnail: string | null;
  createdAt: Date;
  folderId?: string | null;
  fileKey?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  frameable?: boolean | null;
  embed?: boolean;
};

export function mapRowToLink(row: LinkRow): Link {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    favicon: row.favicon,
    description: row.description,
    thumbnail: row.thumbnail,
    domain: row.domain,
    contentType: row.contentType,
    createdAt: row.createdAt,
    folderId: row.folderId ?? null,
    mimeType: row.mimeType ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    duration: row.duration ?? null,
    frameable: row.frameable ?? null,
    embed: row.embed ?? false,
    upload: row.fileKey != null,
  };
}

export type MediaContentType = Extract<
  ContentType,
  "IMAGE" | "VIDEO" | "AUDIO"
>;

export type ScrapedLinkMetadata = {
  title: string;
  description: string | null;
  favicon: string;
  thumbnail: string | null;
};

function isMediaContentType(
  contentType: ContentType,
): contentType is MediaContentType {
  return (
    contentType === "IMAGE" || contentType === "VIDEO" || contentType === "AUDIO"
  );
}

/**
 * Metadata for an image, video or audio file, from its URL alone: the file
 * name as the title, no description, the domain's favicon, and the image
 * itself as an image's thumbnail. There is no page to read, so no fetch.
 */
export function mediaMetadata(
  url: string,
  domain: string,
  contentType: MediaContentType,
): ScrapedLinkMetadata {
  return {
    title: mediaTitleFromUrl(url, domain),
    description: null,
    favicon: getDefaultFaviconUrl(domain),
    thumbnail: contentType === "IMAGE" ? url : null,
  };
}

/**
 * Options for a lookup (`scrapeLinkMetadata`, `resolveLinkFromUrl`): `signal`
 * cancels every outbound request the lookup makes, on top of each request's
 * own timeout (the background enrichment job aborts a lookup that runs long).
 */
export type LookupOptions = { signal?: AbortSignal };

export async function scrapeLinkMetadata(
  url: string,
  { signal }: LookupOptions = {},
): Promise<ScrapedLinkMetadata> {
  const domain = getUrlDomain(url);
  const defaultFavicon = getDefaultFaviconUrl(domain);
  // A media file by its extension (the URL rules' order: YouTube and PDF win)
  // has no page to scrape: fetching it would download the file itself.
  const ruleType = detectContentTypeFromUrlRules(url);
  if (ruleType !== null && isMediaContentType(ruleType)) {
    return mediaMetadata(url, domain, ruleType);
  }

  if (isPdfUrl(url)) {
    const pdfMetadata = await scrapePdfMetadata(url, domain, signal);
    return {
      title: pdfMetadata.title,
      description: pdfMetadata.description,
      favicon: defaultFavicon,
      thumbnail: pdfMetadata.thumbnail,
    };
  }

  if (isYouTubeUrl(url)) {
    const yt = await scrapeYouTubeMetadata(url, defaultFavicon, signal);
    if (yt) return yt;
  }

  const xPostId = getXPostId(url);
  if (xPostId) {
    // Never the page: it always reads as a post titled "X".
    return (
      (await scrapeXPostMetadata(xPostId, defaultFavicon, signal)) ?? {
        title: domain,
        description: null,
        favicon: defaultFavicon,
        thumbnail: null,
      }
    );
  }

  try {
    const pageResponse = await safeFetch(url, {
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent":
          "Mozilla/5.0 (compatible; Purl/1.0; +https://github.com/nublson/purl)",
      },
      signal: timeoutSignal(OGS_FETCH_TIMEOUT_MS, signal),
      // Cap declared size; body is streamed only until </head> (see readHtmlForOpenGraph).
      maxResponseBytes: OG_HTML_READ_MAX_BYTES * 8,
    });

    // YouTube's channels and playlists keep their tags past </head>.
    const html = isYouTubeHost(url)
      ? await readYouTubeHtmlForOpenGraph(pageResponse)
      : await readHtmlForOpenGraph(pageResponse);

    // Loaded here, not at the top: this module also serves every page that
    // lists links (Home, folders), and the scraper and its HTML parser are
    // ~50ms of module loading that each cold start would pay for nothing.
    const { default: ogs } = await import("open-graph-scraper");
    const { error, result } = await ogs({
      html,
      timeout: 8,
    });

    if (error || !result) {
      return {
        title: domain,
        description: null,
        favicon: defaultFavicon,
        thumbnail: null,
      };
    }

    const title =
      (result.ogTitle ?? result.twitterTitle ?? domain)
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 500) || domain;
    const description =
      result.ogDescription ?? result.twitterDescription ?? null;
    const rawImageUrl =
      result.ogImage?.[0]?.url ?? result.twitterImage?.[0]?.url;
    let thumbnail = resolveWebOgThumbnail(
      rawImageUrl,
      url,
      pageResponse.url,
      result.ogUrl,
    );
    if (thumbnail && !(await validateOgThumbnailUrl(thumbnail, signal))) {
      thumbnail = null;
    }
    const favicon = result.favicon
      ? new URL(result.favicon, url).href
      : defaultFavicon;

    return {
      title,
      description,
      favicon,
      thumbnail,
    };
  } catch (error) {
    // A save still succeeds on a failed scrape (the domain stands in for the
    // title), so say why here, or production shows nothing but bare domains.
    // Without the site: warnings reach Sentry, and what a user saved is private.
    console.warn(
      `[scrapeLinkMetadata] falling back to the domain (${redactHost(describeFetchError(error), url, domain)})`,
    );
    return {
      title: domain,
      description: null,
      favicon: defaultFavicon,
      thumbnail: null,
    };
  }
}

/** `name: message` for `error` and each `cause` under it (Undici nests the real reason two levels down). */
function describeFetchError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (!(current instanceof Error)) {
      parts.push(String(current));
      break;
    }
    const code = (current as { code?: unknown }).code;
    parts.push(
      `${current.name}${typeof code === "string" ? `[${code}]` : ""}: ${current.message}`,
    );
    current = current.cause;
  }
  return parts.join(" <- ");
}

/** `text` with the link's host (Undici names it in DNS and connect errors) replaced by `<host>`. */
function redactHost(text: string, url: string, domain: string): string {
  let hostname = "";
  try {
    hostname = new URL(url).hostname;
  } catch {
    // An unparsable URL never reached the network.
  }
  // Longest first, so `www.example.com` goes whole before `example.com`.
  return [hostname, domain]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .reduce((out, host) => out.split(host).join("<host>"), text);
}

export type ResolvedLinkFields = {
  url: string;
  domain: string;
  contentType: ContentType;
  title: string;
  description: string | null;
  favicon: string;
  thumbnail: string | null;
  /** The MIME type the HEAD sniff saw; null when the URL rules decided the type. */
  mimeType: string | null;
};

/** Resolves domain, content type, and scraped metadata for a URL (shared by create/update and preview API). */
export async function resolveLinkFromUrl(
  url: string,
  options: LookupOptions = {},
): Promise<ResolvedLinkFields> {
  const domain = getUrlDomain(url);
  // Independent network work: run the HEAD/sniff and the page scrape in parallel.
  const [detected, scraped] = await Promise.all([
    detectContentType(url, options),
    scrapeLinkMetadata(url, options),
  ]);
  const contentType: ContentType = detected.contentType;
  // A media file the sniff found (no telling extension, so the scrape read it
  // as a page and fell back to the domain): describe the file instead.
  const { title, description, favicon, thumbnail } = isMediaContentType(
    contentType,
  )
    ? mediaMetadata(url, domain, contentType)
    : scraped;
  return {
    url,
    domain,
    contentType,
    title,
    description,
    favicon,
    thumbnail,
    mimeType: detected.mimeType,
  };
}

/** Resolves the current user id from request context. Throws UnauthorizedError if not authenticated. */
async function getCurrentUserId(): Promise<string> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user.id;
}

export type LinksPage = {
  links: Link[];
  nextCursor: string | null;
  /** The user's total saved links; only set when `withTotal` is true. */
  total?: number;
};

/** One page of the current user's links, newest first. `cursor` is the ISO `createdAt` of the last link already loaded. */
export const getLinksPageForCurrentUser = cache(
  async (
    limit: number,
    cursor: string | null = null,
    withTotal = false,
    folderId?: string,
    query?: string,
  ): Promise<LinksPage> => {
    const userId = await getCurrentUserId();
    // `total` always reflects the user's overall saved-link count (the Usage
    // meter), regardless of `folderId` or `query` filtering the returned page.
    const [{ links, nextCursor }, total] = await Promise.all([
      listLinksForUser(userId, {
        limit,
        cursor,
        contentType: null,
        folderId,
        query,
      }),
      withTotal ? prisma.link.count({ where: { userId } }) : undefined,
    ]);
    return { links: links.map(mapRowToLink), nextCursor, total };
  },
);

export type CreateLinkResult = Awaited<ReturnType<typeof prisma.link.create>>;
export type RefreshLinkResult = Awaited<ReturnType<typeof prisma.link.update>>;

/** True when `error` is a Prisma foreign-key-constraint violation (P2003) — e.g. a `folderId` pointing at a folder deleted between an ownership check and the write. */
function isForeignKeyConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2003"
  );
}

/** True when `error` is Prisma's "record to update not found" (P2025): the row went away between a lookup and the write. */
function isRecordNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2025"
  );
}

/**
 * Writes freshly resolved metadata to `existing` — title, description,
 * favicon, thumbnail, domain, contentType, mimeType, and a `createdAt` bump —
 * plus `folderId` when given, all in a single update scoped by `existing.id`.
 *
 * It does not resolve the acting user from the session: `createLinkForUser`
 * already scoped `existing` to `userId` via `{ userId, url }` before calling
 * this, so it works for session-less callers too (e.g. MCP). The metadata
 * bump and any folder change land in one statement, so a failure can't leave
 * the row refreshed in its old folder.
 *
 * A lookup that found less than the row already has never erases it: the
 * description and thumbnail stay when it found none, and the title stays when
 * the lookup failed (its title is only the domain) or found an X post without
 * the text the row has (an Article: oEmbed names only its author, where the
 * stored title may be its headline).
 */
async function refreshExistingLink(
  existing: Pick<LinkRow, "id" | "title" | "description" | "thumbnail">,
  resolved: ResolvedLinkFields,
  folderId?: string,
  db: Pick<Prisma.TransactionClient, "link"> = prisma,
): Promise<RefreshLinkResult> {
  const keepTitle =
    resolved.title === resolved.domain ||
    (getXPostId(resolved.url) !== null &&
      !resolved.description &&
      Boolean(existing.description));
  return db.link.update({
    where: { id: existing.id },
    data: {
      title: keepTitle ? existing.title : resolved.title,
      description: resolved.description || existing.description,
      favicon: resolved.favicon,
      thumbnail: resolved.thumbnail ?? existing.thumbnail,
      domain: resolved.domain,
      contentType: resolved.contentType,
      mimeType: resolved.mimeType,
      createdAt: new Date(),
      ...(folderId !== undefined ? { folderId } : {}),
    },
  });
}

/**
 * Re-saving an upload's own URL (Copy link → paste, the folder page's "saved
 * elsewhere" row, v1, MCP) must not re-resolve it: the file would read as a
 * media link, titled after the suffixed blob name, on the store's host, and a
 * video would lose its preview (which the sweep then deletes). Only the
 * folder may change, and `createdAt` is never bumped. Returns the row as it
 * is (`moved: false`) when `folderId` is absent or already its folder.
 */
async function resaveUploadRow(
  row: RefreshLinkResult,
  folderId: string | undefined,
  db: Pick<Prisma.TransactionClient, "link"> = prisma,
): Promise<RefreshLinkResult & { moved: boolean }> {
  if (folderId === undefined || folderId === row.folderId) {
    return { ...row, moved: false };
  }
  const moved = await db.link.update({
    where: { id: row.id },
    data: { folderId },
  });
  return { ...moved, moved: true };
}

/**
 * Saves a link from already-resolved metadata under the per-user save lock
 * (`insertWithinSaveLimit`). The URL is looked up again there: `Link` has no
 * URL uniqueness, and the lookup that found nothing (or the row since
 * deleted) happened before seconds of metadata work, so another save of the
 * same URL may have landed meanwhile. A row found now is refreshed (and
 * moved when `folderId` says so) instead of duplicated; otherwise the link is
 * inserted, atomically with the cap check. A folder deleted since
 * `assertFolderOwned` surfaces as `FolderNotFoundError` (404), not a raw
 * Prisma FK violation (500).
 */
async function insertResolvedLink(
  userId: string,
  resolved: ResolvedLinkFields,
  folderId?: string,
): Promise<CreateLinkResult & { moved: boolean }> {
  try {
    return await insertWithinSaveLimit(
      userId,
      async (tx) => ({
        ...(await tx.link.create({
          data: {
            url: resolved.url,
            title: resolved.title,
            description: resolved.description,
            favicon: resolved.favicon,
            thumbnail: resolved.thumbnail,
            domain: resolved.domain,
            contentType: resolved.contentType,
            mimeType: resolved.mimeType,
            userId,
            ...(folderId !== undefined ? { folderId } : {}),
          },
        })),
        moved: false,
      }),
      {
        reuse: async (tx) => {
          const row = await tx.link.findFirst({
            where: { userId, url: resolved.url },
          });
          if (!row) return null;
          const folderChanged =
            folderId !== undefined && folderId !== row.folderId;
          try {
            if (row.fileKey != null) {
              return await resaveUploadRow(row, folderId, tx);
            }
            const refreshed = await refreshExistingLink(
              row,
              resolved,
              folderChanged ? folderId : undefined,
              tx,
            );
            return { ...refreshed, moved: folderChanged };
          } catch (error) {
            // Deletes don't take the lock: the row can still go between this
            // lookup and the write. Then insert after all.
            if (isRecordNotFoundError(error)) return null;
            throw error;
          }
        },
      },
    );
  } catch (error) {
    if (isForeignKeyConstraintError(error)) {
      throw new FolderNotFoundError();
    }
    throw error;
  }
}

export type CreateLinkOptions = {
  folderId?: string;
};

/** Creates a link for the current user after scraping metadata. If a link with the same URL already exists, updates its createdAt and returns it. Throws UnauthorizedError if not authenticated. */
export async function createLink(
  url: string,
  opts?: CreateLinkOptions,
): Promise<CreateLinkResult & { moved: boolean }> {
  const userId = await getCurrentUserId();
  return createLinkForUser(userId, url, opts);
}

/**
 * Creates a link for an explicit user id. Used where the caller has already
 * resolved the user (e.g. the MCP server via bearer token).
 *
 * `opts.folderId`, when given, must be owned by `userId` (checked via
 * `assertFolderOwned`, which throws `FolderNotFoundError` otherwise). For a
 * new URL the link is created directly in that folder. For an existing URL,
 * the folder is only changed when `opts.folderId` is explicitly provided and
 * differs from the link's current folder — re-saving with no `folderId`
 * leaves the link's folder untouched. `moved` reports whether the folder
 * changed as a result of this call. An existing upload (`fileKey` set) is
 * never re-resolved or bumped: only its folder can change.
 */
export async function createLinkForUser(
  userId: string,
  url: string,
  opts?: CreateLinkOptions,
): Promise<CreateLinkResult & { moved: boolean }> {
  if (opts?.folderId !== undefined) {
    await assertFolderOwned(userId, opts.folderId);
  }

  const existing = await prisma.link.findFirst({
    where: { userId, url },
  });

  if (existing) {
    const requestedFolderId = opts?.folderId;
    const folderChanged =
      requestedFolderId !== undefined &&
      requestedFolderId !== existing.folderId;

    if (existing.fileKey != null) {
      try {
        return await resaveUploadRow(existing, requestedFolderId);
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new FolderNotFoundError();
        }
        // No resolve runs first, so the row can only vanish in the instant
        // before this write; its blobs go with it, so there is nothing to
        // save fresh.
        throw error;
      }
    }

    const resolved = await resolveLinkFromUrl(existing.url);
    try {
      // Single write: metadata bump and (when it changed) folderId land in
      // one statement, scoped by `existing.id` — not the session (see the
      // doc comment on refreshExistingLink).
      const refreshed = await refreshExistingLink(
        existing,
        resolved,
        folderChanged ? requestedFolderId : undefined,
      );
      return { ...refreshed, moved: folderChanged };
    } catch (error) {
      // The folder could have been deleted between assertFolderOwned above
      // and this write; surface that race as FolderNotFoundError (404),
      // not a raw Prisma FK violation (500).
      if (isForeignKeyConstraintError(error)) {
        throw new FolderNotFoundError();
      }
      if (!isRecordNotFoundError(error)) {
        throw error;
      }
      // The link was deleted while its metadata was resolving: the app sends
      // a delete a few seconds after the row leaves the list (the Undo
      // window), so re-saving a URL right after deleting it lands here, as
      // does a delete from another device. The user asked for the link, so
      // save it fresh, with the metadata already in hand.
    }
    return insertResolvedLink(userId, resolved, opts?.folderId);
  }

  // Fails fast before scraping; insertResolvedLink re-checks the cap
  // atomically with the insert.
  await assertCanSaveLink(userId);

  const resolved = await resolveLinkFromUrl(url);
  return insertResolvedLink(userId, resolved, opts?.folderId);
}

/** Fetches a single link if it belongs to the current user; otherwise null. Throws UnauthorizedError if not authenticated. */
export async function readLink(id: string): Promise<Link | null> {
  const userId = await getCurrentUserId();
  return readLinkForUser(userId, id);
}

/** Fetches a single link for an explicit user id; otherwise null. */
export async function readLinkForUser(
  userId: string,
  id: string,
): Promise<Link | null> {
  const row = await prisma.link.findFirst({
    where: { id, userId },
  });
  return row ? mapRowToLink(row) : null;
}

export type UpdateLinkData = {
  url?: string;
  title?: string;
  description?: string | null;
  /** Show the page live in its card (the route has already checked it can be framed). */
  embed?: boolean;
};

export type UpdateLinkResult = Awaited<ReturnType<typeof prisma.link.update>>;

/** Updates a link if it belongs to the current user. Re-scrapes metadata if url changes. Returns null if not found or not owned. Throws UnauthorizedError if not authenticated. */
export async function updateLink(
  id: string,
  data: UpdateLinkData,
): Promise<UpdateLinkResult | null> {
  const userId = await getCurrentUserId();
  return updateLinkForUser(userId, id, data);
}

export type UpdateLinkForUserData = UpdateLinkData & {
  /** Present (string or null) to also move/unfile the link in the same write; omitted leaves the folder untouched. */
  folderId?: string | null;
  /**
   * Write only while the stored url is still this one (the url a caller
   * checked, e.g. for framing before `embed: true`); otherwise throw
   * `LinkChangedError` and write nothing. The write itself is conditional,
   * so an edit landing between the read and the write can't slip through.
   */
  expectedUrl?: string;
};

/**
 * Updates a link owned by an explicit `userId` — url/title/description (a
 * changed url re-scrapes metadata, exactly as `updateLink`) and, when
 * `data.folderId` is present, its folder — in a SINGLE `prisma.link.update`,
 * so a combined edit + move either fully lands or doesn't land at all.
 *
 * Returns null when the link isn't found or isn't owned by `userId`. Callers
 * should check folder ownership (`assertFolderOwned`) before calling; a folder
 * deleted between that check and this write surfaces as
 * `FolderNotFoundError` (mapped from the P2003 FK violation).
 */
export async function updateLinkForUser(
  userId: string,
  id: string,
  data: UpdateLinkForUserData,
): Promise<UpdateLinkResult | null> {
  const existing = await prisma.link.findFirst({
    where: { id, userId },
  });
  if (!existing) return null;
  if (data.expectedUrl !== undefined && existing.url !== data.expectedUrl) {
    throw new LinkChangedError();
  }
  // An upload's URL is its file in Blob: re-pointing it would orphan the
  // file and leave its size counted against the storage cap. Sending the
  // same URL back (a client echoing the row) is fine.
  if (
    existing.fileKey &&
    data.url !== undefined &&
    data.url.trim() !== existing.url
  ) {
    throw new InvalidUploadError("An upload's file can't be changed");
  }

  const nextUrl = data.url?.trim();
  const urlChanged =
    typeof nextUrl === "string" &&
    nextUrl.length > 0 &&
    nextUrl !== existing.url;

  let updatePayload: Parameters<typeof prisma.link.update>[0]["data"] = {};

  if (urlChanged && nextUrl) {
    const resolved = await resolveLinkFromUrl(nextUrl);
    updatePayload = {
      url: resolved.url,
      domain: resolved.domain,
      title: resolved.title,
      description: resolved.description,
      favicon: resolved.favicon,
      thumbnail: resolved.thumbnail,
      contentType: resolved.contentType,
      mimeType: resolved.mimeType,
      // A new URL was never checked for framing: switching it live again re-checks.
      embed: false,
    };
  } else {
    if (typeof data.title === "string") updatePayload.title = data.title;
    if (data.description !== undefined)
      updatePayload.description = data.description;
  }

  if (data.folderId !== undefined) {
    updatePayload.folderId = data.folderId;
  }
  if (typeof data.embed === "boolean" && !(urlChanged && data.embed)) {
    updatePayload.embed = data.embed;
  }

  if (Object.keys(updatePayload).length === 0) return existing;

  try {
    return await prisma.link.update({
      where:
        data.expectedUrl !== undefined
          ? { id, url: data.expectedUrl }
          : { id },
      data: updatePayload,
    });
  } catch (error) {
    if (isForeignKeyConstraintError(error)) {
      throw new FolderNotFoundError();
    }
    if (data.expectedUrl !== undefined && isRecordNotFoundError(error)) {
      throw new LinkChangedError();
    }
    throw error;
  }
}

/**
 * Moves a link into `folderId` (or clears it with `null`) if the link belongs
 * to `userId`. Returns null when the link is not found or not owned (routes
 * map this to 404). Throws `FolderNotFoundError` when `folderId` is a
 * non-null id not owned by `userId`.
 */
export async function moveLinkToFolder(
  userId: string,
  linkId: string,
  folderId: string | null,
): Promise<Link | null> {
  const existing = await prisma.link.findFirst({
    where: { id: linkId, userId },
  });
  if (!existing) return null;

  if (folderId !== null) {
    await assertFolderOwned(userId, folderId);
  }

  try {
    const updated = await prisma.link.update({
      where: { id: linkId },
      data: { folderId },
    });
    return mapRowToLink(updated);
  } catch (error) {
    // The folder could have been deleted between assertFolderOwned above
    // and this write; surface that race as FolderNotFoundError (404), not a
    // raw Prisma FK violation (500).
    if (isForeignKeyConstraintError(error)) {
      throw new FolderNotFoundError();
    }
    throw error;
  }
}

/**
 * Whether `userId` already saved any of `urls`, matched the way saving
 * matches (exact URL), so "Already saved" agrees with what a save would do.
 */
export async function isUrlSavedForUser(
  userId: string,
  urls: string[],
): Promise<boolean> {
  const found = await prisma.link.findFirst({
    where: { userId, url: { in: Array.from(new Set(urls)) } },
    select: { id: true },
  });
  return found !== null;
}

/**
 * Moves every link in `linkIds` owned by `userId` into `folderId` (or out of
 * its folder with `null`) in one write. Ids that aren't the user's are
 * skipped and reported in `notFound`. Throws `FolderNotFoundError` when
 * `folderId` is a non-null id not owned by `userId`; nothing is written then.
 */
export async function moveLinksToFolder(
  userId: string,
  linkIds: string[],
  folderId: string | null,
): Promise<MoveLinksResult> {
  if (folderId !== null) {
    await assertFolderOwned(userId, folderId);
  }

  let owned: { id: string; folderId: string | null }[];
  try {
    owned = await prisma.$transaction(async (tx) => {
      // FOR UPDATE: the folders read here are the ones this write replaces.
      // A concurrent move or delete of the same links waits for (or is
      // seen by) this transaction, so `previousFolderId` (what Undo
      // restores) can't be stale and a deleted link isn't reported moved.
      const rows = await tx.$queryRaw<{ id: string; folderId: string | null }[]>`
        SELECT "id", "folderId" FROM "links"
        WHERE "id" = ANY(${linkIds}) AND "userId" = ${userId}
        FOR UPDATE`;
      if (rows.length > 0) {
        await tx.link.updateMany({
          // `userId` again: never touch another user's row, whatever `rows` says.
          where: { id: { in: rows.map((row) => row.id) }, userId },
          data: { folderId },
        });
      }
      return rows;
    });
  } catch (error) {
    // Same race as moveLinkToFolder: the folder was deleted after the check.
    if (isForeignKeyConstraintError(error)) {
      throw new FolderNotFoundError();
    }
    throw error;
  }

  // Report in request order (the rows come back in table order).
  const previousById = new Map(owned.map((row) => [row.id, row.folderId]));
  const moved = linkIds.flatMap((id) =>
    previousById.has(id)
      ? [{ id, previousFolderId: previousById.get(id) ?? null }]
      : [],
  );
  return {
    moved,
    notFound: linkIds.filter((id) => !previousById.has(id)),
  };
}

/** What a deleted row's blobs are found from (`deleteBlobsFor`). */
const BLOB_FIELDS = { url: true, fileKey: true, thumbnail: true } as const;

/**
 * Deletes every link in `linkIds` owned by `userId` in one write; ids that
 * aren't the user's are ignored. Returns how many links were deleted.
 */
export async function deleteLinksForUser(
  userId: string,
  linkIds: string[],
): Promise<number> {
  // The uploads among them, read first: their blobs go once the rows have.
  const uploads = await prisma.link.findMany({
    where: { id: { in: linkIds }, userId, fileKey: { not: null } },
    select: BLOB_FIELDS,
  });
  const { count } = await prisma.link.deleteMany({
    where: { id: { in: linkIds }, userId },
  });
  await deleteBlobsFor(userId, uploads);
  return count;
}

/** Deletes a link if it belongs to the current user. Returns true if deleted, false if not found or not owned. Throws UnauthorizedError if not authenticated. */
export async function deleteLink(id: string): Promise<boolean> {
  const userId = await getCurrentUserId();
  const existing = await prisma.link.findFirst({
    where: { id, userId },
    select: BLOB_FIELDS,
  });
  if (!existing) return false;
  await prisma.link.delete({ where: { id } });
  await deleteBlobsFor(userId, [existing]);
  return true;
}

/** Most results one link search returns. */
export const MAX_LINK_SEARCH_RESULTS = 100;
/** Longest search query accepted (longer input is cut). */
export const MAX_LINK_SEARCH_QUERY_LENGTH = 200;

/**
 * Prisma condition matching `query` against a link's title, domain, URL or
 * description (case-insensitive), or null for a blank query. Cuts the query
 * at `MAX_LINK_SEARCH_QUERY_LENGTH`.
 */
function linkQueryWhere(query: string | undefined) {
  const text = (query ?? "").trim().slice(0, MAX_LINK_SEARCH_QUERY_LENGTH);
  if (!text) return null;
  return {
    OR: (["title", "domain", "url", "description"] as const).map((field) => ({
      [field]: { contains: text, mode: "insensitive" as const },
    })),
  };
}

export type SearchLinksOptions = {
  /** Matched case-insensitively against title, domain, URL and description; blank lists everything. */
  query: string;
  /** Leave out links already in this folder (links in other folders or none stay). */
  notInFolderId?: string;
  limit: number;
};

/**
 * The user's links matching `query`, newest first, up to `limit`, with
 * `hasMore` when more match. Used by the "Add links" dialog on folder pages
 * (`notInFolderId` = that folder). Throws `FolderNotFoundError` when
 * `notInFolderId` isn't the user's folder.
 */
export async function searchLinksForUser(
  userId: string,
  opts: SearchLinksOptions,
): Promise<{ links: Link[]; hasMore: boolean }> {
  const { notInFolderId } = opts;
  const limit = Math.min(Math.max(Math.trunc(opts.limit), 1), MAX_LINK_SEARCH_RESULTS);

  if (notInFolderId !== undefined) {
    await assertFolderOwned(userId, notInFolderId);
  }

  const and: object[] = [];
  if (notInFolderId !== undefined) {
    // `not` alone would also drop unfiled links (SQL NULL comparison).
    and.push({ OR: [{ folderId: null }, { folderId: { not: notInFolderId } }] });
  }
  const matches = linkQueryWhere(opts.query);
  if (matches) and.push(matches);

  const rows = await prisma.link.findMany({
    where: { userId, ...(and.length ? { AND: and } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  return {
    links: rows.slice(0, limit).map(mapRowToLink),
    hasMore: rows.length > limit,
  };
}

export type ListLinksOptions = {
  limit: number;
  cursor: string | null;
  contentType: string | null;
  folderId?: string;
  /** Only links whose title, domain, URL or description contains this (case-insensitive). */
  query?: string;
};

export type ListLinksResult = {
  links: Awaited<ReturnType<typeof prisma.link.findMany>>;
  nextCursor: string | null;
};

export async function listLinks(opts: ListLinksOptions): Promise<ListLinksResult> {
  const userId = await getCurrentUserId();
  return listLinksForUser(userId, opts);
}

/**
 * Pagination cursors are `<ISO createdAt>_<id>`: the id breaks ties between
 * links saved in the same millisecond. A bare ISO date (the previous format)
 * is still accepted.
 */
function formatLinksCursor(createdAt: Date, id: string): string {
  return `${createdAt.toISOString()}_${id}`;
}

function parseLinksCursor(
  cursor: string | null,
): { createdAt: Date; id: string | null } | null {
  if (!cursor) return null;
  const sep = cursor.indexOf("_");
  const datePart = sep === -1 ? cursor : cursor.slice(0, sep);
  const id = sep === -1 ? null : cursor.slice(sep + 1) || null;
  const createdAt = new Date(datePart);
  if (isNaN(createdAt.getTime())) return null;
  return { createdAt, id };
}

/** A link as an MCP resource shows it: only the fields a client reads, with its folder's emoji filled in. */
export type ResourceLink = {
  url: string;
  title: string;
  description: string | null;
  domain: string;
  contentType: ContentType;
  createdAt: Date;
  folder: { name: string; emoji: string } | null;
};

/** Newest-first links for MCP resources, capped at the save limit. No ownership check: callers load the folder first; the query is scoped by `userId`. */
export async function listLinksForResource(
  userId: string,
  opts: { folderId?: string },
): Promise<ResourceLink[]> {
  const rows = await prisma.link.findMany({
    where: { userId, ...(opts.folderId !== undefined && { folderId: opts.folderId }) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_SAVED_LINKS,
    select: {
      url: true,
      title: true,
      description: true,
      domain: true,
      contentType: true,
      createdAt: true,
      folder: { select: { name: true, emoji: true } },
    },
  });
  return rows.map((row) => ({
    ...row,
    folder: row.folder
      ? { name: row.folder.name, emoji: row.folder.emoji || DEFAULT_FOLDER_EMOJI }
      : null,
  }));
}

/** Counts all of a user's saved links. */
export async function countLinksForUser(userId: string): Promise<number> {
  return prisma.link.count({ where: { userId } });
}

/** Lists links for an explicit user id. Used where the caller has already resolved the user (e.g. the MCP server via bearer token). */
export async function listLinksForUser(
  userId: string,
  opts: ListLinksOptions,
): Promise<ListLinksResult> {
  const { limit, cursor, contentType, folderId, query } = opts;

  if (folderId !== undefined) {
    await assertFolderOwned(userId, folderId);
  }

  type WhereInput = {
    userId: string;
    contentType?: ContentType;
    folderId?: string;
    createdAt?: { lt: Date };
    OR?: ({ createdAt: { lt: Date } } | { createdAt: Date; id: { lt: string } })[];
    AND?: object[];
  };

  const where: WhereInput = { userId };

  // In AND: the cursor below already uses the top-level OR.
  const matches = linkQueryWhere(query);
  if (matches) where.AND = [matches];

  if (contentType) {
    where.contentType = contentType as ContentType;
  }

  if (folderId !== undefined) {
    where.folderId = folderId;
  }

  const position = parseLinksCursor(cursor);
  if (position?.id) {
    // Keyset on (createdAt, id): links sharing the boundary timestamp are
    // continued by id instead of being skipped.
    where.OR = [
      { createdAt: { lt: position.createdAt } },
      { createdAt: position.createdAt, id: { lt: position.id } },
    ];
  } else if (position) {
    // Legacy date-only cursor from older clients.
    where.createdAt = { lt: position.createdAt };
  }

  const rows = await prisma.link.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });

  const hasMore = rows.length > limit;
  const links = hasMore ? rows.slice(0, limit) : rows;
  const last = links[links.length - 1];
  const nextCursor = hasMore ? formatLinksCursor(last.createdAt, last.id) : null;

  return { links, nextCursor };
}
