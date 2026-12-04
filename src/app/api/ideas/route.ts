import { createIdea, listIdeas } from "@/lib/ideas";
import {
  ideaJson,
  mapIdeaError,
  parseIdeaClientId,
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
  const clientId = parseIdeaClientId(parsed.clientId);
  if (clientId instanceof NextResponse) return clientId;

  try {
    // A repeated clientId answers the idea it already made, in the same shape.
    return ideaJson({ idea: await createIdea(userId, parsed.content, clientId) }, 201);
  } catch (e) {
    const mapped = mapIdeaError(e);
    if (mapped) return mapped;
    throw e;
  }
}
