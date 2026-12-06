import "server-only";

import { LimitError } from "@/lib/entitlements";
import { assertFolderOwned, getFoldersByIds, type FolderSummary } from "@/lib/folders";
import {
  ideaContentBytes,
  ideaMentions,
  ideaPlainText,
  ideaSnippet,
  ideaSnippetFromText,
  ideaCover,
  isEmptyIdea,
  parseIdeaDoc,
  type IdeaCover,
  type IdeaDetail,
  type IdeaDoc,
  type IdeaSummary,
  type MentionLink,
} from "@/lib/ideas-shared";
import { jsonEqual } from "@/lib/idea-draft";
import { lockIdeas, syncIdeaFiles } from "@/lib/idea-files";
import { MAX_IDEA_CONTENT_BYTES, MAX_IDEA_TITLE_LENGTH, MAX_IDEAS } from "@/lib/limits";
import {
  mapRowToLink,
  MAX_LINK_SEARCH_QUERY_LENGTH,
  parseLinksCursor,
} from "@/lib/links";
import prisma, { type Prisma } from "@/lib/prisma";
import type { IdeaItem } from "@/utils/feed";
import type { Link } from "@/utils/links";

export class IdeaContentError extends Error {
  readonly name = "IdeaContentError";
  constructor(
    readonly code: "INVALID_CONTENT" | "TOO_LARGE" | "EMPTY_IDEA" | "INVALID_TITLE",
    message: string,
  ) {
    super(message);
  }
}

export class IdeaLimitError extends LimitError {
  readonly name = "IdeaLimitError";
  readonly feature = "IDEAS_LIMIT";
}

export class IdeaNotFoundError extends Error {
  readonly name = "IdeaNotFoundError";
  constructor() {
    super("Idea not found");
  }
}

type IdeaRow = {
  id: string;
  title: string | null;
  text: string;
  content: unknown;
  coverUrl?: string | null;
  coverWidth?: number | null;
  coverHeight?: number | null;
  folderId?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** The cover as the row stores it (`coverFields` writes it). */
function rowCover(row: {
  coverUrl?: string | null;
  coverWidth?: number | null;
  coverHeight?: number | null;
}): IdeaCover | null {
  return row.coverUrl
    ? { url: row.coverUrl, width: row.coverWidth ?? null, height: row.coverHeight ?? null }
    : null;
}

/** The cover columns for a document: its first image, sizes as whole pixels. */
function coverFields(doc: IdeaDoc) {
  const cover = ideaCover(doc);
  const px = (n: number | null) => (n === null ? null : Math.max(1, Math.round(n)));
  return {
    coverUrl: cover?.url ?? null,
    coverWidth: px(cover?.width ?? null),
    coverHeight: px(cover?.height ?? null),
  };
}

/** The idea's text as stored: its plain text, its cover and the document. */
function contentFields(doc: IdeaDoc) {
  return {
    text: ideaPlainText(doc),
    content: doc as unknown as Prisma.InputJsonValue,
    ...coverFields(doc),
  };
}

/**
 * A title as the routes already normalized it (`normalizeIdeaTitle`); one
 * over `MAX_IDEA_TITLE_LENGTH` is refused here too, whoever calls.
 */
function checkTitle(title: string | null): string | null {
  if (title !== null && title.length > MAX_IDEA_TITLE_LENGTH) {
    throw new IdeaContentError(
      "INVALID_TITLE",
      `Titles can be up to ${MAX_IDEA_TITLE_LENGTH} characters.`,
    );
  }
  return title;
}

function toSummary(row: IdeaRow): IdeaSummary {
  const doc = parseIdeaDoc(row.content);
  return {
    id: row.id,
    title: row.title,
    snippet: doc ? ideaSnippet(doc) : "",
    cover: rowCover(row),
    updatedAt: row.updatedAt.getTime(),
  };
}

function toDetail(row: IdeaRow): IdeaDetail {
  return {
    ...toSummary(row),
    content: row.content as IdeaDoc,
    createdAt: row.createdAt.getTime(),
    folderId: row.folderId ?? null,
  };
}

export function validate(content: unknown, allowEmpty: boolean): IdeaDoc {
  const doc = parseIdeaDoc(content);
  if (!doc) {
    throw new IdeaContentError("INVALID_CONTENT", "This idea has content that isn't allowed.");
  }
  if (ideaContentBytes(doc) > MAX_IDEA_CONTENT_BYTES) {
    throw new IdeaContentError("TOO_LARGE", "This idea is too long to save.");
  }
  if (!allowEmpty && isEmptyIdea(doc)) {
    throw new IdeaContentError("EMPTY_IDEA", "An idea can't be empty.");
  }
  return doc;
}

async function listRows(userId: string): Promise<IdeaRow[]> {
  return (await prisma.idea.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: MAX_IDEAS,
  })) as IdeaRow[];
}

export async function listIdeas(userId: string): Promise<IdeaSummary[]> {
  return (await listRows(userId)).map(toSummary);
}

export async function getIdea(
  userId: string,
  id: string,
): Promise<IdeaDetail | null> {
  const row = await prisma.idea.findFirst({ where: { id, userId } });
  return row ? toDetail(row as IdeaRow) : null;
}

/**
 * Creates an idea. `clientId` is the nonce of the device's new draft: a create
 * that repeats one (a retry, a keepalive that landed after the page left, a
 * reopened draft) returns the idea it already made instead of a second one,
 * without counting against the cap. If the repeat carries different content
 * it is applied, last write wins, as a PATCH would.
 */
export async function createIdea(
  userId: string,
  edit: { content: unknown; title: string | null },
  clientId: string | null = null,
  folderId: string | null = null,
): Promise<IdeaDetail> {
  const title = checkTitle(edit.title);
  const doc = validate(edit.content, true);
  // A title alone is an idea; nothing at all isn't.
  if (isEmptyIdea(doc, title)) {
    throw new IdeaContentError("EMPTY_IDEA", "An idea can't be empty.");
  }
  const fields = { title, ...contentFields(doc) };
  const row = await prisma.$transaction(async (tx) => {
    await lockIdeas(tx, userId);
    if (folderId) await assertFolderOwned(userId, folderId, tx);
    if (clientId) {
      const existing = await tx.idea.findUnique({
        where: { userId_clientId: { userId, clientId } },
      });
      if (existing) {
        if (jsonEqual(existing.content, doc) && existing.title === title) return existing;
        const updated = await tx.idea.update({ where: { id: existing.id }, data: fields });
        await syncIdeaFiles(tx, userId, updated.id, doc);
        return updated;
      }
    }
    const count = await tx.idea.count({ where: { userId } });
    if (count >= MAX_IDEAS) {
      throw new IdeaLimitError(
        `You've reached ${MAX_IDEAS} ideas. Delete some to start new ones.`,
      );
    }
    const created = await tx.idea.create({ data: { userId, clientId, folderId, ...fields } });
    await syncIdeaFiles(tx, userId, created.id, doc);
    return created;
  });
  return toDetail(row as IdeaRow);
}

/**
 * Last write wins: no version check. Only what's sent changes: `content`
 * alone leaves the title as it is, `title` alone leaves the text (an empty
 * document is allowed). `listChanged` says whether the idea's row would read
 * differently in a list (its title or its cover), so the route broadcasts
 * only then.
 */
export async function updateIdea(
  userId: string,
  id: string,
  patch: { content?: unknown; title?: string | null },
): Promise<{ idea: IdeaDetail; listChanged: boolean }> {
  const title = patch.title === undefined ? undefined : checkTitle(patch.title);
  const doc = patch.content === undefined ? undefined : validate(patch.content, true);
  const before = await prisma.idea.findFirst({
    where: { id, userId },
    select: { title: true, coverUrl: true },
  });
  if (!before) throw new IdeaNotFoundError();
  const data = {
    ...(doc && contentFields(doc)),
    ...(title !== undefined && { title }),
  };
  // The text and its files change together, under the ideas' lock, so the
  // sweep never decides a file between the two (`releaseUnusedIdeaFiles`).
  if (Object.keys(data).length > 0) {
    await prisma.$transaction(async (tx) => {
      await lockIdeas(tx, userId);
      const { count } = await tx.idea.updateMany({ where: { id, userId }, data });
      if (count === 0) throw new IdeaNotFoundError();
      if (doc) await syncIdeaFiles(tx, userId, id, doc);
    });
  }
  const row = await prisma.idea.findFirst({ where: { id, userId } });
  if (!row) throw new IdeaNotFoundError();
  const listChanged =
    (title !== undefined && before.title !== title) ||
    (doc !== undefined && before.coverUrl !== data.coverUrl);
  return { idea: toDetail(row as IdeaRow), listChanged };
}

export async function deleteIdea(userId: string, id: string): Promise<void> {
  const { count } = await prisma.idea.deleteMany({ where: { id, userId } });
  if (count === 0) throw new IdeaNotFoundError();
}

/**
 * Files an idea in a folder (`null` unfiles it). The folder must be the
 * user's (else `FolderNotFoundError`). One raw UPDATE through
 * `moveIdeasToFolder`, so `updatedAt` stays put; nothing moved (missing or
 * not theirs) is `IdeaNotFoundError`. Returns the folder it was in.
 */
export async function moveIdea(
  userId: string,
  id: string,
  folderId: string | null,
): Promise<{ previousFolderId: string | null }> {
  if (folderId) await assertFolderOwned(userId, folderId);
  const [moved] = await moveIdeasToFolder(userId, [id], folderId);
  if (!moved) throw new IdeaNotFoundError();
  return { previousFolderId: moved.previousFolderId };
}

/**
 * Files every idea in `ids` owned by `userId` into `folderId` (`null` unfiles)
 * in one write and returns `{ id, previousFolderId }` for each one found, in
 * request order. A move is not an edit, so `updatedAt` is left alone: the
 * UPDATE is raw SQL, which Prisma's client-side `@updatedAt` doesn't touch.
 * The caller has already checked `folderId` is the user's.
 */
export async function moveIdeasToFolder(
  userId: string,
  ids: string[],
  folderId: string | null,
): Promise<{ id: string; previousFolderId: string | null }[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.$transaction(async (tx) => {
    const found = await tx.$queryRaw<{ id: string; folderId: string | null }[]>`
      SELECT "id", "folderId" FROM "ideas"
      WHERE "id" = ANY(${ids}) AND "userId" = ${userId}
      FOR UPDATE`;
    if (found.length > 0) {
      await tx.$executeRaw`
        UPDATE "ideas" SET "folderId" = ${folderId}
        WHERE "id" = ANY(${found.map((row) => row.id)}) AND "userId" = ${userId}`;
    }
    return found;
  });
  const previousById = new Map(rows.map((row) => [row.id, row.folderId]));
  return ids.flatMap((id) =>
    previousById.has(id)
      ? [{ id, previousFolderId: previousById.get(id) ?? null }]
      : [],
  );
}

/**
 * Deletes every idea in `ids` owned by `userId`; returns how many went. Their
 * files (`IdeaFile`) are left unattached and the sweep removes them later.
 */
export async function deleteIdeasForUser(
  userId: string,
  ids: string[],
): Promise<number> {
  if (ids.length === 0) return 0;
  const { count } = await prisma.idea.deleteMany({
    where: { id: { in: ids }, userId },
  });
  return count;
}

/**
 * Looks up the links and folders an idea mentions. Both queries filter by
 * `userId`, so a forged id (another account's, or deleted) is simply absent.
 */
export async function resolveIdeaMentions(
  userId: string,
  doc: IdeaDoc,
): Promise<{ links: Map<string, Link>; folders: Map<string, FolderSummary> }> {
  const mentions = ideaMentions(doc);
  const linkIds = mentions.filter((m) => m.kind === "link").map((m) => m.id as string);
  const folderIds = mentions.filter((m) => m.kind === "folder").map((m) => m.id as string);
  const [linkRows, folderList] = await Promise.all([
    linkIds.length > 0
      ? prisma.link.findMany({ where: { id: { in: linkIds }, userId } })
      : [],
    folderIds.length > 0 ? getFoldersByIds(userId, folderIds) : [],
  ]);
  return {
    links: new Map(linkRows.map((r) => [r.id, mapRowToLink(r)])),
    folders: new Map(folderList.map((f) => [f.id, f])),
  };
}

/** The idea's mentioned links, as the editor's chips draw them. */
export async function ideaMentionLinks(
  userId: string,
  doc: IdeaDoc,
): Promise<MentionLink[]> {
  const { links } = await resolveIdeaMentions(userId, doc);
  return [...links.values()].map((l) => ({
    id: l.id,
    title: l.title,
    url: l.url,
    favicon: l.favicon,
    thumbnail: l.thumbnail ?? null,
    contentType: l.contentType,
    upload: l.upload,
  }));
}

const MAX_FIND_RESULTS = 10;

function words(s: string): string[] {
  return s.toLowerCase().split(/\s+/).filter(Boolean);
}

export async function findIdeas(
  userId: string,
  query: string,
): Promise<{ idea: IdeaSummary; score: number }[]> {
  const q = query.trim().toLowerCase();
  const qWords = words(q);
  if (qWords.length === 0) return [];
  const scored: { idea: IdeaSummary; score: number }[] = [];
  // Scoring reads the title and the plain text; the document itself (up to
  // 256 KB each) is never needed here.
  const rows = await prisma.idea.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: MAX_IDEAS,
    select: {
      id: true,
      title: true,
      text: true,
      coverUrl: true,
      coverWidth: true,
      coverHeight: true,
      updatedAt: true,
    },
  });
  for (const row of rows) {
    const title = (row.title ?? "").toLowerCase();
    const text = row.text.toLowerCase();
    let score = 0;
    if (title === q) score = 3;
    else if (qWords.every((w) => title.includes(w))) score = 2;
    else if (qWords.every((w) => text.includes(w))) score = 1;
    if (score > 0) {
      scored.push({
        idea: {
          id: row.id,
          title: row.title,
          snippet: ideaSnippetFromText(row.text),
          cover: rowCover(row),
          updatedAt: row.updatedAt.getTime(),
        },
        score,
      });
    }
  }
  scored.sort(
    (a, b) => b.score - a.score || b.idea.updatedAt - a.idea.updatedAt,
  );
  return scored.slice(0, MAX_FIND_RESULTS);
}

export type ListIdeasPageOptions = {
  limit: number;
  cursor?: string | null;
  folderId?: string;
  /** Leave out ideas in this folder (unfiled ones stay). */
  notInFolderId?: string;
  query?: string;
};

/**
 * One page of ideas for the feed, `updatedAt desc, id desc`, strictly past
 * the cursor (`<ISO updatedAt>_<id>`, parsed like the links cursor). Returns
 * up to `limit` rows; the caller asks for one extra to learn if more remain.
 */
export async function listIdeasPage(
  userId: string,
  opts: ListIdeasPageOptions,
): Promise<IdeaItem[]> {
  const { limit, cursor, folderId, notInFolderId, query } = opts;
  const and: Prisma.IdeaWhereInput[] = [];
  if (notInFolderId !== undefined) {
    // `not` alone would also drop unfiled ideas (SQL NULL comparison).
    and.push({ OR: [{ folderId: null }, { folderId: { not: notInFolderId } }] });
  }
  // Cut like the links' search (`MAX_LINK_SEARCH_QUERY_LENGTH`).
  const q = query?.trim().slice(0, MAX_LINK_SEARCH_QUERY_LENGTH);
  if (q) {
    and.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { text: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  const position = parseLinksCursor(cursor ?? null);
  if (position?.id) {
    and.push({
      OR: [
        { updatedAt: { lt: position.createdAt } },
        { updatedAt: position.createdAt, id: { lt: position.id } },
      ],
    });
  } else if (position) {
    and.push({ updatedAt: { lt: position.createdAt } });
  }
  const rows = await prisma.idea.findMany({
    where: {
      userId,
      ...(folderId !== undefined && { folderId }),
      ...(and.length > 0 && { AND: and }),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: limit,
    // Never `content` (up to 256 KB each): the cover has its own columns.
    select: {
      id: true,
      title: true,
      text: true,
      coverUrl: true,
      coverWidth: true,
      coverHeight: true,
      folderId: true,
      updatedAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    snippet: ideaSnippetFromText(row.text),
    cover: rowCover(row),
    folderId: row.folderId,
    updatedAt: row.updatedAt,
  }));
}
