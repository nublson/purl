"use client";

import { useIsDemo } from "@/contexts/demo-mode-context";
import { useCardWeight } from "@/hooks/use-card-weight";
import { retainsCardFocusOnBlur } from "@/lib/card-focus";
import { useLinksSyncActions } from "@/hooks/use-links-sync";
import { useLongPress } from "@/hooks/use-long-press";
import { useLeavingLinks } from "@/lib/leaving-links";
import {
  linkSelection,
  useIsLinkSelected,
  useIsSelectionActive,
} from "@/lib/link-selection";
import { ARRIVE } from "@/lib/motion";
import { deleteLinkKeepingFocus } from "@/lib/delete-link-focus";
import { haptic } from "@/lib/haptics";
import { isViewerKind, linkKind } from "@/lib/link-kind";
import { usePendingLinkDeletes } from "@/lib/pending-link-deletes";
import { cn } from "@/lib/utils";
import type { Link as LinkType } from "@/utils/links";
import * as React from "react";
import { AudioOpenButton } from "./audio-player";
import { EMBED_OPENER_CLASS } from "./embed-face";
import { FolderTagLabel, useFolderTag } from "./folder-tag";
import { LinkCardBody } from "./link-card-body";
import { LinkCardLight } from "./link-card-light";
import { MediaOpenButton } from "./media-open-button";
import { AUDIO_CARD_FRAME, LINK_CARD_FRAME } from "./shared-link-card";

/** The card's link or media button: over the whole card, under its controls. */
const OPENER_CLASS =
  "absolute inset-0 z-0 cursor-pointer rounded-lg outline-none [-webkit-touch-callout:none]";

/**
 * A light card's frame and opener. Nothing in it is positioned, clipped or
 * animated: iOS Safari pays for each such box on every scrolled frame (850
 * light cards: 17 fps with them, 59 without). So the opener doesn't lie
 * over the card: it fills what the text leaves.
 */
const LIGHT_FRAME = "static overflow-visible transition-none";
const LIGHT_OPENER = "static z-auto min-h-0 flex-1";

/**
 * A link in the owner's grid: the shared folder's card (same frame and
 * content), plus what the owner's rows do. A checkbox in the thumbnail's top
 * corner selects it (shown on hover or focus, and on every card while
 * selecting, when a click anywhere toggles the card); a long-press does
 * the same on touch. The row menu (`⋯`) sits in the other corner, on hover
 * or always on touch. An audio pearl's card is its player (`AudioPlayer`),
 * with the same checkbox and menu in its hero's corners. Deleted or moved-away cards fade out, and Undo
 * brings them back.
 *
 * Memoised, like the rows: loading a page must only render the new cards.
 *
 * Far from the screen a card goes light (`useCardWeight`): iOS Safari can't
 * scroll hundreds of full ones. The frame and the opener are the same
 * elements either way, so focus, audio and the card's place in the grid
 * survive; only the body (`LinkCardBody`) comes and goes.
 */
export const LinkCard = React.memo(function LinkCard({
  link,
  eagerThumbnail = false,
  arriving = false,
  dayHeadingId,
}: {
  link: LinkType;
  eagerThumbnail?: boolean;
  /** Just saved: it arrives (fades in as a blur clears). */
  arriving?: boolean;
  /**
   * The id of its day's heading ("Yesterday"): the grid isn't split into
   * per-day lists, so the link names its day as its description.
   */
  dayHeadingId?: string;
}) {
  const { notifyLinksChanged } = useLinksSyncActions();
  const deletePhase = usePendingLinkDeletes().get(link.id);
  const leaving = useLeavingLinks().get(link.id)?.phase === "fading";
  // The landing page's demo is read-only: no selecting or menu.
  const demo = useIsDemo();
  const selecting = useIsSelectionActive() && !demo;
  const selected = useIsLinkSelected(link.id);
  const folderTag = useFolderTag(link);
  const folderLabelId = React.useId();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [focus, setFocus] = React.useState<"opener" | "body" | null>(null);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const { full, height } = useCardWeight(frameRef, link, {
    demo,
    focused: focus !== null,
    menuOpen,
  });
  // While selecting, a full card's checkbox is the keyboard and screen
  // reader control, and a click anywhere on the card toggles it. A light
  // card has no checkbox: its opener stays exposed, and stays so once focus
  // fills the card in (a focused element can't be hidden).
  const openerHidden = selecting && full && focus !== "opener";
  // The card's opener: a link to the page, or for an image or video pearl
  // the button that opens the media viewer (the demo has no viewer: its
  // cards are links). An audio pearl's card (the demo's too) has no
  // opener: its player plays in place, and never opens the viewer.
  const kind = linkKind(link);
  const audio = kind === "audio";
  const media = !demo && isViewerKind(kind);
  const anchorRef = React.useRef<HTMLElement | null>(null);
  const setAnchor = React.useCallback((el: HTMLElement | null) => {
    anchorRef.current = el;
  }, []);
  // The day, then the folder (the favicon's badge is only its emoji).
  const describedBy =
    [dayHeadingId, folderTag && folderLabelId].filter(Boolean).join(" ") || undefined;
  const { handlers: longPress, consumeLongPress } = useLongPress(() => {
    linkSelection.toggle(link.id);
    haptic("selection");
  });
  // A touch tap that selects (the checkbox, or the card while selecting):
  // the lift after a long-press only ticks, since the long-press already
  // toggled the card.
  const tapToSelect = ({ shiftKey }: { shiftKey: boolean }) => {
    if (consumeLongPress()) return;
    haptic("selection");
    linkSelection.toggle(link.id, { shiftKey });
  };

  const deleteCard = ({ byKeyboard }: { byKeyboard: boolean }) => {
    // Keyboard users land on the next card, not the page.
    deleteLinkKeepingFocus({
      linkId: link.id,
      anchor: anchorRef.current,
      siblingsSelector:
        '[data-cy="link-card"] > a[href], [data-cy="link-card"] > [data-pearl-button], [data-cy="link-card"] > [data-audio-open]',
      byKeyboard,
      onDeleted: notifyLinksChanged,
    });
  };

  return (
    <div
      ref={frameRef}
      data-cy="link-card"
      data-selected={selected || undefined}
      data-light={full ? undefined : ""}
      style={height === null ? undefined : { height }}
      className={cn(
        audio ? AUDIO_CARD_FRAME : LINK_CARD_FRAME,
        // The opener (below, a direct child) is the focus target: its ring
        // is the card's. Not any link inside: the audio transport's Open
        // file and the folder button ring themselves.
        "group/card relative select-none has-[>a:focus-visible]:ring-3 has-[>a:focus-visible]:ring-ring has-[>[data-pearl-button]:focus-visible]:ring-3 has-[>[data-pearl-button]:focus-visible]:ring-ring has-[>[data-audio-open]:focus-visible]:ring-3 has-[>[data-audio-open]:focus-visible]:ring-ring",
        selected &&
          "ring-2 ring-primary [@media(hover:hover)]:hover:ring-primary",
        // An image or video face is the viewer's morph anchor: it rounds and
        // clips itself, so the card doesn't crop the morph back.
        media && "overflow-visible",
        arriving && ARRIVE,
        (deletePhase === "fading" || leaving) &&
          "pointer-events-none animate-out fade-out-0 zoom-out-95 duration-200 ease-out-strong",
        deletePhase === "restoring" &&
          "animate-in fade-in-0 zoom-in-95 duration-200 ease-out-strong",
        !full && LIGHT_FRAME,
      )}
      {...longPress}
      onPointerDown={(event) => {
        // A press on the menu button, or inside a portal (the open menu,
        // whose React events bubble through here), isn't a long-press on
        // the card. Not stopPropagation: Radix's menu needs that event to
        // reach the document, or its next outside tap counts as inside.
        const target = event.target as Element;
        if (
          demo ||
          !event.currentTarget.contains(target) ||
          target.closest("[data-card-menu]")
        ) {
          return;
        }
        longPress.onPointerDown(event);
      }}
      onFocus={(event) =>
        setFocus(event.target === anchorRef.current ? "opener" : "body")
      }
      onBlur={(event) => {
        // Moving on to another of the card's controls: it has to still be
        // there when focus lands, and React renders before that. The same
        // goes for leaving the window, where focus comes back to this one.
        const card = event.currentTarget;
        if (
          retainsCardFocusOnBlur(
            (node) => node !== null && card.contains(node),
            event.relatedTarget instanceof Node ? event.relatedTarget : null,
            document.activeElement,
          )
        ) {
          return;
        }
        setFocus(null);
      }}
    >
      {audio ? (
        // The card plays and pauses the pearl (the demo's too); the
        // player's track and transport take their own presses over it.
        <AudioOpenButton
          ref={setAnchor}
          link={link}
          selecting={selecting}
          consumeLongPress={consumeLongPress}
          aria-describedby={describedBy}
          aria-hidden={openerHidden || undefined}
          tabIndex={openerHidden ? -1 : undefined}
          className={cn(OPENER_CLASS, !full && LIGHT_OPENER)}
          onSelect={(event) => linkSelection.toggle(link.id, { shiftKey: event.shiftKey })}
        />
      ) : media ? (
        <MediaOpenButton
          ref={setAnchor}
          link={link}
          selecting={selecting}
          consumeLongPress={consumeLongPress}
          aria-describedby={describedBy}
          aria-hidden={openerHidden || undefined}
          tabIndex={openerHidden ? -1 : undefined}
          className={cn(
            OPENER_CLASS,
            kind === "embed" && EMBED_OPENER_CLASS,
            !full && LIGHT_OPENER,
          )}
          onClick={(event) => linkSelection.toggle(link.id, { shiftKey: event.shiftKey })}
        />
      ) : (
        <a
          ref={setAnchor}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${link.title} (opens in new tab)`}
          aria-describedby={describedBy}
          aria-hidden={openerHidden || undefined}
          tabIndex={openerHidden ? -1 : undefined}
          className={cn(OPENER_CLASS, !full && LIGHT_OPENER)}
          onClick={(event) => {
            if (consumeLongPress()) {
              event.preventDefault();
              return;
            }
            if (selecting) {
              event.preventDefault();
              linkSelection.toggle(link.id, { shiftKey: event.shiftKey });
            }
          }}
        />
      )}
      {folderTag ? (
        <FolderTagLabel id={folderLabelId} folder={folderTag} hidden={!full} />
      ) : null}
      {full ? (
        <LinkCardBody
          link={link}
          eagerThumbnail={eagerThumbnail}
          demo={demo}
          selecting={selecting}
          selected={selected}
          menuOpen={menuOpen}
          onMenuOpenChange={setMenuOpen}
          onDelete={deleteCard}
          consumeLongPress={consumeLongPress}
          onTapSelect={tapToSelect}
        />
      ) : (
        <LinkCardLight link={link} />
      )}
    </div>
  );
});
