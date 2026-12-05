"use client";

import { useIsDemo } from "@/contexts/demo-mode-context";
import { useLinkView } from "@/contexts/link-view-context";
import { useCurrentUser } from "@/hooks/use-current-user";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { Lightbulb, Tag5, Video } from "reicon-react";
import { HapticTarget } from "./haptic-target";
import { DropdownMenuCheckboxItem } from "./ui/dropdown-menu";

/**
 * "Folder tags" in the user menu's Layout group: whether Home tags each
 * link with its folder. A checkbox item (announced as on / off) drawn
 * with a switch; the menu stays open, so the list can be seen changing.
 */
export function FolderTagsMenuItem() {
  const { folderTags, setFolderTags } = useLinkView();
  const isDemo = useIsDemo();
  return (
    <DropdownMenuCheckboxItem
      checked={folderTags}
      disabled={isDemo}
      data-cy="folder-tags-toggle"
      // The switch is the indicator: no check mark, no room kept for one.
      className="pr-2 [&>[data-slot=dropdown-menu-checkbox-item-indicator]]:hidden"
      onSelect={(event) => event.preventDefault()}
      onCheckedChange={(checked) => {
        haptic("selection");
        setFolderTags(checked === true);
      }}
    >
      <Tag5 />
      Folder tags
      <SwitchIndicator on={folderTags} />
      <HapticTarget />
    </DropdownMenuCheckboxItem>
  );
}

/**
 * "Play videos" in the user menu's Layout group: whether video pearls play
 * (muted, looping) in the grid while in view. Off, they stay on their
 * poster and play only while hovered, as under reduced motion; it is the
 * pause control WCAG 2.2.2 asks for on moving content that starts by
 * itself. A checkbox item drawn with a switch, like Folder tags.
 */
export function PlayVideosMenuItem() {
  const { playVideos, setPlayVideos } = useLinkView();
  const isDemo = useIsDemo();
  return (
    <DropdownMenuCheckboxItem
      checked={playVideos}
      disabled={isDemo}
      data-cy="play-videos-toggle"
      className="pr-2 [&>[data-slot=dropdown-menu-checkbox-item-indicator]]:hidden"
      onSelect={(event) => event.preventDefault()}
      onCheckedChange={(checked) => {
        haptic("selection");
        setPlayVideos(checked === true);
      }}
    >
      <Video />
      Play videos
      <SwitchIndicator on={playVideos} />
      <HapticTarget />
    </DropdownMenuCheckboxItem>
  );
}

/**
 * "Start on new idea" in the user menu's Layout group: whether opening
 * the app (`/`, the installed app, after sign-in) lands on a new idea
 * instead of Home (`User.startPage`, applied by `startPathFor`). Only for
 * users with Ideas. A checkbox item drawn with a switch, like Folder tags.
 */
export function StartPageMenuItem() {
  const { startPage, setStartPage } = useLinkView();
  const { ideasEnabled } = useCurrentUser();
  const isDemo = useIsDemo();
  if (!ideasEnabled || isDemo) return null;
  const on = startPage === "new-idea";
  return (
    <DropdownMenuCheckboxItem
      checked={on}
      data-cy="start-page-toggle"
      className="pr-2 [&>[data-slot=dropdown-menu-checkbox-item-indicator]]:hidden"
      onSelect={(event) => event.preventDefault()}
      onCheckedChange={(checked) => {
        haptic("selection");
        setStartPage(checked === true ? "new-idea" : "home");
      }}
    >
      <Lightbulb />
      Start on new idea
      <SwitchIndicator on={on} />
      <HapticTarget />
    </DropdownMenuCheckboxItem>
  );
}

/**
 * The switch's look (ui/switch) without its button: the menu item is the
 * control, and a button can't sit inside it.
 */
export function SwitchIndicator({ on, busy = false }: { on: boolean; busy?: boolean }) {
  return (
    <span
      aria-hidden
      data-state={on ? "checked" : "unchecked"}
      data-busy={busy || undefined}
      className={cn(
        "ms-auto inline-flex h-[18.4px] w-[32px] shrink-0 items-center rounded-full border border-transparent shadow-xs transition-[background-color,opacity] duration-150 ease-out-strong",
        on ? "bg-primary" : "bg-input dark:bg-input/80",
        busy && "opacity-50",
      )}
    >
      <span
        className={cn(
          "block size-4 rounded-full transition-transform duration-150 ease-out-strong motion-reduce:transition-none",
          on
            ? "translate-x-[calc(100%-2px)] bg-background dark:bg-primary-foreground"
            : "translate-x-0 bg-background dark:bg-foreground",
        )}
      />
    </span>
  );
}
