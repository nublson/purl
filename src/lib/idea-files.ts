import "server-only";

import { BlobNotFoundError, del, head } from "@vercel/blob";
import { assertCanStoreInTx, lockSaves } from "@/lib/entitlements";
import { ideaFileUrls, type IdeaDoc, type IdeaFileInfo } from "@/lib/ideas-shared";
import { IDEA_FILE_GRACE_MS } from "@/lib/limits";
import prisma, { type Prisma } from "@/lib/prisma";
import {
  checkFileBlob,
  InvalidUploadError,
  ownPathname,
  validUploadDimensions,
} from "@/lib/uploads";
import { isOwnBlobPathname } from "@/lib/uploads/blob-url";

/** What the browser sends once a file for an idea's text is in Blob. */
export type IdeaFileInput = IdeaFileInfo;

/** The body's `file` with the right field types, or null. */
export function parseIdeaFileInput(value: unknown): IdeaFileInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.url !== "string" || typeof raw.mimeType !== "string") return null;
  const numbers: (number | null)[] = [];
  for (const key of ["width", "height", "duration"] as const) {
    const n = raw[key] ?? null;
    if (n !== null && typeof n !== "number") return null;
    numbers.push(n);
  }
  const [width, height, duration] = numbers;
  return { url: raw.url, mimeType: raw.mimeType, width, height, duration };
}

function toInfo(row: {
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  duration: number | null;
}): IdeaFileInfo {
  return {
    url: row.url,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    duration: row.duration,
  };
}

/**
 * Records a file the browser put in Blob for an idea's text. Checked like a
 * pearl's upload (`createUploadForUser`): the user's own prefix, Purl's own
 * store (`head()` must answer with exactly this URL), the row window, an
 * allowed type matching the claim. The storage cap is checked under the
 * saves lock; the link cap doesn't apply (it's not a pearl). The row starts
 * unattached (`ideaId` null) until an idea saves with it (`syncIdeaFiles`).
 * A repeat of one blob returns its row. Any refusal after the head deletes
 * the blob, unless an idea file or one of the user's pearls already uses it.
 */
export async function createIdeaFileForUser(
  userId: string,
  input: IdeaFileInput,
): Promise<IdeaFileInfo> {
  if (!validUploadDimensions(input)) {
    throw new InvalidUploadError("Invalid upload dimensions");
  }
  const path = ownPathname(input.url, userId);
  if (!path) throw new InvalidUploadError("Invalid upload URL");

  let file: Awaited<ReturnType<typeof head>>;
  try {
    file = await head(input.url);
  } catch (error) {
    if (error instanceof BlobNotFoundError) {
      throw new InvalidUploadError("Upload not found");
    }
    throw error;
  }
  if (file.url !== input.url || !isOwnBlobPathname(file.pathname, userId)) {
    throw new InvalidUploadError("Invalid upload URL");
  }

  try {
    const { mimeType } = checkFileBlob(file, input.mimeType);
    const row = await prisma.$transaction(async (tx) => {
      await lockSaves(tx, userId);
      const existing = await tx.ideaFile.findUnique({
        where: { userId_fileKey: { userId, fileKey: file.pathname } },
      });
      if (existing) return existing;
      await assertCanStoreInTx(tx, userId, file.size);
      return tx.ideaFile.create({
        data: {
          userId,
          url: file.url,
          fileKey: file.pathname,
          fileSize: file.size,
          mimeType,
          width: input.width,
          height: input.height,
          duration: input.duration,
        },
      });
    });
    return toInfo(row);
  } catch (error) {
    try {
      // Either kind of row can hold the blob: an idea file saved by an
      // earlier request, or a pearl whose upload URL was sent here.
      const [kept, pearl] = await Promise.all([
        prisma.ideaFile.findFirst({
          where: { userId, fileKey: file.pathname },
          select: { id: true },
        }),
        prisma.link.findFirst({
          where: {
            userId,
            OR: [{ fileKey: file.pathname }, { url: file.url }, { thumbnail: file.url }],
          },
          select: { id: true },
        }),
      ]);
      if (!kept && !pearl) await del(file.url);
    } catch (cleanup) {
      console.error("[idea-files] couldn't delete the uploaded blob", cleanup);
    }
    throw error;
  }
}

/**
 * After an idea is saved with `doc`: the user's files it shows are in use
 * (no longer detached; adopted by this idea if no idea had them), and this
 * idea's files it no longer shows are detached from now. A file shown by
 * another idea too (copied over) stays with the idea it has; the sweep
 * checks every idea before deleting one.
 */
export async function syncIdeaFiles(
  db: Pick<Prisma.TransactionClient, "ideaFile">,
  userId: string,
  ideaId: string,
  doc: IdeaDoc,
  now: Date = new Date(),
): Promise<void> {
  const urls = ideaFileUrls(doc);
  if (urls.length > 0) {
    await db.ideaFile.updateMany({
      where: { userId, url: { in: urls }, ideaId: null },
      data: { ideaId },
    });
    await db.ideaFile.updateMany({
      where: { userId, url: { in: urls }, detachedAt: { not: null } },
      data: { detachedAt: null },
    });
  }
  await db.ideaFile.updateMany({
    where: { userId, ideaId, detachedAt: null, url: { notIn: urls } },
    data: { detachedAt: now },
  });
}

/**
 * The ideas' own per-user lock (its key space never meets the folder or
 * saves locks): idea writes take it, and so does the sweep while it decides
 * a file, so a save that shows a file again can't slip between the sweep's
 * check and its delete.
 */
export async function lockIdeas(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  userId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ideas:' || ${userId}))`;
}

/** Rows looked at per sweep run. */
const RELEASE_BATCH = 200;

/**
 * For the sweep: deletes idea-file rows no idea uses any more, so their
 * blobs become orphans the same run deletes. A row is a candidate once it
 * has been unattached (never saved into an idea, or its idea deleted) or
 * detached for `IDEA_FILE_GRACE_MS`. Each one is decided under its owner's
 * idea lock (`lockIdeas`), in one transaction: every idea of the owner is
 * searched for its URL, and a row still shown somewhere is adopted by that
 * idea instead; otherwise it goes, but only while it is still a candidate.
 * Returns how many rows went.
 */
export async function releaseUnusedIdeaFiles(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IDEA_FILE_GRACE_MS);
  const candidate = {
    OR: [
      { ideaId: null, createdAt: { lt: cutoff } },
      { detachedAt: { lt: cutoff } },
    ],
  };
  const candidates = await prisma.ideaFile.findMany({
    where: candidate,
    select: { id: true, userId: true, url: true },
    take: RELEASE_BATCH,
  });
  let released = 0;
  for (const row of candidates) {
    released += await prisma.$transaction(async (tx) => {
      await lockIdeas(tx, row.userId);
      const [using] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "ideas"
        WHERE "userId" = ${row.userId} AND strpos("content"::text, ${row.url}) > 0
        LIMIT 1`;
      if (using) {
        await tx.ideaFile.updateMany({
          where: { id: row.id },
          data: { ideaId: using.id, detachedAt: null },
        });
        return 0;
      }
      const { count } = await tx.ideaFile.deleteMany({ where: { id: row.id, ...candidate } });
      return count;
    });
  }
  return released;
}
