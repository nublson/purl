"use client";

import { useLeavingLinks } from "@/lib/leaving-links";
import { LINK_GRID_COLUMNS } from "@/lib/link-view";
import { usePendingLinkDeletes } from "@/lib/pending-link-deletes";
import { cn } from "@/lib/utils";
import { feedItemId, type FeedItem } from "@/utils/feed";
import type { ReactNode } from "react";
import { IdeaCard } from "./idea-card";
import { IdeaItem } from "./idea-item";
import { LinkCard } from "./link-card";
import { LinkItem } from "./link-item";
import { MasonryItem, useMasonry } from "./masonry";
import type { PendingSave } from "@/lib/pending-save";
import type { PendingUpload } from "@/lib/pending-upload";
import { LinkItemSkeleton } from "./skeletons";
import {
  PendingUploadCard,
  PendingUploadRow,
  type PendingUploadActions,
} from "./skeletons/pending-upload";
import { PendingLinkCard } from "./skeletons/pending-link-card";
import { SharedLinkCardSkeleton } from "./skeletons/shared-folder";
import { ItemGroup } from "./ui/item";

/** A row's wrapper in the list (see `LinkGroup`'s rows). */
const ROW_WRAPPER_CLASS =
  "[content-visibility:auto] has-[[data-pearl-morphing]]:[content-visibility:visible] [contain-intrinsic-size:auto_48px] max-md:[contain-intrinsic-size:auto_56px] [&:has(+div_[data-selected])_[data-selected]]:rounded-b-none [&:has([data-selected])+div_[data-selected]]:rounded-t-none";

interface LinkGroupProps {
  label: string;
  /** The day's links and ideas, in display order. */
  items: FeedItem[];
  /** The link just saved: its row plays the arrival (see `LinkItem`). */
  newLinkId?: string | null;
  /** A save in flight here: its placeholder comes first. */
  pending?: PendingSave | null;
  /** Files uploading here, with their Retry/Dismiss: first, in order. */
  uploads?: { items: PendingUpload[]; actions: PendingUploadActions };
  /** How many of the first items load their favicons (or thumbnails) eagerly. */
  eagerFavicons?: number;
}

/**
 * The items still on screen: deleted-but-undoable ones are hidden, and so
 * are ones moved out of this folder once they've faded out.
 */
function useVisibleItems(items: FeedItem[]): FeedItem[] {
  const pendingDeletes = usePendingLinkDeletes();
  const leaving = useLeavingLinks();
  return items.filter((item) => {
    const id = feedItemId(item);
    return (
      pendingDeletes.get(id) !== "hidden" && leaving.get(id)?.phase !== "hidden"
    );
  });
}

/**
 * One day of links and ideas under its heading, as rows (the list view; the grid
 * isn't split by day, see `LinkGrid`).
 */
export const LinkGroup = ({
  label,
  items,
  newLinkId,
  pending,
  uploads,
  eagerFavicons = 0,
}: LinkGroupProps) => {
  const headingId = `link-group-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  // A day whose items are all hidden drops its heading too.
  const visibleItems = useVisibleItems(items);
  if (visibleItems.length === 0 && !pending && !uploads?.items.length) {
    return null;
  }

  return (
    <section
      aria-labelledby={headingId}
      className="w-full flex flex-col justify-start items-start gap-4"
    >
      <h2
        id={headingId}
        data-flip={`day:${label}`}
        className="text-xs text-muted-foreground font-medium ms-2"
      >
        {label}
      </h2>
      <ItemGroup aria-labelledby={headingId} className="w-full gap-0">
        {uploads?.items.map((item) => (
          <div
            key={`upload-${item.id}`}
            role="listitem"
            data-flip={`upload:${item.id}`}
          >
            <PendingUploadRow item={item} {...uploads.actions} />
          </div>
        ))}
        {pending ? (
          <LinkItemSkeleton
            url={pending.url}
            progress={pending.progress}
            animateIn
          />
        ) : null}
        {visibleItems.map((item, index) =>
          item.kind === "idea" ? (
            <div
              key={item.idea.id}
              role="listitem"
              data-flip={`idea:${item.idea.id}`}
              className={ROW_WRAPPER_CLASS}
            >
              <IdeaItem idea={item.idea} />
            </div>
          ) : (
            // content-visibility skips layout/paint for off-screen rows; the
            // intrinsic size (one row) keeps the scrollbar stable. Adjacent
            // selected rows join into one shape: square the corners they
            // share. While a media pearl's icon morphs to or from the viewer,
            // the containment lifts so the morph isn't clipped to the row.
            <div
              key={item.link.id}
              role="listitem"
              data-flip={`link:${item.link.id}`}
              className={ROW_WRAPPER_CLASS}
            >
              <LinkItem
                link={item.link}
                eagerFavicon={index < eagerFavicons}
                arriving={item.link.id === newLinkId}
              />
            </div>
          ),
        )}
      </ItemGroup>
    </section>
  );
};

export type LinkGridGroup = Omit<LinkGroupProps, "newLinkId">;

/**
 * The grid view: every day's cards in one masonry, in order, so a short
 * day doesn't leave its last row half empty before the next day starts.
 * Each day's label rides on its first card (above it, in its cell), so
 * the dates still mark where each day begins.
 */
export function LinkGrid({
  groups,
  newLinkId,
  columns = LINK_GRID_COLUMNS,
}: {
  groups: LinkGridGroup[];
  newLinkId?: string | null;
  /** The grid's column classes (the landing demo stops at three). */
  columns?: string;
}) {
  const { masonry, listRef } = useMasonry(true);
  const pendingDeletes = usePendingLinkDeletes();
  const leaving = useLeavingLinks();
  const isVisible = (item: FeedItem) => {
    const id = feedItemId(item);
    return (
      pendingDeletes.get(id) !== "hidden" && leaving.get(id)?.phase !== "hidden"
    );
  };

  const cells = groups.flatMap((group) => {
    const visible = group.items.filter(isVisible);
    const headingId = `link-group-${group.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    const heading = (
      // From md it sits in the 40px gutter above its card (the first row's
      // in the list's top padding), so the label doesn't push its card
      // down and card tops still line up. Phones' 16px gutter is too
      // tight for it: there it's in the cell, above the card.
      <h2
        id={headingId}
        className="mb-2 text-xs leading-4 font-medium text-muted-foreground md:absolute md:bottom-full md:left-0"
      >
        {group.label}
      </h2>
    );
    const groupCells: { key: string; node: ReactNode; flip?: string }[] = [];
    const uploads = group.uploads;
    if (uploads) {
      for (const item of uploads.items) {
        groupCells.push({
          key: `upload-${item.id}`,
          flip: `upload:${item.id}`,
          node: <PendingUploadCard item={item} {...uploads.actions} />,
        });
      }
    }
    if (group.pending) {
      groupCells.push({
        key: `pending-${group.label}`,
        node: group.pending.progress ? (
          <PendingLinkCard
            pending={{ ...group.pending, progress: group.pending.progress }}
          />
        ) : (
          <SharedLinkCardSkeleton />
        ),
      });
    }
    visible.forEach((item, index) => {
      if (item.kind === "idea") {
        groupCells.push({
          key: item.idea.id,
          flip: `idea:${item.idea.id}`,
          node: <IdeaCard idea={item.idea} dayHeadingId={headingId} />,
        });
        return;
      }
      const link = item.link;
      groupCells.push({
        key: link.id,
        flip: `link:${link.id}`,
        node: (
          <LinkCard
            link={link}
            eagerThumbnail={index < (group.eagerFavicons ?? 0)}
            arriving={link.id === newLinkId}
            dayHeadingId={headingId}
          />
        ),
      });
    });
    return groupCells.map((cell, index) => ({
      ...cell,
      heading: index === 0 ? heading : null,
    }));
  });

  return (
    <ul
      ref={listRef}
      aria-label="Links"
      className={cn(
        // No scroll anchoring on a masonry grid (see useMasonry).
        "grid w-full [overflow-anchor:none]",
        masonry ? "auto-rows-[1px]" : "items-start",
        // Room for the first row's labels (16px, 8px above the card).
        "md:pt-6",
        columns,
      )}
    >
      {cells.map((cell) => (
        <MasonryItem
          key={cell.key}
          flip={cell.flip}
          className={cell.heading ? "relative" : undefined}
        >
          {cell.heading}
          {cell.node}
        </MasonryItem>
      ))}
    </ul>
  );
}
