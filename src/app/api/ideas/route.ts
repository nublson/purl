import { createIdea, listIdeas } from "@/lib/ideas";
import {
  ideaJson,
  mapIdeaError,
  readIdeaContent,
  requireIdeasUser,
} from "@/lib/ideas-route";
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

  try {
    return ideaJson({ idea: await createIdea(userId, parsed.content) }, 201);
  } catch (e) {
    const mapped = mapIdeaError(e);
    if (mapped) return mapped;
    throw e;
  }
}
