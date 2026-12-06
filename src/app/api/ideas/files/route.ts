import { LimitError } from "@/lib/entitlements";
import { createIdeaFileForUser, parseIdeaFileInput } from "@/lib/idea-files";
import { ideaJson, requireIdeasUser } from "@/lib/ideas-route";
import { InvalidUploadError, uploadsEnabled } from "@/lib/uploads";
import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";

/**
 * `{ file }`: the browser put a file for an idea's text in Blob and asks for
 * its row (`createIdeaFileForUser`). Not a pearl: nothing is broadcast and
 * the feed never shows it. Rate-limited in the proxy with the uploads' row
 * requests (`uploads_row`).
 */
export async function POST(request: NextRequest) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  if (!uploadsEnabled()) {
    return ideaJson(
      { error: "Uploads aren't available here", code: "UPLOADS_UNAVAILABLE" },
      503,
    );
  }

  let body: { file?: unknown } | null;
  try {
    body = await request.json();
  } catch {
    return ideaJson({ error: "Invalid JSON body" }, 400);
  }
  const input = parseIdeaFileInput(body?.file);
  if (!input) {
    return ideaJson({ error: "Invalid upload", code: "INVALID_UPLOAD" }, 400);
  }

  try {
    return ideaJson({ file: await createIdeaFileForUser(userId, input) }, 201);
  } catch (e) {
    if (e instanceof InvalidUploadError) {
      return ideaJson({ error: e.message, code: "INVALID_UPLOAD" }, 400);
    }
    if (e instanceof LimitError) {
      return ideaJson(
        { error: e.message, code: "LIMIT_REACHED", feature: e.feature },
        403,
      );
    }
    throw e;
  }
}
