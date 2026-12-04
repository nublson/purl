"use client";

import type { ItemNoun } from "@/lib/folder-display";
import {
  deleteLinkWithUndo,
  LINK_DELETE_FADE_MS,
} from "@/lib/pending-link-deletes";

/**
 * Every row's opener in Home's (or a folder's) list, links and ideas alike:
 * a link's anchor, an image or video pearl's viewer button, an audio row's
 * play button (`data-audio-toggle`), an idea's link.
 */
export const ROW_OPENERS_SELECTOR = [
  '[data-cy="link-item"] > a[href]',
  '[data-cy="link-item"] > [data-pearl-button]',
  '[data-cy="link-item"] > [data-audio-toggle]',
  '[data-cy="idea-row"] > a[href]',
].join(", ");

/** Every card's opener in the grid, links and ideas alike (see the rows'). */
export const CARD_OPENERS_SELECTOR = [
  '[data-cy="link-card"] > a[href]',
  '[data-cy="link-card"] > [data-pearl-button]',
  '[data-cy="link-card"] > [data-audio-open]',
  '[data-cy="idea-card"] > a[href]',
].join(", ");

/**
 * Deletes a link (or an idea) from its row or card (with Undo), and keeps keyboard
 * users in place: once it has faded out and unmounted, focus moves to the
 * next link (or the previous one, for the last), found among
 * `siblingsSelector` (every row's or card's link), but only if focus fell
 * to the page. Its ring shows only for a keyboard delete: after a click
 * the user isn't navigating by keyboard.
 */
export function deleteLinkKeepingFocus({
  linkId,
  anchor,
  siblingsSelector,
  byKeyboard,
  onDeleted,
  noun,
}: {
  linkId: string;
  /** This link's own anchor (the row's or card's link). */
  anchor: HTMLElement | null;
  siblingsSelector: string;
  byKeyboard: boolean;
  /** Runs once the delete is sent (e.g. to refresh counts). */
  onDeleted: () => void;
  /** "idea": the toast says "Idea deleted". */
  noun?: ItemNoun;
}) {
  const links = Array.from(document.querySelectorAll<HTMLElement>(siblingsSelector));
  const index = anchor ? links.indexOf(anchor) : -1;
  const target = index >= 0 ? (links[index + 1] ?? links[index - 1] ?? null) : null;
  deleteLinkWithUndo(linkId, { onDeleted, noun });
  setTimeout(() => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (target?.isConnected && (!active || active === document.body)) {
        // `focusVisible` isn't in TS's DOM types yet; browsers without it
        // ignore the option.
        target.focus({ focusVisible: byKeyboard } as FocusOptions);
      }
    });
  }, LINK_DELETE_FADE_MS);
}
