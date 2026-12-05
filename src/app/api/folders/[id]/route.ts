import {
  mapFolderError,
  parseDescriptionField,
  parseEmojiField,
  parseIsPublicField,
  parseViewField,
} from "@/lib/folder-errors";
import { deleteFolder, updateFolder } from "@/lib/folders";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { broadcastLinksChanged } from "@/lib/realtime-broadcast";
import { LINKS_ORIGIN_HEADER, parseLinksOrigin } from "@/lib/realtime-constants";
import { getBrowserSessionUserId } from "@/lib/require-browser-session";
import { NextRequest, NextResponse } from "next/server";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const userId = await getBrowserSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    name?: unknown;
    emoji?: unknown;
    description?: unknown;
    isPublic?: unknown;
    view?: unknown;
    sharedView?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // A present-but-non-string name is treated as blank, so it fails the name
  // rules ("Give your folder a name.") rather than being silently ignored.
  const name =
    body?.name === undefined
      ? undefined
      : typeof body.name === "string"
        ? body.name
        : "";
  const emoji = parseEmojiField(body?.emoji);
  if (emoji instanceof NextResponse) return emoji;
  const description = parseDescriptionField(body?.description);
  if (description instanceof NextResponse) return description;
  const isPublic = parseIsPublicField(body?.isPublic);
  if (isPublic instanceof NextResponse) return isPublic;
  const view = parseViewField(body?.view);
  if (view instanceof NextResponse) return view;
  const sharedView = parseViewField(body?.sharedView, "sharedView");
  if (sharedView instanceof NextResponse) return sharedView;

  try {
    const { id } = await context.params;
    const folder = await updateFolder(userId, id, {
      name,
      emoji,
      description,
      isPublic,
      view,
      sharedView,
    });
    broadcastLinksChanged(
      userId,
      parseLinksOrigin(request.headers.get(LINKS_ORIGIN_HEADER)),
    );
    return NextResponse.json(folder);
  } catch (e) {
    const mapped = mapFolderError(e);
    if (mapped) return mapped;
    throw e;
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const userId = await getBrowserSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const withLinks = request.nextUrl.searchParams.get("withLinks") === "true";

  try {
    const { id } = await context.params;
    // "Delete folder and contents": its ideas go too, but only for users who
    // can see them (v1 and MCP never pass `withIdeas`).
    const result = await deleteFolder(userId, id, {
      withLinks,
      withIdeas: withLinks && ideasEnabledFor(userId),
    });
    broadcastLinksChanged(
      userId,
      parseLinksOrigin(request.headers.get(LINKS_ORIGIN_HEADER)),
    );
    return NextResponse.json(result);
  } catch (e) {
    const mapped = mapFolderError(e);
    if (mapped) return mapped;
    throw e;
  }
}
