"use client";

import {
  formatItemCount,
  pluralizeNoun,
  type ItemNoun,
} from "@/lib/folder-display";
import { clearDraft, draftKey } from "@/lib/idea-draft";
import { linksOriginHeaders } from "@/lib/links-origin";
import { requestUsageRefresh } from "@/lib/usage-events";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

/** How long the "Link deleted" toast (and its Undo) stays up before the delete is sent. */
export const LINK_DELETE_UNDO_MS = 5000;

/** How long a deleted row fades out before it's hidden (matches the row's `duration-200` exit). */
export const LINK_DELETE_FADE_MS = 200;

/** How long a row restored by Undo animates back in (mirrors the fade-out). */
export const LINK_RESTORE_MS = 200;

/**
 * Where a deleted link is in the list: `"fading"` while its row animates
 * out, then `"hidden"`. The list hides `"hidden"` ids (see `LinkGroup`).
 * `"restoring"`: brought back (Undo, a re-save, a failed delete) and
 * animating back in; it's no longer being deleted.
 */
export type PendingLinkDeletePhase = "fading" | "hidden" | "restoring";

/**
 * Links deleted from the list but not yet deleted on the server, so the
 * delete can be undone. The DELETE request goes out when the toast closes
 * without Undo. Ids stay after a successful delete: the next list reload
 * drops the row, and removing the id first would flash it back meanwhile.
 *
 * Everything (fade timer, toast, request) lives here rather than in the row,
 * so a delete the user chose survives the row unmounting (e.g. navigating
 * away mid-fade).
 */
let pending: ReadonlyMap<string, PendingLinkDeletePhase> = new Map();
const listeners = new Set<() => void>();
/** Undoable deletes, by link id: `send` runs it now (page left), `cancel` undoes it. */
const waiting = new Map<string, { send: () => void; cancel: () => void }>();
const EMPTY: ReadonlyMap<string, PendingLinkDeletePhase> = new Map();

/** Sets (or, with `null`, clears) the phase of every id in one update. */
function setPhase(
  ids: string | Iterable<string>,
  phase: PendingLinkDeletePhase | null,
) {
  const list = typeof ids === "string" ? [ids] : Array.from(ids);
  if (list.length === 0) return;
  if (phase === null && !list.some((id) => pending.has(id))) return;
  const next = new Map(pending);
  for (const id of list) {
    if (phase === null) next.delete(id);
    else next.set(id, phase);
  }
  pending = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let flushOnPageHideBound = false;

/**
 * Leaving or closing the page doesn't wait for the toast: the delete the
 * user asked for is sent right away (`keepalive` lets it outlive the page).
 */
function bindFlushOnPageHide() {
  if (flushOnPageHideBound || typeof window === "undefined") return;
  flushOnPageHideBound = true;
  window.addEventListener("pagehide", () => {
    for (const { send } of Array.from(waiting.values())) send();
  });
}

/** Whether `linkId` was deleted from the list (fading, hidden, or already sent). */
export function isLinkDeletePending(linkId: string): boolean {
  const phase = pending.get(linkId);
  return phase !== undefined && phase !== "restoring";
}

/**
 * Brings deleted rows back with an entrance that mirrors their exit
 * (`"restoring"`), then clears them once it has played.
 */
function restoreRows(ids: Iterable<string>) {
  const list = Array.from(ids);
  setPhase(list, "restoring");
  setTimeout(() => {
    setPhase(
      list.filter((id) => pending.get(id) === "restoring"),
      null,
    );
  }, LINK_RESTORE_MS);
}

/** `linkId`'s delete phase, or `undefined` when it isn't being deleted. */
export function getLinkDeletePhase(
  linkId: string,
): PendingLinkDeletePhase | undefined {
  return pending.get(linkId);
}

/** Deleted links' phases, by id; ids not in the map are not being deleted. */
export function usePendingLinkDeletes(): ReadonlyMap<
  string,
  PendingLinkDeletePhase
> {
  return useSyncExternalStore(subscribe, () => pending, () => EMPTY);
}

/**
 * Undoes a pending delete of `linkId` as if Undo were clicked (and closes its
 * toast). Used when the same link is saved again inside the Undo window:
 * a re-save returns the existing link's id, which must not stay hidden and
 * then be deleted. No-op once the delete has been sent.
 */
export function cancelPendingLinkDelete(linkId: string): void {
  waiting.get(linkId)?.cancel();
}

/**
 * Fades `linkId` out, hides it from the list and shows "Link deleted" with
 * Undo. Undo brings the row back without touching the server; otherwise,
 * when the toast closes (timeout, swipe, close button) or the page is left,
 * the link is deleted and `onDeleted` runs (e.g. to reload the list). A
 * failed delete brings the row back with an error toast.
 */
export function deleteLinkWithUndo(
  linkId: string,
  opts: DeleteOptions,
): void {
  deleteLinksWithUndo([linkId], opts);
}

let batchCount = 0;

type DeleteOptions = {
  /** Runs once the delete is sent (e.g. to reload the list). */
  onDeleted: () => void;
  /**
   * What the deleted items are called in the toasts: "link" (default),
   * "idea" ("Idea deleted", "3 ideas deleted") or "item" for a mix
   * ("2 items deleted"). See `selectionNoun`.
   */
  noun?: ItemNoun;
};

/**
 * `deleteLinkWithUndo` for many links (the selection bar): one "3 links
 * deleted" toast whose Undo brings them all back, and one request when it
 * closes. Links already being deleted are skipped. Saving one of them again
 * inside the Undo window (`cancelPendingLinkDelete`) takes just that link
 * out of the batch.
 */
export function deleteLinksWithUndo(
  linkIds: string[],
  { onDeleted, noun = "link" }: DeleteOptions,
): void {
  const ids = Array.from(new Set(linkIds)).filter((id) => !waiting.has(id));
  if (ids.length === 0) return;
  // Links still in this batch: not undone, not re-saved.
  const remaining = new Set(ids);
  let settled = false;
  const toastId =
    ids.length === 1 ? `link-delete-${ids[0]}` : `links-delete-${++batchCount}`;

  setPhase(ids, "fading");
  const hideTimer = setTimeout(() => {
    setPhase(
      Array.from(remaining).filter((id) => pending.get(id) === "fading"),
      "hidden",
    );
  }, LINK_DELETE_FADE_MS);

  const send = async () => {
    if (settled) return;
    settled = true;
    const toDelete = Array.from(remaining);
    for (const id of toDelete) waiting.delete(id);
    setPhase(toDelete, "hidden");
    const restore = (message: string) => {
      restoreRows(toDelete);
      toast.error(message);
    };
    const what = `the ${pluralizeNoun(noun, toDelete.length)}`;
    try {
      // Always the bulk endpoint, even for one id: it takes links and ideas
      // alike (ids are unique across both), and the ids don't say which.
      // Always keepalive: the toast can close right before a reload or
      // navigation, and a normal fetch that hasn't gone out yet would be
      // cancelled with the page.
      const res = await fetch("/api/links/bulk", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...linksOriginHeaders,
        },
        body: JSON.stringify({ ids: toDelete }),
        keepalive: true,
      });
      if (!res.ok) {
        restore(`Unable to delete ${what}. Try again.`);
        return;
      }
      // A deleted idea's local draft goes with it, so reopening its URL
      // can't bring the text back. For a link's id there is none: a no-op.
      for (const id of toDelete) clearDraft(draftKey(id));
      // An upload frees storage; only ids are known here, and a refetch is
      // cheap, so any delete refreshes Settings → Usage.
      requestUsageRefresh();
      onDeleted();
    } catch {
      restore(`Unable to delete ${what}. Check your connection and try again.`);
    }
  };

  // Undo: every link in the batch comes back.
  const cancelAll = () => {
    if (settled) return;
    settled = true;
    clearTimeout(hideTimer);
    for (const id of remaining) waiting.delete(id);
    restoreRows(remaining);
    remaining.clear();
    toast.dismiss(toastId);
  };

  // A re-save: only that link comes back; the rest stay deleted.
  const cancelOne = (id: string) => {
    if (settled || !remaining.has(id)) return;
    if (remaining.size === 1) {
      cancelAll();
      return;
    }
    remaining.delete(id);
    waiting.delete(id);
    restoreRows([id]);
  };

  for (const id of ids) {
    waiting.set(id, { send: () => void send(), cancel: () => cancelOne(id) });
  }
  bindFlushOnPageHide();

  toast.success(
    ids.length === 1
      ? `${noun.charAt(0).toUpperCase()}${noun.slice(1)} deleted`
      : `${formatItemCount(ids.length, noun)} deleted`,
    {
      id: toastId,
      duration: LINK_DELETE_UNDO_MS,
      action: { label: "Undo", onClick: cancelAll },
      onAutoClose: () => void send(),
      onDismiss: () => void send(),
    },
  );
}
