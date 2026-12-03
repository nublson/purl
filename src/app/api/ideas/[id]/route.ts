import {
  deleteIdea,
  getIdea,
  resolveIdeaMentions,
  updateIdea,
} from "@/lib/ideas";
import {
  ideaJson,
  ideaNoContent,
  mapIdeaError,
  readIdeaContent,
  requireIdeasUser,
} from "@/lib/ideas-route";
import type { MentionLink } from "@/lib/ideas-shared";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Context) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;

  const idea = await getIdea(userId, id);
  if (!idea) return ideaJson({ error: "Not found" }, 404);

  const { links } = await resolveIdeaMentions(userId, idea.content);
  const mentionLinks: MentionLink[] = [...links.values()].map((l) => ({
    id: l.id,
    title: l.title,
    url: l.url,
    favicon: l.favicon,
    contentType: l.contentType,
    upload: l.upload,
  }));
  return ideaJson({ idea, links: mentionLinks });
}

export async function PATCH(request: NextRequest, context: Context) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;

  const parsed = await readIdeaContent(request);
  if (parsed instanceof NextResponse) return parsed;

  try {
    return ideaJson({ idea: await updateIdea(userId, id, parsed.content) });
  } catch (e) {
    const mapped = mapIdeaError(e);
    if (mapped) return mapped;
    throw e;
  }
}

export async function DELETE(_request: NextRequest, context: Context) {
  const userId = await requireIdeasUser();
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;

  try {
    await deleteIdea(userId, id);
    return ideaNoContent();
  } catch (e) {
    const mapped = mapIdeaError(e);
    if (mapped) return mapped;
    throw e;
  }
}
