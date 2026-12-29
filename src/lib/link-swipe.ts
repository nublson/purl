/** Folders a swiped link row offers directly; the rest are behind its ⋯. */
export const SWIPE_FOLDERS = 4;

/** One folder button (40px) and the gap after it. */
export const SWIPE_FOLDER_STEP = 44;

/** Width of the Delete button a short swipe left rests on, in px. */
export const SWIPE_DELETE_WIDTH = 80;

/** Past this share of the row's width, letting go deletes. */
export const SWIPE_DELETE_RATIO = 0.6;

/** How far ahead (s) a release looks along its speed. */
const FLICK_LOOKAHEAD = 0.1;

/** A release moving back this fast (px/s) calls off a full swipe. */
const CANCEL_VELOCITY = 300;

/** The most a row must be pulled to the right to stay open. */
const FOLDERS_OPEN_AT = 72;

/** What a row's right swipe uncovers: 0 with no folders, since it can't open. */
export function folderShelfWidth(folderCount: number): number {
  if (folderCount === 0) return 0;
  const buttons =
    Math.min(folderCount, SWIPE_FOLDERS) + (folderCount > SWIPE_FOLDERS ? 1 : 0);
  return SWIPE_FOLDER_STEP * buttons + 12;
}

/** The side a row rests open on. */
export type LinkSwipeSide = "folders" | "delete";
export type LinkSwipeOutcome = LinkSwipeSide | "closed" | "deleted";

/** Where a row rests, open on `side` or shut. */
export function restingOffset(side: LinkSwipeSide | null, shelf: number): number {
  return side === "folders" ? shelf : side === "delete" ? -SWIPE_DELETE_WIDTH : 0;
}

/**
 * Where a dragged row is drawn for a finger at `raw`: with the finger, but
 * barely past the folders' end. A row that started open only goes back to
 * shut, never through to the other side's action.
 */
export function swipeOffset(
  raw: number,
  { from, shelf, width }: { from: LinkSwipeSide | null; shelf: number; width: number },
): number {
  if (from === "folders") raw = Math.max(0, raw);
  if (from === "delete") raw = Math.min(0, raw);
  if (raw > shelf) return shelf + (raw - shelf) * 0.08;
  return Math.max(-width, raw);
}

/**
 * What letting go does, for a row at `offset` moving at `velocity` (px/s;
 * both positive to the right). Deleting takes distance: speed can open or
 * shut a row, or call a delete off, but never delete.
 */
export function decideLinkSwipe({
  offset,
  velocity,
  shelf,
  width,
}: {
  offset: number;
  velocity: number;
  shelf: number;
  width: number;
}): LinkSwipeOutcome {
  if (offset <= -width * SWIPE_DELETE_RATIO) {
    return velocity < CANCEL_VELOCITY ? "deleted" : "closed";
  }
  const heading = offset + velocity * FLICK_LOOKAHEAD;
  if (offset > 0 && shelf > 0 && heading > Math.min(FOLDERS_OPEN_AT, shelf / 2)) {
    return "folders";
  }
  if (offset < 0 && heading < -SWIPE_DELETE_WIDTH / 2) return "delete";
  return "closed";
}
