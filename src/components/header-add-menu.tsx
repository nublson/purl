"use client";

import { useIsDemo } from "@/contexts/demo-mode-context";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useCurrentFolder, useFolders } from "@/hooks/use-folders";
import { addLinksPopover, ADD_LINKS_SHORTCUT } from "@/lib/add-links-popover";
import { newIdeaPath } from "@/lib/ideas-path";
import { isOverlayOpen, isTypingTarget } from "@/lib/keyboard";
import { isApplePlatform } from "@/lib/platform";
import Link from "next/link";
import { Chrome, Export5, FolderPlus, Lightbulb, Plus } from "reicon-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AddLinksPopover } from "./add-links-popover";
import { DialogFolderForm } from "./dialog-folder-form";
import { DropdownWrapper } from "./dropdown-wrapper";
import { Button } from "./ui/button";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { Kbd } from "./ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

// Chrome Web Store listing for the extension; the section is hidden until set.
const CHROME_EXTENSION_URL = safeHttpsUrl(
  process.env.NEXT_PUBLIC_CHROME_EXTENSION_URL,
);

/** The platform never changes while the page is open. */
const noSubscription = () => () => {};

function safeHttpsUrl(value: string | undefined) {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/**
 * The header's + menu, for pointers that hover (desktop): headed by the
 * paste-anywhere hint, then New idea (with Ideas on; filed in the folder on
 * a folder page), New folder and the apps and extensions. Nothing else: saving,
 * uploading and adding links have their own ways in (paste, drop, `U`, the
 * search field, `A`). Touch screens start ideas from `NewIdeaButton`. On a folder page `A` opens `AddLinksPopover` under
 * the + button.
 */
export function HeaderAddMenu() {
  const currentFolder = useCurrentFolder();
  const isDemo = useIsDemo();
  const { ideasEnabled } = useCurrentUser();
  const canStartIdea = ideasEnabled && !isDemo;
  const { folders, max } = useFolders();
  const atFolderCap = folders.length >= max;
  const folderCapHintId = useId();
  // New folder opens its dialog once the menu has closed, and the dialog
  // hands focus back to the + button when it closes.
  const wantsNewFolder = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const hintId = useId();
  // The server can't know the platform: Ctrl+V until hydrated.
  const pasteKeys = useSyncExternalStore(
    noSubscription,
    () => (isApplePlatform() ? "⌘V" : "Ctrl+V"),
    () => "Ctrl+V",
  );

  // `A` on a folder page opens "Add links" (not while typing, or with a
  // dialog or menu open).
  useEffect(() => {
    if (!currentFolder || isDemo) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      if (event.key.toLowerCase() !== ADD_LINKS_SHORTCUT.toLowerCase()) return;
      if (isTypingTarget(event.target) || isOverlayOpen()) return;
      event.preventDefault();
      addLinksPopover.open("header");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [currentFolder, isDemo]);

  // The paste hint also describes the button: inside the menu it's a label,
  // which screen readers skip while moving between the menu's items.
  const trigger = (
    <Button
      ref={triggerRef}
      aria-label="Add"
      aria-describedby={hintId}
      variant="ghost"
      size="icon-sm"
      className="hidden cursor-pointer text-muted-foreground [@media(hover:hover)]:inline-flex"
    >
      <Plus />
    </Button>
  );

  // In the demo without the extension's link the menu would hold no items,
  // only the hint: a tooltip instead.
  const menu = isDemo && !CHROME_EXTENSION_URL ? (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        Paste to save
        <Kbd>{pasteKeys}</Kbd>
      </TooltipContent>
    </Tooltip>
  ) : (
    <DropdownWrapper
      align="end"
      className="w-64"
      trigger={trigger}
      onCloseAutoFocus={() => {
        if (!wantsNewFolder.current) return;
        wantsNewFolder.current = false;
        setNewFolderOpen(true);
      }}
    >
      <DropdownMenuLabel className="flex flex-col gap-1 px-2 py-1.5">
        <span className="text-sm font-medium text-foreground">
          Paste to save
        </span>
        <span className="text-xs font-normal text-muted-foreground">
          Press <Kbd>{pasteKeys}</Kbd> anywhere on this page to save a
          link.
        </span>
      </DropdownMenuLabel>
      {!isDemo && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {canStartIdea && (
              <DropdownMenuItem asChild>
                <Link
                  href={newIdeaPath(currentFolder?.id)}
                  data-cy="menu-new-idea"
                >
                  <Lightbulb />
                  New idea
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={atFolderCap}
              aria-describedby={atFolderCap ? folderCapHintId : undefined}
              data-cy="menu-new-folder"
              onSelect={() => {
                wantsNewFolder.current = true;
              }}
            >
              <FolderPlus />
              New folder
            </DropdownMenuItem>
            {atFolderCap && (
              <p
                id={folderCapHintId}
                className="px-2 pb-1.5 text-xs text-muted-foreground"
              >
                You’ve reached {max} folders. Delete one to add another.
              </p>
            )}
          </DropdownMenuGroup>
        </>
      )}
      {CHROME_EXTENSION_URL && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Apps & Extensions</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <a
                href={CHROME_EXTENSION_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Chrome />
                Chrome Extension
                <span className="sr-only">(opens in new tab)</span>
                <Export5 className="ml-auto text-muted-foreground" />
              </a>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      )}
    </DropdownWrapper>
  );
  const hint = (
    <span id={hintId} hidden>
      Press {pasteKeys} anywhere on this page to save a link.
    </span>
  );
  const newFolderDialog = isDemo ? null : (
    <DialogFolderForm
      mode="create"
      open={newFolderOpen}
      onOpenChange={setNewFolderOpen}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        triggerRef.current?.focus();
      }}
    />
  );

  // On a folder page, "Add links" opens under the + button.
  return currentFolder && !isDemo ? (
    <AddLinksPopover folder={currentFolder} placement="header" align="end">
      <div className="inline-flex">
        {menu}
        {hint}
        {newFolderDialog}
      </div>
    </AddLinksPopover>
  ) : (
    <>
      {menu}
      {hint}
      {newFolderDialog}
    </>
  );
}
