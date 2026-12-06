import { randomUUID } from "node:crypto";
import { Pool } from "pg";

/**
 * Direct database access for seeding and cleanup, through plain `pg` rather
 * than the app's generated Prisma client: that client is an ES module with
 * circular imports, which Playwright's CommonJS test loader can't load.
 * playwright.config.ts has already checked DATABASE_URL points at a local
 * database. Tables and columns follow prisma/schema.prisma (`@@map` names,
 * camelCase columns); ids and timestamps Prisma would fill in are set here.
 */
export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export type TestUser = { id: string; email: string; username: string };

/**
 * Creates (or reuses) a `@purl.test` user. `.test` is a reserved domain
 * (RFC 2606), so these can never collide with a real account. Sign-in is
 * OAuth-only, so there's no credential account: tests get a session through
 * `sessionCookies` instead.
 */
export async function createTestUser(email: string, name: string): Promise<TestUser> {
  const username = `e2e-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const { rows } = await pool.query<TestUser>(
    `INSERT INTO "users" ("id", "name", "email", "emailVerified", "username", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, true, $4, now(), now())
     ON CONFLICT ("email") DO UPDATE SET "name" = EXCLUDED."name", "updatedAt" = now()
     RETURNING "id", "email", "username"`,
    [randomUUID(), name, email, username],
  );
  return rows[0];
}

/** Removes the user's links, folders and ideas, so each test starts empty. */
export async function resetTestUserData(userId: string): Promise<void> {
  await pool.query(`DELETE FROM "ideas" WHERE "userId" = $1`, [userId]);
  await pool.query(`DELETE FROM "links" WHERE "userId" = $1`, [userId]);
  await pool.query(`DELETE FROM "folders" WHERE "userId" = $1`, [userId]);
  await pool.query(`DELETE FROM "username_redirects" WHERE "userId" = $1`, [userId]);
  // The layout is saved on the account: every test starts in the list,
  // without folder tags.
  await pool.query(
    `UPDATE "users" SET "linkView" = 'LIST', "showFolderTags" = false, "playVideos" = true, "startPage" = 'HOME' WHERE "id" = $1`,
    [userId],
  );
}

/** Deletes the user; links, folders, sessions and accounts cascade. */
export async function deleteTestUser(userId: string): Promise<void> {
  await pool.query(`DELETE FROM "users" WHERE "id" = $1`, [userId]);
}

/** Inserts a link row directly: no metadata fetch, no outbound HTTP. */
export async function seedLink(
  userId: string,
  {
    url,
    title,
    description,
    folderId,
    contentType,
    thumbnail,
    mimeType,
    width,
    height,
    duration,
    fileKey,
    fileSize,
    embed,
    createdAt,
  }: {
    url: string;
    title?: string;
    description?: string;
    folderId?: string;
    contentType?: "WEB" | "YOUTUBE" | "PDF" | "AUDIO" | "IMAGE" | "VIDEO";
    thumbnail?: string;
    mimeType?: string;
    width?: number;
    height?: number;
    duration?: number;
    fileKey?: string;
    fileSize?: number;
    /** Shown live (the owner turned on "Show live"). */
    embed?: boolean;
    /** When it was saved (default: now). */
    createdAt?: Date;
  },
): Promise<string> {
  const domain = new URL(url).hostname;
  const id = randomUUID();
  await pool.query(
    `INSERT INTO "links" ("id", "url", "title", "description", "favicon", "domain", "userId", "folderId", "contentType", "thumbnail", "mimeType", "width", "height", "duration", "fileKey", "fileSize", "embed", "createdAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, COALESCE($18, now()))`,
    [
      id,
      url,
      title ?? domain,
      description ?? null,
      `https://${domain}/favicon.ico`,
      domain,
      userId,
      folderId ?? null,
      contentType ?? "WEB",
      thumbnail ?? null,
      mimeType ?? null,
      width ?? null,
      height ?? null,
      duration ?? null,
      fileKey ?? null,
      fileSize ?? null,
      embed ?? false,
      createdAt ?? null,
    ],
  );
  return id;
}

/**
 * Inserts an idea row directly. `text` is its plain text: the first line is
 * the title (unless `title` says otherwise), the rest the snippet. The
 * document is one paragraph per line, as the editor writes it.
 */
export async function seedIdea(
  userId: string,
  {
    text,
    title,
    folderId,
    updatedAt,
    content: doc,
    cover,
  }: {
    text: string;
    /** The cover columns, as a save of an image-first idea writes them. */
    cover?: { url: string; width?: number; height?: number };
    /** The document, when it's more than one paragraph per line (media). */
    content?: object;
    title?: string | null;
    folderId?: string;
    /** When it was last edited (default: now). */
    updatedAt?: Date;
  },
): Promise<string> {
  const id = randomUUID();
  const lines = text.split("\n");
  const content = doc ?? {
    type: "doc",
    content: lines.map((line) => ({
      type: "paragraph",
      ...(line ? { content: [{ type: "text", text: line }] } : {}),
    })),
  };
  const firstLine = lines.find((line) => line.trim() !== "")?.trim() ?? null;
  await pool.query(
    `INSERT INTO "ideas" ("id", "userId", "title", "text", "content", "folderId", "createdAt", "updatedAt", "coverUrl", "coverWidth", "coverHeight")
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, now()), COALESCE($7, now()), $8, $9, $10)`,
    [
      id,
      userId,
      title === undefined ? firstLine : title,
      text,
      JSON.stringify(content),
      folderId ?? null,
      updatedAt ?? null,
      cover?.url ?? null,
      cover?.width ?? null,
      cover?.height ?? null,
    ],
  );
  return id;
}

export async function seedFolder(
  userId: string,
  {
    name,
    slug,
    emoji,
    description,
    isPublic = false,
    view = null,
  }: {
    name: string;
    slug: string;
    emoji?: string;
    description?: string;
    isPublic?: boolean;
    /** The folder's own view; null (the default) follows the account's. */
    view?: "LIST" | "GRID" | null;
  },
): Promise<string> {
  const id = randomUUID();
  await pool.query(
    // Last in the user's order, like a folder created in the app.
    `INSERT INTO "folders" ("id", "name", "slug", "emoji", "description", "isPublic", "userId", "position", "linkView", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7,
       (SELECT COALESCE(MAX("position"), 0) + 1 FROM "folders" WHERE "userId" = $7), $8, now())`,
    [id, name, slug, emoji ?? null, description ?? null, isPublic, userId, view],
  );
  return id;
}

/** Shares or unshares a folder directly (for signed-out tests). */
export async function setFolderPublic(folderId: string, isPublic: boolean): Promise<void> {
  await pool.query(`UPDATE "folders" SET "isPublic" = $2 WHERE "id" = $1`, [folderId, isPublic]);
}

/** Sets an account's view directly (`User.linkView`). */
export async function setAccountView(userId: string, view: "LIST" | "GRID"): Promise<void> {
  await pool.query(`UPDATE "users" SET "linkView" = $2 WHERE "id" = $1`, [userId, view]);
}
