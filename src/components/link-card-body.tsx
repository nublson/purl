"use client";

import { useIsAudioPlaying } from "@/hooks/use-audio-player";
import { isViewerKind, linkKind } from "@/lib/link-kind";
import { linkSelection } from "@/lib/link-selection";
import { cn } from "@/lib/utils";
import type { Link } from "@/utils/links";
import dynamic from "next/dynamic";
import { AudioPlayer } from "./audio-player";
import {
  FolderBadge,
  FolderLinkButton,
  useFolderBadgeArrival,
  useFolderTag,
  useLinkFolder,
} from "./folder-tag";
import { HapticTarget } from "./haptic-target";
import { LinkCardContent } from "./shared-link-card";
import { Checkbox } from "./ui/checkbox";

// Loaded on demand, like the rows' menu.
const LinkMenu = dynamic(() => import("./link-menu").then((m) => m.LinkMenu), {
  loading: () => <div className="size-8" aria-hidden />,
});

/**
 * Everything on an owner's card but its frame and opener (`LinkCard`): the
 * face or player, the checkbox, the menu and the touch targets. The
 * expensive part of a card.
 */
export function LinkCardBody({
  link,
  eagerThumbnail,
  demo,
  selecting,
  selected,
  menuOpen,
  onMenuOpenChange,
  onDelete,
  consumeLongPress,
  onTapSelect,
}: {
  link: Link;
  eagerThumbnail: boolean;
  demo: boolean;
  selecting: boolean;
  selected: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  /** Deletes the card and keeps keyboard focus in the grid. */
  onDelete: (opts: { byKeyboard: boolean }) => void;
  consumeLongPress: () => boolean;
  /** A touch tap that selects, with its tick. */
  onTapSelect: (tap: { shiftKey: boolean }) => void;
}) {
  const folderTag = useFolderTag(link);
  const linkFolder = useLinkFolder(link);
  const badgeArrives = useFolderBadgeArrival(folderTag);
  const kind = linkKind(link);
  const audio = kind === "audio";
  // On touch screens a playing audio card's corner shows the playing bars,
  // which do nothing: the corner's tap gives way (a long-press still
  // selects, and while selecting the whole card does).
  const cornerTapOff = useIsAudioPlaying(audio ? link.id : null) && !selecting;

  const badge = folderTag ? (
    <FolderBadge key={folderTag.id} folder={folderTag} inCard arrive={badgeArrives} />
  ) : null;

  return (
    <>
      {/* The content is a picture of the link: clicks go to the link. */}
      <div className="pointer-events-none flex flex-col">
        {audio ? (
          <AudioPlayer
            link={link}
            surface="card"
            badge={badge}
            inert={selecting}
            // The checkbox takes the corner on hover, on its keyboard focus
            // and while selecting (the demo has none).
            indicatorClassName={
              demo
                ? undefined
                : cn(
                    selecting && "opacity-0",
                    "[@media(hover:hover)]:group-hover/card:opacity-0 group-has-[[role=checkbox]:focus-visible]/card:opacity-0",
                  )
            }
          />
        ) : (
          <LinkCardContent
            link={link}
            eagerThumbnail={eagerThumbnail}
            mediaAnchor={!demo && isViewerKind(kind)}
            badge={badge}
          />
        )}
      </div>
      {demo ? null : (
        <>
          {/* The checkbox (and its touch tap) in the top-left corner. */}
          <Checkbox
            checked={selected}
            aria-label={`Select ${link.title}`}
            className={cn(
              "absolute top-2 left-2 z-10 cursor-pointer bg-background shadow-sm transition-opacity duration-150 ease-out-strong",
              cornerTapOff && "pointer-coarse:pointer-events-none",
              selecting || selected
                ? "opacity-100"
                : "opacity-0 focus-visible:opacity-100 [@media(hover:hover)]:group-hover/card:opacity-100",
            )}
            onClick={(event) => {
              event.preventDefault();
              if (consumeLongPress()) return;
              linkSelection.toggle(link.id, { shiftKey: event.shiftKey });
            }}
          />
          {/* Touch: the checkbox's tap, with a tick, over its hit area (its
          after: extension included: 40×32 around the 16px box at 8, 8). */}
          {cornerTapOff ? null : (
            <HapticTarget
              inList
              className="inset-auto top-0 -left-1 z-[11] h-8 w-10"
              onTap={onTapSelect}
            />
          )}
          {/* The menu shows on hover or focus with a pointer, always on
          touch, and while it's open; hidden (and inert) while selecting:
          every action goes through the selection bar then. */}
          <div
            inert={selecting}
            className={cn(
              "absolute top-1.5 right-1.5 z-10 flex rounded-md bg-background/80 backdrop-blur-sm transition-opacity duration-150 ease-out-strong",
              selecting
                ? "invisible opacity-0"
                : menuOpen
                  ? "opacity-100"
                  : "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:group-has-[:focus-visible]/card:opacity-100",
            )}
            data-card-menu
          >
            {linkFolder ? <FolderLinkButton folder={linkFolder} /> : null}
            <LinkMenu link={link} onOpenChange={onMenuOpenChange} onDelete={onDelete} />
          </div>
        </>
      )}
      {/* While selecting, a tap anywhere on the card toggles it, with a
          tick (touch); also where a long-press's lift lands. Above the
          link, under the checkbox. */}
      {selecting ? <HapticTarget inList className="z-[5]" onTap={onTapSelect} /> : null}
    </>
  );
}
