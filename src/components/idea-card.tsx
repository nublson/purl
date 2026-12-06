"use client";

import { useLinksSyncActions } from "@/hooks/use-links-sync";
import { useLongPress } from "@/hooks/use-long-press";
import {
  CARD_OPENERS_SELECTOR,
  deleteLinkKeepingFocus,
} from "@/lib/delete-link-focus";
import { useNow } from "@/hooks/use-now";
import { haptic } from "@/lib/haptics";
import type { IdeaCover } from "@/lib/ideas-shared";
import { cardAspectRatio } from "@/lib/link-kind";
import { safeRemoteImgSrc } from "@/lib/safe-remote-img-url";
import { ideaHeading, ideaPath } from "@/lib/ideas-path";
import { useLeavingLinks } from "@/lib/leaving-links";
import {
  linkSelection,
  useIsLinkSelected,
  useIsSelectionActive,
} from "@/lib/link-selection";
import { usePendingLinkDeletes } from "@/lib/pending-link-deletes";
import { cn } from "@/lib/utils";
import type { IdeaItem } from "@/utils/feed";
import { formatIdeaMeta } from "@/utils/formatter";
import dynamic from "next/dynamic";
import NextLink from "next/link";
import * as React from "react";
import { Lightbulb } from "reicon-react";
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
  CARD_OPENER_CLASS,
  cardMenuCornerClass,
  ownerCardClass,
} from "./link-card";
import { LINK_CARD_FRAME } from "./shared-link-card";
import { Typography } from "./typography";
import { Checkbox } from "./ui/checkbox";

// Loaded on demand, like the link card's menu; the placeholder is the
// trigger's size, so nothing shifts.
const IdeaMenu = dynamic(() => import("./idea-menu").then((m) => m.IdeaMenu), {
  loading: () => <div className="size-8" aria-hidden />,
});

/**
 * An idea's cover: its first image, full-bleed at its stored ratio (16:10
 * unknown). Drawn at once when the browser already has it, fading in when
 * it lands later; one that fails calls `onFailed` (the card shows the text
 * preview instead, never a broken image).
 */
function IdeaCoverImage({ cover, src, onFailed }: {
  cover: IdeaCover;
  src: string;
  onFailed(): void;
}) {
  const [state, setState] = React.useState<"unknown" | "loading" | "loaded">("unknown");
  const settle = (img: HTMLImageElement) => {
    if (img.naturalWidth > 0) setState("loaded");
    else onFailed();
  };
  // A server-rendered image can finish (or fail) before React hydrates.
  const ref = (img: HTMLImageElement | null) => {
    if (!img || state !== "unknown") return;
    if (img.complete) settle(img);
    else setState("loading");
  };
  return (
    <div
      data-idea-cover-box
      className="relative w-full bg-muted"
      style={{ aspectRatio: cardAspectRatio(cover) }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- remote, any host */}
      <img
        ref={ref}
        data-idea-cover
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        decoding="async"
        loading="lazy"
        onLoad={(event) => settle(event.currentTarget)}
        onError={onFailed}
        className={cn(
          "absolute inset-0 size-full object-cover transition-opacity duration-150 ease-out-strong",
          state === "loading" && "opacity-0",
        )}
      />
    </div>
  );
}

/**
 * An idea in the owner's grid, in the page card's frame, as Notion's
 * gallery shows a page: on top, its cover (the first image) or a preview of
 * its text (up to six lines); then the lightbulb (with the folder badge when
 * tags are on), the title (two lines, "New idea" when empty) and "Idea ·
 * edited 2h ago". The card opens the idea in this tab. It selects like a link's card
 * (`LinkCard`): a checkbox (in the lightbulb's place: a text card has no
 * thumbnail for it to sit on), a long-press on touch, a click (Shift for a
 * range) anywhere while selecting. The top-right corner is `LinkCard`'s.
 */
export function IdeaCard({
  idea,
  dayHeadingId,
  arriving = false,
}: {
  idea: IdeaItem;
  /** The id of its day's heading: the card names its day as its description. */
  dayHeadingId?: string;
  arriving?: boolean;
}) {
  const { notifyLinksChanged } = useLinksSyncActions();
  const anchorRef = React.useRef<HTMLAnchorElement | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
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
  // The cover that failed, by URL: a replaced cover (same card, new data)
  // gets its own try.
  const [failedCover, setFailedCover] = React.useState<string | null>(null);
  const coverSrc =
    idea.cover && idea.cover.url !== failedCover ? safeRemoteImgSrc(idea.cover.url) : null;
  const describedBy =
    [dayHeadingId, folderTag && folderLabelId].filter(Boolean).join(" ") || undefined;
  const { handlers: longPress, consumeLongPress } = useLongPress(() => {
    linkSelection.toggle(idea.id);
    haptic("selection");
  });
  const tapToSelect = ({ shiftKey }: { shiftKey: boolean }) => {
    if (consumeLongPress()) return;
    haptic("selection");
    linkSelection.toggle(idea.id, { shiftKey });
  };

  return (
    <div
      data-cy="idea-card"
      data-selected={selected || undefined}
      className={cn(
        LINK_CARD_FRAME,
        ownerCardClass({ selected, deletePhase, leaving, arriving }),
      )}
      {...longPress}
      onPointerDown={(event) => {
        // A press on the corner's buttons, or inside a portal (an open
        // menu), isn't a long-press on the card.
        const target = event.target as Element;
        if (
          !event.currentTarget.contains(target) ||
          target.closest("[data-card-menu]")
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
        aria-describedby={describedBy}
        aria-hidden={selecting || undefined}
        tabIndex={selecting ? -1 : undefined}
        className={CARD_OPENER_CLASS}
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
      {/* The content is a picture of the idea: clicks go to the link. */}
      {idea.cover && coverSrc ? (
        <div className="pointer-events-none">
          <IdeaCoverImage
            key={idea.cover.url}
            cover={idea.cover}
            src={coverSrc}
            onFailed={() => setFailedCover(idea.cover?.url ?? null)}
          />
        </div>
      ) : idea.snippet ? (
        <p
          data-idea-preview
          dir="auto"
          className="pointer-events-none line-clamp-6 px-3 pt-3 text-sm leading-normal wrap-anywhere text-muted-foreground md:px-4 md:pt-4"
        >
          {idea.snippet}
        </p>
      ) : null}
      {/* The strip's grid is the page card's (`LinkCardStrip`). */}
      <div className="pointer-events-none grid grid-cols-[16px_minmax(0,1fr)] gap-x-2 gap-y-1 p-3 md:gap-x-3 md:p-4">
        <span className="flex h-[1lh] translate-y-px items-center text-sm leading-normal">
          <span className="group/media relative size-4">
            <span
              className={cn(
                "flex size-4 transition-opacity duration-150 ease-out-strong",
                selecting || selected
                  ? "opacity-0"
                  : "group-has-[:focus-visible]/media:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-0",
              )}
            >
              <Lightbulb aria-hidden className="size-4 text-muted-foreground" />
              {folderTag ? (
                <FolderBadge
                  key={folderTag.id}
                  folder={folderTag}
                  inCard
                  arrive={badgeArrives}
                />
              ) : null}
            </span>
            <Checkbox
              checked={selected}
              aria-label={`Select ${title}`}
              className={cn(
                "pointer-events-auto absolute inset-0 z-10 cursor-pointer bg-background transition-opacity duration-150 ease-out-strong",
                selecting || selected
                  ? "opacity-100"
                  : "opacity-0 focus-visible:opacity-100 [@media(hover:hover)]:group-hover/card:opacity-100",
              )}
              onClick={(event) => {
                event.preventDefault();
                if (consumeLongPress()) return;
                linkSelection.toggle(idea.id, { shiftKey: event.shiftKey });
              }}
            />
            {/* Touch: the checkbox's tap, with a tick, over its hit area. */}
            <HapticTarget
              className="pointer-events-auto -inset-x-3 -inset-y-2 z-[11]"
              onTap={tapToSelect}
            />
          </span>
        </span>
        <Typography
          component="span"
          size="small"
          // Clear of the corner's buttons, which follow the page's direction,
          // not the title's: the padding stays outside the dir="auto" span.
          className="block pe-6 wrap-anywhere font-medium text-foreground"
        >
          {/* A right-to-left title reads (and clamps) from its own side. */}
          <span className="line-clamp-2" dir="auto">
            {title}
          </span>
        </Typography>
        <Typography
          component="span"
          size="small"
          className="col-start-2 truncate"
          suppressHydrationWarning
        >
          {formatIdeaMeta(idea.updatedAt.getTime(), now)}
        </Typography>
      </div>
      {folderTag ? <FolderTagLabel id={folderLabelId} folder={folderTag} /> : null}
      <div
        inert={selecting}
        className={cardMenuCornerClass({ selecting, menuOpen })}
        data-card-menu
      >
        {ideaFolder ? <FolderLinkButton folder={ideaFolder} /> : null}
        <IdeaMenu
          idea={idea}
          onOpenChange={setMenuOpen}
          onDelete={({ byKeyboard }) =>
            // Keyboard users land on the next card (link or idea), not the page.
            deleteLinkKeepingFocus({
              linkId: idea.id,
              anchor: anchorRef.current,
              siblingsSelector: CARD_OPENERS_SELECTOR,
              byKeyboard,
              onDeleted: notifyLinksChanged,
              noun: "idea",
            })
          }
        />
      </div>
      {/* While selecting, a tap anywhere on the card toggles it, with a
          tick (touch). Above the link, under the checkbox. */}
      {selecting ? (
        <HapticTarget className="z-[5]" onTap={tapToSelect} />
      ) : null}
    </div>
  );
}
