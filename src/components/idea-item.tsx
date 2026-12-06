"use client";

import { useLinksSyncActions } from "@/hooks/use-links-sync";
import { useLongPress } from "@/hooks/use-long-press";
import {
  deleteLinkKeepingFocus,
  ROW_OPENERS_SELECTOR,
} from "@/lib/delete-link-focus";
import { useNow } from "@/hooks/use-now";
import { haptic } from "@/lib/haptics";
import { ideaHeading, ideaPath } from "@/lib/ideas-path";
import { useLeavingLinks } from "@/lib/leaving-links";
import {
  linkSelection,
  useIsLinkSelected,
  useIsSelectionActive,
} from "@/lib/link-selection";
import { usePendingLinkDeletes } from "@/lib/pending-link-deletes";
import type { IdeaItem as IdeaItemType } from "@/utils/feed";
import { formatIdeaMeta } from "@/utils/formatter";
import dynamic from "next/dynamic";
import NextLink from "next/link";
import * as React from "react";
import { Lightbulb } from "reicon-react";
import { IdeaCoverIcon } from "./link-icon";
import { safeRemoteImgSrc } from "@/lib/safe-remote-img-url";
import {
  FolderBadge,
  FolderLinkButton,
  FolderTagLabel,
  useFolderBadgeArrival,
  useFolderTag,
  useLinkFolder,
} from "./folder-tag";
import { HapticTarget } from "./haptic-target";
import {
  ROW_OPENER_CLASS,
  ROW_SECOND_LINE_CLASS,
  RowSelectSlot,
  rowActionsClass,
  rowClass,
} from "./owner-row";
import { Typography } from "./typography";
import { Item, ItemActions, ItemContent, ItemTitle } from "./ui/item";

// Loaded on demand, like the link row's menu; the placeholder is the
// trigger's size, so nothing shifts.
const IdeaMenu = dynamic(() => import("./idea-menu").then((m) => m.IdeaMenu), {
  loading: () => <div className="size-8" aria-hidden />,
});

/**
 * An idea in Home's (or a folder's) list, drawn like a link's row
 * (`LinkItem`): a lightbulb in the icon slot (the checkbox swaps in on
 * hover or while selecting, the folder badge rides on it with tags on),
 * the title, and "Idea · edited 2h ago" where a link shows its domain. The
 * row opens the idea in this tab. It selects like a link's row: the
 * checkbox, a long-press on touch, a click (Shift for a range) while
 * selecting. Deleted or moved-away rows fade out, and Undo brings them back.
 */
export function IdeaItem({ idea }: { idea: IdeaItemType }) {
  const { notifyLinksChanged } = useLinksSyncActions();
  const anchorRef = React.useRef<HTMLAnchorElement | null>(null);
  const deletePhase = usePendingLinkDeletes().get(idea.id);
  const leaving = useLeavingLinks().get(idea.id)?.phase === "fading";
  const selecting = useIsSelectionActive();
  const selected = useIsLinkSelected(idea.id);
  const folderTag = useFolderTag(idea);
  const ideaFolder = useLinkFolder(idea);
  const badgeArrives = useFolderBadgeArrival(folderTag);
  const folderLabelId = React.useId();
  const now = useNow();
  const title = ideaHeading(idea.title);
  // Its cover, as an image pearl's row shows its image.
  const coverSrc = idea.cover ? safeRemoteImgSrc(idea.cover.url) : null;
  const { handlers: longPress, consumeLongPress } = useLongPress(() => {
    linkSelection.toggle(idea.id);
    haptic("selection");
  });
  // A touch tap that selects (the checkbox, or the row while selecting):
  // the lift after a long-press only ticks, since the long-press already
  // toggled the row.
  const tapToSelect = ({ shiftKey }: { shiftKey: boolean }) => {
    if (consumeLongPress()) return;
    haptic("selection");
    linkSelection.toggle(idea.id, { shiftKey });
  };
  // Keyboard users land on the next row (link or idea), not the page.
  const deleteRow = ({ byKeyboard }: { byKeyboard: boolean }) =>
    deleteLinkKeepingFocus({
      linkId: idea.id,
      anchor: anchorRef.current,
      siblingsSelector: ROW_OPENERS_SELECTOR,
      byKeyboard,
      onDeleted: notifyLinksChanged,
      noun: "idea",
    });

  return (
    <Item
      data-cy="idea-row"
      data-selected={selected || undefined}
      className={rowClass({ selected, deletePhase, leaving })}
      {...longPress}
      onPointerDown={(event) => {
        // A press on the row's actions, or inside a portal (an open menu,
        // whose React events bubble through here), isn't a long-press on
        // the row.
        const target = event.target as Element;
        if (
          !event.currentTarget.contains(target) ||
          target.closest("[data-row-actions]")
        ) {
          return;
        }
        longPress.onPointerDown(event);
      }}
    >
      <NextLink
        ref={anchorRef}
        href={ideaPath(idea.id)}
        aria-label={title}
        aria-describedby={folderTag ? folderLabelId : undefined}
        // While selecting, the row's checkbox is the keyboard and screen
        // reader control; a click anywhere on the row toggles it.
        aria-hidden={selecting || undefined}
        tabIndex={selecting ? -1 : undefined}
        className={ROW_OPENER_CLASS}
        onClick={(event) => {
          if (consumeLongPress()) {
            event.preventDefault();
            return;
          }
          if (!selecting) return;
          event.preventDefault();
          linkSelection.toggle(idea.id, { shiftKey: event.shiftKey });
        }}
      />
      <RowSelectSlot
        id={idea.id}
        label={`Select ${title}`}
        selected={selected}
        selecting={selecting}
        consumeLongPress={consumeLongPress}
        onTap={tapToSelect}
      >
        {coverSrc ? (
          <IdeaCoverIcon key={coverSrc} src={coverSrc} size="row" />
        ) : (
          <Lightbulb
            aria-hidden
            className="size-5 text-muted-foreground max-md:size-6"
          />
        )}
        {folderTag ? (
          <FolderBadge
            key={folderTag.id}
            folder={folderTag}
            arrive={badgeArrives}
          />
        ) : null}
      </RowSelectSlot>
      {/* min-w-0: the title shrinks to an ellipsis instead of widening the
          row (see LinkItem). */}
      <ItemContent className="min-w-0 self-start pt-1.5 max-md:pt-1">
        <ItemTitle className="max-w-full overflow-visible">
          <Typography
            size="small"
            className="block truncate font-medium text-accent-foreground max-md:text-base max-md:leading-6"
            dir="auto"
          >
            {title}
          </Typography>
          <Typography
            component="span"
            size="small"
            className={ROW_SECOND_LINE_CLASS}
            suppressHydrationWarning
          >
            {formatIdeaMeta(idea.updatedAt.getTime(), now)}
          </Typography>
          {folderTag ? (
            <FolderTagLabel id={folderLabelId} folder={folderTag} />
          ) : null}
        </ItemTitle>
      </ItemContent>
      <ItemActions
        data-row-actions
        inert={selecting}
        className={rowActionsClass({ hidden: selecting })}
      >
        {ideaFolder ? <FolderLinkButton folder={ideaFolder} /> : null}
        <IdeaMenu idea={idea} onDelete={deleteRow} />
      </ItemActions>
      {/* While selecting, a tap anywhere on the row toggles it, with a
          tick (touch). Above the link, under the checkbox. */}
      {selecting ? (
        <HapticTarget className="z-[5]" onTap={tapToSelect} />
      ) : null}
    </Item>
  );
}
