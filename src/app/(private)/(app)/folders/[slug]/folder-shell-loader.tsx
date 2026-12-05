import { HomeShell } from "@/components/home-shell";
import { HOME_LINKS_PAGE_SIZE } from "@/lib/limits";
import { getFeedPage } from "@/lib/feed";
import { ideasEnabledFor } from "@/lib/ideas-access";
import { UnauthorizedError } from "@/lib/links";
import { getSessionUser } from "@/lib/session";
import { getRequestTimeZone } from "@/lib/time-zone";
import { groupFeedByDate } from "@/utils/feed";

export async function FolderShellLoader({ folderId }: { folderId: string }) {
  const [user, timeZone] = await Promise.all([
    getSessionUser(),
    getRequestTimeZone(),
  ]);
  if (!user) throw new UnauthorizedError();
  const { items, nextCursor } = await getFeedPage(user.id, {
    includeIdeas: ideasEnabledFor(user.id),
    limit: HOME_LINKS_PAGE_SIZE,
    folderId,
  });
  return (
    // `key` forces a remount (fresh `groups`/`nextCursor` state) when
    // navigating between /home and a folder page, or between two folder
    // pages — HomeShell otherwise keeps the previous view's list state.
    <HomeShell
      key={folderId}
      userId={user.id}
      initialGroups={groupFeedByDate(items, { timeZone })}
      initialNextCursor={nextCursor}
      timeZone={timeZone}
      folderId={folderId}
    />
  );
}
