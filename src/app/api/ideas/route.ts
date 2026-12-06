import { createIdea, listIdeas } from "@/lib/ideas";
import {
  ideaJson,
  mapIdeaError,
  parseIdeaClientId,
  parseIdeaFolderId,
  parseIdeaTitle,
  readIdeaContent,
  requireIdeasUser,
} from "@/lib/ideas-route";
import { mapFolderError } from "@/lib/folder-errors";
import { LINKS_ORIGIN_HEADER, parseLinksOrigin } from "@/lib/realtime-constants";
import { broadcastLinksChanged } from "@/lib/realtime-broadcast";
import { NextRequest, NextResponse } from "next/server";

export async function GET(_request: NextRequest) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  return ideaJson({ ideas: await listIdeas(userId) });
}

export async function POST(request: NextRequest) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;

  const parsed = await readIdeaContent(request);
  if (parsed instanceof NextResponse) return parsed;
  const clientId = parseIdeaClientId(parsed.clientId);
  if (clientId instanceof NextResponse) return clientId;

  const folderId = parseIdeaFolderId(parsed.folderId);
  if (folderId instanceof NextResponse) return folderId;
  const title = parseIdeaTitle(parsed.title, "title" in parsed);
  if (title instanceof NextResponse) return title;

  try {
    // A repeated clientId answers the idea it already made, in the same shape.
    const idea = await createIdea(
      userId,
      { content: parsed.content, title: title ?? null },
      clientId,
      folderId ?? null,
    );
    broadcastLinksChanged(
      userId,
      parseLinksOrigin(request.headers.get(LINKS_ORIGIN_HEADER)),
    );
    return ideaJson({ idea }, 201);
  } catch (e) {
    const mapped = mapIdeaError(e) ?? mapFolderError(e);
    if (mapped) return mapped;
    throw e;
  }
}
