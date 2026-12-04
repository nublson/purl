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
