import "server-only";

import { auth } from "@/lib/auth";
import { parseLinkIds } from "@/lib/bulk-links";
import { LimitError } from "@/lib/entitlements";
import {
  createFolder,
  deleteFolder,
  FolderDescriptionError,
  FolderEmojiError,
  FolderLimitError,
  FolderNameError,
  FolderNotFoundError,
  FolderUpdateEmptyError,
  getFolderById,
  InvalidFolderOrderError,
  reorderFolders,
  listFoldersForUser,
  updateFolder,
} from "@/lib/folders";
import { toApiFolder } from "@/lib/folder-api";
import {
  countLinksForUser,
  createLinkForUser,
  deleteLinksForUser,
  listLinksForResource,
  listLinksForUser,
  moveLinkToFolder,
  moveLinksToFolder,
  readLinkForUser,
} from "@/lib/links";
import { MAX_BULK_LINK_IDS } from "@/lib/limits";
import { SAVE_SCOPE } from "@/lib/oauth-scopes";
import { API_KEY_PREFIX } from "@/lib/api-key-getter";
import { broadcastLinksChanged } from "@/lib/realtime-broadcast";
import { serializeLink } from "@/lib/serialize-link";
import { isValidUrl } from "@/utils/url";
import { formatFolderLabel } from "@/lib/folder-display";
import {
  ALL_LINKS_NAME,
  ALL_LINKS_URI,
  FOLDER_URI_TEMPLATE,
  allLinksDescription,
  folderResourceDescription,
  folderResourceUri,
  renderAllLinksResource,
  renderFolderResource,
} from "@/lib/mcp-resources";
import {
  ResourceNotFoundError,
  ResourceTemplate,
  type AuthInfo,
  type McpServer,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import { z } from "zod";

const contentTypeSchema = z
  .enum(["WEB", "YOUTUBE", "PDF", "AUDIO", "IMAGE", "VIDEO"])
  .describe("Filter by content type");

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

/** Resolves the authenticated user id placed on the auth context by {@link verifyToken}. */
export function getUserId(ctx: { http?: { authInfo?: AuthInfo } }): string {
  const userId = ctx.http?.authInfo?.extra?.userId;
  if (typeof userId !== "string" || !userId) {
    throw new Error("Unauthorized");
  }
  return userId;
}

export function jsonContent(data: unknown): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

export function errorContent(message: string): ToolResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

export async function saveLinkTool(
  userId: string,
  url: string,
  folderId?: string,
): Promise<ToolResult> {
  const trimmed = url.trim();
  if (!trimmed || !isValidUrl(trimmed)) {
    return errorContent("Invalid or missing URL.");
  }
  try {
    // A falsy `folderId` (omitted or "") means "no folder".
    const link = folderId
      ? await createLinkForUser(userId, trimmed, { folderId })
      : await createLinkForUser(userId, trimmed);
    broadcastLinksChanged(link.userId);
    return jsonContent({ ...serializeLink(link), moved: link.moved });
  } catch (e) {
    if (e instanceof LimitError) {
      return errorContent(`Limit reached: ${e.message}`);
    }
    if (e instanceof FolderNotFoundError) {
      return errorContent("Folder not found");
    }
    throw e;
  }
}

export type ListSavedItemsArgs = {
  contentType?: string;
  limit?: number;
  cursor?: string;
  folderId?: string;
};

export async function listSavedItemsTool(
  userId: string,
  args: ListSavedItemsArgs,
): Promise<ToolResult> {
  try {
    const result = await listLinksForUser(userId, {
      limit: args.limit ?? 50,
      cursor: args.cursor ?? null,
      contentType: args.contentType ?? null,
      // An empty `folderId` means "no folder filter", same as omitting it.
      folderId: args.folderId || undefined,
    });
    return jsonContent({
      data: result.links.map(serializeLink),
      nextCursor: result.nextCursor,
    });
  } catch (e) {
    if (e instanceof FolderNotFoundError) {
      return errorContent("Folder not found");
    }
    throw e;
  }
}

export async function listFoldersTool(userId: string): Promise<ToolResult> {
  const folders = await listFoldersForUser(userId);
  return jsonContent(folders.map(toApiFolder));
}

/**
 * Folder errors a tool should report to the model (validation, cap, not
 * found) rather than throw; `null` for anything unexpected.
 */
function folderErrorContent(e: unknown): ToolResult | null {
  if (e instanceof FolderLimitError) {
    return errorContent(`Limit reached: ${e.message}`);
  }
  if (e instanceof FolderNotFoundError) {
    return errorContent("Folder not found");
  }
  if (e instanceof InvalidFolderOrderError) {
    return errorContent(`${e.message} Call list_folders for the current ids.`);
  }
  if (
    e instanceof FolderNameError ||
    e instanceof FolderEmojiError ||
    e instanceof FolderDescriptionError ||
    e instanceof FolderUpdateEmptyError
  ) {
    return errorContent(e.message);
  }
  return null;
}

export type CreateFolderArgs = {
  name: string;
  emoji?: string;
  description?: string;
};

export async function createFolderTool(
  userId: string,
  args: CreateFolderArgs,
): Promise<ToolResult> {
  try {
    const folder = await createFolder(
      userId,
      args.name,
      args.emoji,
      args.description,
    );
    broadcastLinksChanged(userId);
    return jsonContent(toApiFolder(folder));
  } catch (e) {
    const content = folderErrorContent(e);
    if (content) return content;
    throw e;
  }
}

export type UpdateFolderArgs = {
  folderId: string;
  name?: string;
  emoji?: string | null;
  description?: string | null;
  isPublic?: boolean;
};

export async function updateFolderTool(
  userId: string,
  { folderId, ...input }: UpdateFolderArgs,
): Promise<ToolResult> {
  try {
    const folder = await updateFolder(userId, folderId, input);
    broadcastLinksChanged(userId);
    return jsonContent(toApiFolder(folder));
  } catch (e) {
    const content = folderErrorContent(e);
    if (content) return content;
    throw e;
  }
}

export async function reorderFoldersTool(
  userId: string,
  ids: string[],
): Promise<ToolResult> {
  try {
    const folders = await reorderFolders(userId, ids);
    broadcastLinksChanged(userId);
    return jsonContent(folders.map(toApiFolder));
  } catch (e) {
    const content = folderErrorContent(e);
    if (content) return content;
    throw e;
  }
}

export async function deleteFolderTool(
  userId: string,
  folderId: string,
  deleteLinks = false,
): Promise<ToolResult> {
  try {
    // Link tools stay links-only: ideas deleted with it aren't reported.
    const { deletedLinks } = await deleteFolder(userId, folderId, {
      withLinks: deleteLinks,
    });
    broadcastLinksChanged(userId);
    return jsonContent({ deletedLinks });
  } catch (e) {
    const content = folderErrorContent(e);
    if (content) return content;
    throw e;
  }
}

export async function moveLinkTool(
  userId: string,
  linkId: string,
  folderId: string | null,
): Promise<ToolResult> {
  try {
    // `null` or "" takes the link out of its folder.
    const link = await moveLinkToFolder(userId, linkId, folderId || null);
    if (!link) return errorContent("Not found.");
    broadcastLinksChanged(userId);
    return jsonContent(serializeLink(link));
  } catch (e) {
    if (e instanceof FolderNotFoundError) {
      return errorContent("Folder not found");
    }
    throw e;
  }
}

export async function moveLinksTool(
  userId: string,
  linkIds: string[],
  folderId: string | null,
): Promise<ToolResult> {
  const ids = parseLinkIds(linkIds);
  if (!ids.ok) return errorContent(ids.error);
  try {
    // `null` or "" takes the links out of their folders.
    const result = await moveLinksToFolder(userId, ids.ids, folderId || null);
    if (result.moved.length > 0) broadcastLinksChanged(userId);
    return jsonContent(result);
  } catch (e) {
    if (e instanceof FolderNotFoundError) {
      return errorContent("Folder not found");
    }
    throw e;
  }
}

export async function getLinkTool(
  userId: string,
  id: string,
): Promise<ToolResult> {
  const link = await readLinkForUser(userId, id);
  if (!link) return errorContent("Not found.");
  return jsonContent(serializeLink(link));
}

/** Permanently deletes one of the user's links. Someone else's id is "not found". */
export async function deleteLinkTool(
  userId: string,
  id: string,
): Promise<ToolResult> {
  const deleted = await deleteLinksForUser(userId, [id]);
  if (deleted === 0) return errorContent("Not found.");
  broadcastLinksChanged(userId);
  return jsonContent({ deleted: true, id });
}

/**
 * A tool's title and hints, the same title on both (Claude's connector
 * directory asks every tool for a title and its read-only or destructive
 * hint). Purl's tools only touch the user's own library, except save_link,
 * which fetches the page it saves.
 */
export function toolLabel(title: string, hints: Omit<ToolAnnotations, "title">) {
  return { title, annotations: { title, ...hints } };
}

/** Registers Purl's MCP tools on the given server instance. */
export function registerPurlTools(server: McpServer): void {
  server.registerTool(
    "save_link",
    {
      ...toolLabel("Save link", { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }),
      description:
        "Save a URL (web page, PDF, YouTube video, audio, image or video file) to the user's library.",
      inputSchema: z.object({
        url: z.string().describe("The URL to save"),
        folderId: z
          .string()
          .optional()
          .describe("Folder id from list_folders to save into"),
      }),
    },
    async ({ url, folderId }, ctx) => saveLinkTool(getUserId(ctx), url, folderId),
  );

  server.registerTool(
    "list_saved_items",
    {
      ...toolLabel("List saved items", { readOnlyHint: true, openWorldHint: false }),
      description:
        "List the user's saved items (metadata only, newest first). Supports an optional type filter and cursor pagination.",
      inputSchema: z.object({
        contentType: contentTypeSchema.optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Maximum number of items to return (1-100, default 50)"),
        cursor: z
          .string()
          .optional()
          .describe(
            "Pagination cursor taken from a previous response's nextCursor",
          ),
        folderId: z
          .string()
          .optional()
          .describe("Folder id from list_folders to filter by"),
      }),
    },
    async (args, ctx) => listSavedItemsTool(getUserId(ctx), args),
  );

  server.registerTool(
    "get_link",
    {
      ...toolLabel("Get link", { readOnlyHint: true, openWorldHint: false }),
      description:
        "Fetch a single saved item by its id.",
      inputSchema: z.object({
        id: z.string().describe("The link id"),
      }),
    },
    async ({ id }, ctx) => getLinkTool(getUserId(ctx), id),
  );

  server.registerTool(
    "delete_link",
    {
      ...toolLabel("Delete link", { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }),
      description:
        "Permanently delete one saved link by its id. This can't be undone. Use move_link to take a link out of a folder without deleting it.",
      inputSchema: z.object({
        id: z.string().describe("The link id"),
      }),
    },
    async ({ id }, ctx) => deleteLinkTool(getUserId(ctx), id),
  );

  server.registerTool(
    "list_folders",
    {
      ...toolLabel("List folders", { readOnlyHint: true, openWorldHint: false }),
      description:
        "List the user's folders (collections of saved links) in the user's order, with id, name, emoji, description, link count and position",
    },
    async (ctx) => listFoldersTool(getUserId(ctx)),
  );

  server.registerTool(
    "create_folder",
    {
      ...toolLabel("Create folder", { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }),
      description:
        "Create a folder to group saved links. Names are unique per user (case-insensitive).",
      inputSchema: z.object({
        name: z.string().describe("Folder name (up to 60 characters)"),
        emoji: z
          .string()
          .optional()
          .describe("A single emoji for the folder (defaults to 🦪)"),
        description: z
          .string()
          .optional()
          .describe("Optional description (up to 160 characters)"),
      }),
    },
    async (args, ctx) => createFolderTool(getUserId(ctx), args),
  );

  server.registerTool(
    "update_folder",
    {
      ...toolLabel("Update folder", { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }),
      description:
        "Rename a folder, change its emoji or description, or share it publicly (isPublic: true makes it readable by anyone at purl.live/@username/folder-slug, not indexed by search engines). Omitted fields are left unchanged.",
      inputSchema: z.object({
        folderId: z.string().describe("Folder id from list_folders"),
        name: z.string().optional().describe("New name (up to 60 characters)"),
        emoji: z
          .string()
          .nullable()
          .optional()
          .describe("A single emoji; null or an empty string resets it to the default"),
        description: z
          .string()
          .nullable()
          .optional()
          .describe("Up to 160 characters; null or an empty string clears it"),
        isPublic: z
          .boolean()
          .optional()
          .describe("Share the folder publicly (true) or make it private again (false)"),
      }),
    },
    async (args, ctx) => updateFolderTool(getUserId(ctx), args),
  );

  server.registerTool(
    "delete_folder",
    {
      ...toolLabel("Delete folder", { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }),
      description:
        "Delete a folder. Its links are kept (moved out of the folder) unless deleteLinks is true, which permanently deletes them too.",
      inputSchema: z.object({
        folderId: z.string().describe("Folder id from list_folders"),
        deleteLinks: z
          .boolean()
          .optional()
          .describe("Also permanently delete the folder's links (default false)"),
      }),
    },
    async ({ folderId, deleteLinks }, ctx) =>
      deleteFolderTool(getUserId(ctx), folderId, deleteLinks),
  );

  server.registerTool(
    "reorder_folders",
    {
      ...toolLabel("Reorder folders", { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }),
      description:
        "Set the order of the user's folders. Pass every folder id from list_folders, in the new order; the list must contain each folder exactly once.",
      inputSchema: z.object({
        ids: z.array(z.string()).describe("All folder ids, first to last"),
      }),
    },
    async ({ ids }, ctx) => reorderFoldersTool(getUserId(ctx), ids),
  );

  server.registerTool(
    "move_link",
    {
      ...toolLabel("Move link", { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }),
      description:
        "Move a saved link into a folder, or take it out of its folder.",
      inputSchema: z.object({
        linkId: z.string().describe("The link id"),
        folderId: z
          .string()
          .nullable()
          .describe("Folder id from list_folders; null or an empty string removes the link from its folder"),
      }),
    },
    async ({ linkId, folderId }, ctx) =>
      moveLinkTool(getUserId(ctx), linkId, folderId),
  );

  server.registerTool(
    "move_links",
    {
      ...toolLabel("Move links", { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }),
      description:
        `Move several saved links into a folder at once, or take them out of their folders (up to ${MAX_BULK_LINK_IDS} per call). Returns the moved links with their previous folder, and any ids that weren't found.`,
      inputSchema: z.object({
        linkIds: z.array(z.string()).describe("The link ids"),
        folderId: z
          .string()
          .nullable()
          .describe("Folder id from list_folders; null or an empty string removes the links from their folders"),
      }),
    },
    async ({ linkIds, folderId }, ctx) =>
      moveLinksTool(getUserId(ctx), linkIds, folderId),
  );
}

/** Verifies a `purl_…` API key via the apiKey plugin. */
async function verifyApiKeyToken(
  req: Request,
  bearerToken: string,
): Promise<AuthInfo | undefined> {
  let result: Awaited<ReturnType<typeof auth.api.verifyApiKey>>;
  try {
    result = await auth.api.verifyApiKey({
      body: { key: bearerToken },
      headers: req.headers,
    });
  } catch (err) {
    console.error("MCP API key verification failed:", err);
    return undefined;
  }
  if (!result.valid || !result.key) return undefined;
  return {
    token: bearerToken,
    clientId: result.key.id,
    scopes: [],
    extra: { userId: result.key.referenceId },
  };
}

/**
 * Reads the OAuth access token behind a request (Better Auth's mcp plugin):
 * the user, client and scopes, or undefined when it is missing or expired.
 * No scope policy: callers decide what a token's scopes allow.
 */
export async function readOAuthSession(
  req: Request,
): Promise<AuthInfo | undefined> {
  let session: Awaited<ReturnType<typeof auth.api.getMcpSession>>;
  try {
    session = await auth.api.getMcpSession({
      request: req,
      headers: req.headers,
      asResponse: false,
    });
  } catch (err) {
    console.error("MCP OAuth token verification failed:", err);
    return undefined;
  }
  if (!session?.userId) return undefined;
  // getMcpSession does a raw DB lookup by access token with no expiry filter
  // of its own — this is the only expiry check in the auth path. Guard
  // against a malformed/missing timestamp failing open (NaN < anything is
  // false, which would otherwise treat a bad value as "not expired").
  const expiresAt = new Date(session.accessTokenExpiresAt).getTime();
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return undefined;
  }
  return {
    token: session.accessToken,
    clientId: session.clientId,
    scopes: session.scopes ? session.scopes.split(" ").filter(Boolean) : [],
    extra: { userId: session.userId },
  };
}

/**
 * Validates the `Authorization: Bearer …` header, accepting either a
 * `purl_…` API key or an OAuth access token issued via the mcp plugin's
 * Connect flow, and attaches the owning user id to the request auth context.
 *
 * The prefix decides the path: OAuth access tokens never start with `purl_`,
 * and asking the apiKey plugin about one makes Better Auth log
 * `INVALID_API_KEY` on every OAuth request (noise in Sentry).
 */
export async function verifyToken(
  req: Request,
  bearerToken?: string,
): Promise<AuthInfo | undefined> {
  if (!bearerToken) return undefined;
  if (bearerToken.startsWith(API_KEY_PREFIX)) {
    return verifyApiKeyToken(req, bearerToken);
  }
  const info = await readOAuthSession(req);
  // Save-only tokens (links:save, alone or mixed with other scopes) are for
  // the save endpoint; they must never reach the MCP tools.
  if (info?.scopes.includes(SAVE_SCOPE)) return undefined;
  return info;
}

const MARKDOWN = "text/markdown";

/**
 * Publishes "All links" and one resource per folder, read-only, for clients'
 * attach menus. Both are templates (a fixed resource and a template with the
 * same URI would be listed twice); All links is registered first so it lists
 * first.
 */
export function registerPurlResources(server: McpServer): void {
  server.registerResource(
    "all_links",
    new ResourceTemplate(ALL_LINKS_URI, {
      list: async (ctx) => {
        const userId = getUserId(ctx);
        const count = await countLinksForUser(userId);
        return {
          resources: [
            {
              uri: ALL_LINKS_URI,
              name: ALL_LINKS_NAME,
              title: ALL_LINKS_NAME,
              description: allLinksDescription(count),
              mimeType: MARKDOWN,
            },
          ],
        };
      },
    }),
    { title: ALL_LINKS_NAME, mimeType: MARKDOWN },
    async (uri, _variables, ctx) => {
      const userId = getUserId(ctx);
      const links = await listLinksForResource(userId, {});
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: MARKDOWN,
            text: renderAllLinksResource(links, new Date()),
          },
        ],
      };
    },
  );

  server.registerResource(
    "folder",
    new ResourceTemplate(FOLDER_URI_TEMPLATE, {
      list: async (ctx) => {
        const userId = getUserId(ctx);
        const folders = await listFoldersForUser(userId);
        return {
          resources: folders.map((folder) => {
            const label = formatFolderLabel(folder);
            return {
              uri: folderResourceUri(folder.id),
              name: label,
              title: label,
              description: folderResourceDescription(folder),
              mimeType: MARKDOWN,
            };
          }),
        };
      },
    }),
    { title: "Purl folder", mimeType: MARKDOWN },
    async (uri, { folderId }, ctx) => {
      const userId = getUserId(ctx);
      const id = String(folderId);
      const folder = await getFolderById(userId, id);
      if (!folder) {
        throw new ResourceNotFoundError(uri.href, "Folder not found");
      }
      const links = await listLinksForResource(userId, { folderId: id });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: MARKDOWN,
            text: renderFolderResource(folder, links, new Date()),
          },
        ],
      };
    },
  );
}
