import { FolderNotFoundError } from "@/lib/folders";
import { searchFeedNotInFolder } from "@/lib/feed";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { searchLinksForUser } from "@/lib/links";
import { serializeLink } from "@/lib/serialize-link";
import { getSessionUser } from "@/lib/session";
import { type NextRequest, NextResponse } from "next/server";

/** Results per search unless `limit` asks for fewer or more (capped). */
const DEFAULT_LIMIT = 50;

/**
 * Searches the signed-in user's links: `q` (title, domain, URL or
 * description, case-insensitive; blank lists everything), `notInFolderId` (leave out that
 * folder's links), `limit`. Newest first. Responds `{ links, hasMore }`.
 * With `notInFolderId` and `include=ideas` (the search field's Add section)
 * it also searches ideas outside the folder (when Ideas is on for the user) and responds `{ items, hasMore }`
 * (links and ideas as feed items); without it (the Add links popover) it
 * stays links-only.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const rawLimit = Number(params.get("limit") ?? DEFAULT_LIMIT);
  const notInFolderId = params.get("notInFolderId") || undefined;
  const limit = Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT;
  try {
    if (notInFolderId !== undefined && params.get("include") === "ideas") {
      const found = await searchFeedNotInFolder(user.id, {
        query: params.get("q") ?? "",
        notInFolderId,
        limit,
        includeIdeas: ideasEnabledFor(user.id),
      });
      return NextResponse.json({
        items: found.items.map((item) =>
          item.kind === "link"
            ? { kind: "link", link: serializeLink(item.link) }
            : item,
        ),
        hasMore: found.hasMore,
      });
    }
    const result = await searchLinksForUser(user.id, {
      query: params.get("q") ?? "",
      notInFolderId,
      limit,
    });
    return NextResponse.json({
      links: result.links.map(serializeLink),
      hasMore: result.hasMore,
    });
  } catch (e) {
    if (e instanceof FolderNotFoundError) {
      return NextResponse.json({ error: "Folder not found" }, { status: 404 });
    }
    throw e;
  }
}
