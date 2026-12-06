import "server-only";

import { ideasEnabledFor } from "@/lib/ideas-access";
import { IdeaContentError, IdeaLimitError, IdeaNotFoundError } from "@/lib/ideas";
import { normalizeIdeaTitle } from "@/lib/ideas-shared";
import { MAX_IDEA_TITLE_LENGTH } from "@/lib/limits";
import { getBrowserSessionUserId } from "@/lib/require-browser-session";
import { NextResponse } from "next/server";

const NO_STORE = { "Cache-Control": "no-store" };

/** JSON response that is never cached. */
export function ideaJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function ideaNoContent(): NextResponse {
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}

/**
 * Session + access switch for the ideas routes. Returns the user id, or the
 * response to send: 401 without a session, 404 when Ideas is off for the user
 * (before any ideas code runs).
 */
export async function requireIdeasUser(): Promise<string | NextResponse> {
  const userId = await getBrowserSessionUserId();
  if (!userId) return ideaJson({ error: "Unauthorized" }, 401);
  if (!ideasEnabledFor(userId)) return ideaJson({ error: "Not found" }, 404);
  return userId;
}

/** Maps the ideas errors to responses; null for anything else. */
export function mapIdeaError(e: unknown): NextResponse | null {
  if (e instanceof IdeaContentError) {
    return ideaJson({ error: e.message, code: e.code }, 400);
  }
  if (e instanceof IdeaLimitError) {
    return ideaJson(
      { error: e.message, code: "LIMIT_REACHED", feature: e.feature },
      403,
    );
  }
  if (e instanceof IdeaNotFoundError) {
    return ideaJson({ error: "Not found" }, 404);
  }
  return null;
}

/** The fields of a JSON object body, or a 400 response for anything else. */
export async function readIdeaContent(
  request: Request,
): Promise<
  | { content: unknown; title?: unknown; clientId?: unknown; folderId?: unknown }
  | NextResponse
> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return ideaJson({ error: "Invalid JSON body" }, 400);
  }
  // A string, number, boolean, array or null is valid JSON but no body.
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return ideaJson({ error: "Invalid JSON body" }, 400);
  }
  const fields = body as {
    content?: unknown;
    title?: unknown;
    clientId?: unknown;
    folderId?: unknown;
  };
  return {
    content: fields.content,
    // Kept apart from a missing key: omitted means "leave the title alone".
    ...("title" in fields ? { title: fields.title } : {}),
    clientId: fields.clientId,
    folderId: fields.folderId,
  };
}

export const MAX_IDEA_CLIENT_ID_LENGTH = 64;

/**
 * The optional `clientId` of a create: null when absent, else a non-empty
 * string of at most 64 characters, or a 400 response.
 */
export function parseIdeaClientId(value: unknown): string | null | NextResponse {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_IDEA_CLIENT_ID_LENGTH
  ) {
    return ideaJson(
      { error: "clientId must be a string of 1 to 64 characters", code: "INVALID_CLIENT_ID" },
      400,
    );
  }
  return value;
}

/**
 * The optional `folderId`: `undefined` when absent, null to unfile, else a
 * non-empty string, or a 400 response.
 */
export function parseIdeaFolderId(
  value: unknown,
): string | null | undefined | NextResponse {
  if (value === undefined || value === null) return value;
  if (typeof value !== "string" || value.length === 0) {
    return ideaJson({ error: "Invalid folder" }, 400);
  }
  return value;
}

/**
 * The optional `title`: `undefined` when the body leaves it out (unchanged),
 * `null` for `null` or blank (cleared), else the normalized title; a
 * non-string or one over `MAX_IDEA_TITLE_LENGTH` is a 400 `INVALID_TITLE`.
 */
export function parseIdeaTitle(
  value: unknown,
  present: boolean,
): string | null | undefined | NextResponse {
  if (!present) return undefined;
  if (value === null) return null;
  const title = typeof value === "string" ? normalizeIdeaTitle(value) : undefined;
  if (title === undefined || (title !== null && title.length > MAX_IDEA_TITLE_LENGTH)) {
    return ideaJson(
      {
        error: `Titles can be up to ${MAX_IDEA_TITLE_LENGTH} characters.`,
        code: "INVALID_TITLE",
      },
      400,
    );
  }
  return title;
}
