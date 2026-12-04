/** The ideas list, plus the editor at `/ideas/new` and `/ideas/<id>`. */
export const IDEAS_PATH = "/ideas";

/** Whether `pathname` is an Ideas page (the list or an idea). */
export function isIdeasPath(pathname: string | null | undefined): boolean {
  return (
    pathname === IDEAS_PATH || (pathname?.startsWith(`${IDEAS_PATH}/`) ?? false)
  );
}

/** The path of one idea. */
export function ideaPath(id: string): string {
  return `${IDEAS_PATH}/${encodeURIComponent(id)}`;
}

/** Where a new idea is written until its first save. */
export const NEW_IDEA_PATH = `${IDEAS_PATH}/new`;

/** The `N` shortcut that starts a new idea (Home and folder pages). */
export const NEW_IDEA_SHORTCUT = "N";

/** A new idea, filed in `folderId` when it's given (a folder page's). */
export function newIdeaPath(folderId?: string | null): string {
  return folderId
    ? `${NEW_IDEA_PATH}?folder=${encodeURIComponent(folderId)}`
    : NEW_IDEA_PATH;
}

/**
 * The first save moves `/ideas/new` to `/ideas/<id>` with `replaceState`, but
 * Next's router keeps the `new` segment for that history entry: Back onto it
 * can mount the new-idea shell (no id) at `/ideas/<id>`. That shell must not
 * run (its first edit would create a second idea); the page reloads instead
 * and gets the real idea.
 */
export function isStaleNewIdeaShell(
  ideaId: string | null,
  pathname: string,
): boolean {
  return ideaId === null && pathname !== NEW_IDEA_PATH;
}

/** The tab title the idea's own page would set (its `generateMetadata`). */
export function ideaDocumentTitle(title: string | null): string {
  return `${ideaHeading(title)} · Purl`;
}

/** The idea's heading: its title, or "Untitled idea". */
export function ideaHeading(title: string | null): string {
  return title ?? "Untitled idea";
}
