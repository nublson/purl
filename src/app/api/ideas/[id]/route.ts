import { deleteIdea, getIdea, ideaMentionLinks, moveIdea, updateIdea, validate } from "@/lib/ideas";
import {
  ideaJson,
  ideaNoContent,
  mapIdeaError,
  parseIdeaFolderId,
  parseIdeaTitle,
  readIdeaContent,
  requireIdeasUser,
} from "@/lib/ideas-route";
import { mapFolderError } from "@/lib/folder-errors";
import { LINKS_ORIGIN_HEADER, parseLinksOrigin } from "@/lib/realtime-constants";
import { broadcastLinksChanged } from "@/lib/realtime-broadcast";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Context) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;

  const idea = await getIdea(userId, id);
  if (!idea) return ideaJson({ error: "Not found" }, 404);

  return ideaJson({ idea, links: await ideaMentionLinks(userId, idea.content) });
}

export async function PATCH(request: NextRequest, context: Context) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;

  const parsed = await readIdeaContent(request);
  if (parsed instanceof NextResponse) return parsed;

  const folderId = parseIdeaFolderId(parsed.folderId);
  if (folderId instanceof NextResponse) return folderId;
  const title = parseIdeaTitle(parsed.title, "title" in parsed);
  if (title instanceof NextResponse) return title;

  try {
    let idea;
    // Only what changes the idea's row in a list (its folder, its title, its
    // cover) is broadcast: content-only autosaves would reload every open tab on each
    // keystroke pause. Other tabs pick up a new snippet on their next reload.
    let listChanged = false;
    // A rejected request writes nothing: validate the content before moving.
    if (parsed.content !== undefined) validate(parsed.content, true);
    if (folderId !== undefined) {
      const { previousFolderId } = await moveIdea(userId, id, folderId);
      if (previousFolderId !== folderId) listChanged = true;
    }
    if (parsed.content === undefined && title === undefined && folderId !== undefined) {
      idea = await getIdea(userId, id);
      if (!idea) return ideaJson({ error: "Not found" }, 404);
    } else {
      const updated = await updateIdea(userId, id, {
        ...(parsed.content !== undefined && { content: parsed.content }),
        ...(title !== undefined && { title }),
      });
      idea = updated.idea;
      if (updated.listChanged) listChanged = true;
    }
    if (listChanged) {
      broadcastLinksChanged(
        userId,
        parseLinksOrigin(request.headers.get(LINKS_ORIGIN_HEADER)),
      );
    }
    return ideaJson({ idea });
  } catch (e) {
    const mapped = mapIdeaError(e) ?? mapFolderError(e);
    if (mapped) return mapped;
    throw e;
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;

  try {
    await deleteIdea(userId, id);
    broadcastLinksChanged(
      userId,
      parseLinksOrigin(request.headers.get(LINKS_ORIGIN_HEADER)),
    );
    return ideaNoContent();
  } catch (e) {
    const mapped = mapIdeaError(e);
    if (mapped) return mapped;
    throw e;
  }
}
