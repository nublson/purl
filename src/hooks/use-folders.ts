"use client";

import { useCurrentFolderContext } from "@/contexts/current-folder-context";
import { useFoldersContext } from "@/contexts/folders-context";
import { useLinksSyncActions, useLinksSyncState } from "@/hooks/use-links-sync";
import { groupByPreviousFolder } from "@/lib/bulk-links";
import {
  patchFolder,
  patchLinkFolder,
  patchLinksFolder,
  postFolder,
  putFolderOrder,
  removeFolder,
  type ActionResult,
  type CreateFolderInput,
  type UpdateFolderInput,
} from "@/lib/folder-client";
import type { FolderSummary } from "@/lib/folders";
import { saveFolderOrder } from "@/lib/folder-order";
import { requestUsageRefresh } from "@/lib/usage-events";
import { resolveCurrentFolder } from "@/lib/current-folder";
import {
  formatBulkMoveMessage,
  pluralizeNoun,
  type ItemNoun,
  formatFolderDeletedMessage,
  formatFolderLabel,
} from "@/lib/folder-display";
import { announceLinksMoved } from "@/lib/leaving-links";
import { MAX_FOLDERS } from "@/lib/limits";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useMemo, useRef } from "react";
import { toast } from "sonner";

export type { ActionResult, CreateFolderInput, FolderSummary, UpdateFolderInput };

/**
 * Latest move per link id. A move's Undo only applies while it is still the
 * link's latest move, so an older toast can't revert a newer choice.
 */
const latestMoveByLink = new Map<string, symbol>();

/** Numbers bulk-move toasts, so each batch keeps its own toast and Undo. */
let bulkMoveCount = 0;

/**
 * Folder list backing the folder menus/sidebars; refreshes on every
 * links-sync version bump, or on `refresh()` for a change that reloads its
 * own list without bumping the version (a save on a folder page).
 * `totalLinks` is Home's count (every saved link): the live links-sync total
 * once a list reload has reported one, else the server-rendered count;
 * `null` when neither is known.
 */
export function useFolders(): {
  folders: FolderSummary[];
  isLoading: boolean;
  max: number;
  totalLinks: number | null;
  refresh: () => void;
} {
  const { folders, isLoading, initialTotalLinks, refresh } =
    useFoldersContext();
  const { total } = useLinksSyncState();
  return {
    folders,
    isLoading,
    max: MAX_FOLDERS,
    totalLinks: total ?? initialTotalLinks,
    refresh,
  };
}

/**
 * The folder for the current `/folders/[slug]` route, or null everywhere else (e.g. /home).
 *
 * Inside the folder page (wrapped in `CurrentFolderProvider`) this is keyed on
 * the page's server-resolved folder **id**: the fresh entry from the folder
 * list when it's there (so a rename's new name/slug/linkCount shows up), else
 * the page's own copy (e.g. the folder was deleted in another tab — the save
 * then fails loudly with "Folder not found" instead of landing unfiled).
 * Outside that subtree (e.g. the layout's header) it falls back to matching
 * the URL slug against the folder list.
 */
export function useCurrentFolder(): FolderSummary | null {
  const pathname = usePathname();
  const params = useParams<{ slug?: string | string[] }>();
  const { folders } = useFoldersContext();
  const pageFolder = useCurrentFolderContext();
  const slug = Array.isArray(params?.slug) ? params.slug[0] : params?.slug;

  return resolveCurrentFolder({ pageFolder, folders, pathname, slug });
}

/**
 * Folder mutations. Each returns `{ ok: true, data } | { ok: false, error }`
 * and never throws. On success they toast, refresh the folder list and
 * navigate (create → the new folder; update → its new slug if you're on it;
 * delete → /home if you're on it). On failure `createFolder`, `updateFolder`
 * and `deleteFolder` stay silent: their callers (the folder dialogs) show
 * `error` inline. `moveLink` and `moveLinks` have no dialog, so they toast
 * their own failures.
 */
export type MoveLinksOptions = {
  /** The target folder, for the toast, when the list may not have it yet. */
  target?: FolderSummary;
  /** The caller reports a failure itself. */
  quietError?: boolean;
  /**
   * Undo was pressed for these links (the ones not moved again since): the
   * caller can show them back where they were right away. What it returns
   * runs once the revert is saved (or failed), before the lists reload.
   */
  onUndo?: (ids: string[]) => (() => void) | void;
  /** What the toast calls the moved items: "link" (default), "idea", or "item" (mixed). */
  noun?: ItemNoun;
};

export function useFolderActions(): {
  createFolder: (
    input: CreateFolderInput,
    opts?: { quiet?: boolean },
  ) => Promise<ActionResult<FolderSummary>>;
  updateFolder: (
    id: string,
    input: UpdateFolderInput,
    opts?: { quiet?: boolean },
  ) => Promise<ActionResult<FolderSummary>>;
  deleteFolder: (
    id: string,
    opts: { withLinks: boolean },
  ) => Promise<ActionResult<{ deletedLinks: number; deletedIdeas?: number }>>;
  moveLink: (
    linkId: string,
    folderId: string | null,
    opts?: { from?: string | null },
  ) => Promise<ActionResult>;
  moveLinks: (
    linkIds: string[],
    folderId: string | null,
    opts?: MoveLinksOptions,
  ) => Promise<ActionResult<{ moved: number }>>;
  reorderFolders: (ids: string[]) => Promise<ActionResult<FolderSummary[]>>;
} {
  const {
    folders,
    upsertFolder,
    removeFolderLocally,
    replaceFolders,
    holdFetches,
    refresh,
    initialTotalLinks,
  } = useFoldersContext();
  const { notifyLinksChanged, setLinksTotal } = useLinksSyncActions();
  const { total } = useLinksSyncState();
  const router = useRouter();
  const pathname = usePathname();
  const currentFolder = useCurrentFolder();

  const createFolder = useCallback(
    async (
      input: CreateFolderInput,
      opts?: { quiet?: boolean },
    ): Promise<ActionResult<FolderSummary>> => {
      const result = await postFolder(input);
      if (result.ok) {
        // Patch the list locally before navigating: the background refetch
        // triggered by notifyLinksChanged() hasn't landed yet, and without
        // this the new folder page's useCurrentFolder() would briefly (and
        // wrongly) resolve to null on the very next render.
        upsertFolder(result.data);
        notifyLinksChanged();
        // `quiet`: the caller follows up itself (e.g. moving the selected
        // links into it, whose toast names the new folder) and stays put.
        if (!opts?.quiet) {
          toast.success("Folder created");
          router.push(`/folders/${result.data.slug}`);
        }
      }
      return result;
    },
    [upsertFolder, notifyLinksChanged, router],
  );

  const updateFolder = useCallback(
    async (
      id: string,
      input: UpdateFolderInput,
      opts?: { quiet?: boolean },
    ): Promise<ActionResult<FolderSummary>> => {
      // Captured before the request: the local list is patched below.
      const previousName = folders.find((folder) => folder.id === id)?.name;
      const result = await patchFolder(id, input);
      if (result.ok) {
        const renamed =
          input.name !== undefined &&
          (previousName === undefined || previousName !== result.data.name);
        // Same reasoning as createFolder: patch locally before the
        // router.replace below, so useCurrentFolder() on the new slug
        // resolves immediately instead of racing the background refetch.
        upsertFolder(result.data);
        // `quiet`: the caller shows the result itself (the Share popover's
        // switch).
        if (!opts?.quiet) {
          toast.success(renamed ? "Folder renamed" : "Folder updated");
        }
        notifyLinksChanged();
        const onThisFolder = currentFolder?.id === id;
        const newPath = `/folders/${result.data.slug}`;
        if (onThisFolder && pathname !== newPath) {
          router.replace(newPath);
        }
      }
      return result;
    },
    [folders, upsertFolder, notifyLinksChanged, currentFolder, pathname, router],
  );

  const deleteFolder = useCallback(
    async (
      id: string,
      opts: { withLinks: boolean },
    ): Promise<ActionResult<{ deletedLinks: number; deletedIdeas?: number }>> => {
      const result = await removeFolder(id, opts.withLinks);
      if (result.ok) {
        // Patch locally before the /home redirect below, for the same
        // reason as createFolder/updateFolder.
        removeFolderLocally(id);
        // Deleted links leave Home's count. Set it here: when this was the
        // current folder, the folder page's own reload (which normally
        // reports the total) fails because the folder is gone.
        const knownTotal = total ?? initialTotalLinks;
        if (result.data.deletedLinks > 0 && knownTotal !== null) {
          setLinksTotal(Math.max(0, knownTotal - result.data.deletedLinks));
        }
        // Deleted uploads free storage (Settings → Usage).
        if (result.data.deletedLinks > 0) requestUsageRefresh();
        // Counts its ideas too ("Folder and 4 items deleted"); Home's
        // total above is links only.
        toast.success(
          formatFolderDeletedMessage(
            result.data.deletedLinks,
            result.data.deletedIdeas ?? 0,
          ),
        );
        notifyLinksChanged();
        if (currentFolder?.id === id) {
          router.push("/home");
        }
      }
      return result;
    },
    [
      removeFolderLocally,
      notifyLinksChanged,
      setLinksTotal,
      total,
      initialTotalLinks,
      currentFolder,
      router,
    ],
  );

  // `opts.from` is the folder the link is leaving (`null` = none). Passing
  // it names that folder in "Removed from …" and adds an Undo action that
  // moves the link back; omit it and the toast has no Undo. Folder labels
  // come from the loaded folder list ("🦪 Reading").
  const moveLink = useCallback(
    async (
      linkId: string,
      folderId: string | null,
      opts?: { from?: string | null },
    ): Promise<ActionResult> => {
      const result = await patchLinkFolder(linkId, folderId);
      if (!result.ok) {
        toast.error(result.error);
        return result;
      }
      announceLinksMoved({ ids: [linkId], folderId });

      const target = folders.find((folder) => folder.id === folderId);
      const source = folders.find((folder) => folder.id === opts?.from);
      const message = target
        ? `Moved to ${formatFolderLabel(target)}`
        : source
          ? `Removed from ${formatFolderLabel(source)}`
          : null;
      const from = opts?.from;
      const move = Symbol(linkId);
      latestMoveByLink.set(linkId, move);
      const undo =
        from === undefined
          ? undefined
          : {
              label: "Undo",
              onClick: async () => {
                if (latestMoveByLink.get(linkId) !== move) return;
                latestMoveByLink.delete(linkId);
                const reverted = await patchLinkFolder(linkId, from);
                if (!reverted.ok) {
                  toast.error(reverted.error);
                  return;
                }
                notifyLinksChanged();
              },
            };
      // One toast per link: a newer move replaces the older toast (and its
      // Undo) instead of stacking under it.
      if (message) {
        toast.success(message, { id: `link-move-${linkId}`, action: undo });
      }
      notifyLinksChanged();
      return { ok: true, data: undefined };
    },
    [folders, notifyLinksChanged],
  );

  // Bulk move (the selection bar). One toast for the whole batch, with an
  // Undo that puts each link back in the folder it came from (the server
  // reports those), skipping links moved again since.
  const moveLinks = useCallback(
    async (
      linkIds: string[],
      folderId: string | null,
      // The target folder when the caller has it and the list may not yet
      // (a folder created a moment ago), so the toast can name it.
      // `quietError`: the caller reports a failure itself.
      opts?: MoveLinksOptions,
    ): Promise<ActionResult<{ moved: number }>> => {
      const result = await patchLinksFolder(linkIds, folderId);
      if (!result.ok) {
        if (!opts?.quietError) toast.error(result.error);
        return result;
      }
      const { moved } = result.data;
      if (moved.length === 0) {
        const error = `Those ${pluralizeNoun(opts?.noun ?? "link", 2)} no longer exist.`;
        toast.error(error);
        notifyLinksChanged();
        return { ok: false, error };
      }

      announceLinksMoved({ ids: moved.map(({ id }) => id), folderId });
      const move = Symbol("bulk-move");
      for (const { id } of moved) latestMoveByLink.set(id, move);
      const sourceIds = new Set(moved.map((link) => link.previousFolderId));
      const [onlySource] = sourceIds;
      const source =
        sourceIds.size === 1
          ? (folders.find((folder) => folder.id === onlySource) ?? null)
          : null;
      const target =
        opts?.target ??
        folders.find((folder) => folder.id === folderId) ??
        null;

      toast.success(
        formatBulkMoveMessage({
          count: moved.length,
          target,
          source,
          noun: opts?.noun,
        }),
        {
          // Its own toast: a later batch of other links must not replace
          // this one and take its Undo away.
          id: `links-move-${++bulkMoveCount}`,
          action: {
            label: "Undo",
            onClick: async () => {
              const stillLatest = moved.filter(
                ({ id }) => latestMoveByLink.get(id) === move,
              );
              for (const { id } of stillLatest) latestMoveByLink.delete(id);
              // The caller shows the way back at once; told when it's saved.
              const settled =
                stillLatest.length > 0
                  ? opts?.onUndo?.(stillLatest.map(({ id }) => id))
                  : undefined;
              const results = await Promise.all(
                Array.from(groupByPreviousFolder(stillLatest)).map(
                  ([previousFolderId, ids]) =>
                    patchLinksFolder(ids, previousFolderId),
                ),
              );
              const failed = results.find((reverted) => !reverted.ok);
              if (failed && !failed.ok) toast.error(failed.error);
              settled?.();
              notifyLinksChanged();
            },
          },
        },
      );
      notifyLinksChanged();
      return { ok: true, data: { moved: moved.length } };
    },
    [folders, notifyLinksChanged],
  );

  // Order only: no links change, so no notifyLinksChanged() (other tabs hear
  // the server's broadcast). Each drop saves: requests go one at a time, in
  // order (so the server ends on the last), and only the latest save's
  // response touches the list. Failures toast; there's no Undo.
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  const latestSave = useRef(0);
  // The order before the first save still in flight: where a failure rolls
  // back to, not an earlier drop's unconfirmed order.
  const lastSaved = useRef<FolderSummary[] | null>(null);
  const reorderFolders = useCallback(
    (ids: string[]) => {
      const save = ++latestSave.current;
      lastSaved.current ??= folders;
      const rollbackTo = lastSaved.current;
      return saveFolderOrder(ids, {
        previous: folders,
        rollbackTo,
        setFolders: replaceFolders,
        // Accepted edge case: a save that times out (15s) is aborted here but
        // may still run on the server while the next one is sent, so the two
        // can land in either order (the lock serializes them). Either way the
        // list converges: a failure refreshes, and the next success adopts
        // the server's list.
        put: (order) => {
          const request = saveChain.current.then(() => putFolderOrder(order));
          saveChain.current = request.catch(() => {});
          return request;
        },
        refresh,
        notify: (message) => toast.error(message),
        hold: holdFetches,
        isCurrent: () => save === latestSave.current,
      }).finally(() => {
        if (save === latestSave.current) lastSaved.current = null;
      });
    },
    [folders, replaceFolders, holdFetches, refresh],
  );

  return useMemo(
    () => ({
      createFolder,
      updateFolder,
      deleteFolder,
      moveLink,
      moveLinks,
      reorderFolders,
    }),
    [createFolder, updateFolder, deleteFolder, moveLink, moveLinks, reorderFolders],
  );
}
