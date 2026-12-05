"use client";

import { useFolderActions } from "@/hooks/use-folders";
import { useIsPhone } from "@/hooks/use-is-phone";
import { haptic } from "@/lib/haptics";
import type { IdeaItem } from "@/utils/feed";
import NextLink from "next/link";
import { MoreH, Trash2 } from "reicon-react";
import { DropdownWrapper } from "./dropdown-wrapper";
import { FolderEmoji } from "./folder-emoji";
import { useLinkFolder } from "./folder-tag";
import { HapticTarget } from "./haptic-target";
import { LinkFolderSubmenu } from "./link-folder-submenu";
import { Typography } from "./typography";
import { Button } from "./ui/button";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";

/**
 * An idea's `⋯` menu in Home's (or a folder's) list, row or card: "Go to
 * [folder]" (off a folder page, when it's filed), "Move to folder" (the
 * link menu's folders, in place on phones) and Delete. Moves go through the
 * bulk move (its toast and Undo); Delete is the link row's (`onDelete`:
 * the row fades out, then deletes with Undo). Deleting an idea never
 * touches the links or folders it mentions.
 */
export function IdeaMenu({
  idea,
  onDelete,
  onOpenChange,
}: {
  idea: IdeaItem;
  /** Delete was chosen. `byKeyboard`: with Enter/Space rather than a click. */
  onDelete: (opts: { byKeyboard: boolean }) => void;
  /** The menu opened or closed (e.g. to keep its trigger shown meanwhile). */
  onOpenChange?: (open: boolean) => void;
}) {
  const isPhone = useIsPhone();
  const ideaFolder = useLinkFolder(idea);
  const { moveLinks } = useFolderActions();

  return (
    <DropdownWrapper
      onOpenChange={onOpenChange}
      trigger={
        <Button
          aria-label="Open idea menu"
          variant="ghost"
          size="icon-sm"
          // A 44px hit area around the 32px button (fits the row's padding).
          className="relative cursor-pointer text-muted-foreground after:absolute after:-inset-1.5"
        >
          <MoreH />
        </Button>
      }
      align="end"
      // Phones: one fixed width, so opening "Move to folder" (in place)
      // doesn't resize the menu (as `LinkMenu`).
      className={isPhone ? "w-60" : "w-full"}
    >
      <DropdownMenuGroup>
        {ideaFolder ? (
          <>
            {/* A real link: Cmd/Ctrl-click opens the folder in a new tab. */}
            <DropdownMenuItem asChild>
              <NextLink href={`/folders/${ideaFolder.slug}`}>
                <FolderEmoji emoji={ideaFolder.emoji} />
                <Typography
                  component="span"
                  size="small"
                  className="min-w-0 flex-1 truncate text-foreground"
                >
                  Go to {ideaFolder.name}
                </Typography>
              </NextLink>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <LinkFolderSubmenu
          link={idea}
          onMove={(folderId) => {
            void moveLinks([idea.id], folderId, { noun: "idea" });
          }}
        />
        <DropdownMenuItem
          data-cy="delete-idea-menu-item"
          variant="destructive"
          // A click from the keyboard (Enter/Space) has no pointer: detail 0.
          onClick={(event) => {
            const byKeyboard = event.detail === 0;
            if (!byKeyboard) haptic("warning");
            onDelete({ byKeyboard });
          }}
        >
          <Trash2 /> Delete
          <HapticTarget />
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </DropdownWrapper>
  );
}
