"use client";

import { useFolders } from "@/hooks/use-folders";
import { cn } from "@/lib/utils";
import { FolderPlus } from "reicon-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DialogFolderForm } from "./dialog-folder-form";
import {
  NEW_FOLDER_BUTTON_MOTION,
  NEW_FOLDER_BUTTON_SPOT,
} from "./omnibox-shell";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/**
 * The quick way to create a folder: a round button at the search field's
 * start (the field makes room for it, `OMNIBOX_BUTTON_ROOM`), on every
 * pointer. It opens the folder dialog; at the folder cap it says so instead.
 *
 * As the bar collapses (scrolling down the list) it steps out: it rides the
 * field's start edge in, shrinking and fading, and takes no taps once the bar is
 * `compact` (until then a tap is still meant for it, not for the row
 * underneath). It stays in the Tab order (and for screen readers): focusing
 * it brings the bar back at once.
 */
export function NewFolderButton({
  compact = false,
  instant = false,
  onPress,
  onFocusIn,
}: {
  /** The bar is compact: step out. */
  compact?: boolean;
  /** Changes state without a transition. */
  instant?: boolean;
  /** A press on the button: one caught while it fades out brings it back. */
  onPress?: () => void;
  /** Focus reached the button: from a keyboard only while compact (taps miss it). */
  onFocusIn?: () => void;
}) {
  const { folders, max } = useFolders();
  const atCap = folders.length >= max;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const viaKeyboard = useRef(false);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={buttonRef}
            type="button"
            aria-label="New folder"
            aria-haspopup="dialog"
            // Not `disabled`: it stays focusable, and a press says why.
            aria-disabled={atCap || undefined}
            data-cy="new-folder-button"
            data-bottom-bar
            data-bar-morph
            data-compact={compact ? "" : undefined}
            data-instant={instant ? "" : undefined}
            className={cn(
              NEW_FOLDER_BUTTON_SPOT,
              "inline-flex cursor-pointer items-center justify-center bg-foreground text-background shadow-[0_2px_4px_-1px_oklch(0_0_0/0.12),0_8px_24px_-4px_oklch(0_0_0/0.24)] outline-none [@media(hover:hover)_and_(pointer:fine)]:hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.96] motion-reduce:active:scale-100",
              // Steps out as the bar collapses (`--bar-p`), keeping its place
              // beside the field's start edge until it has faded. No
              // taps once the bar is the pill; it stays in the Tab order:
              // keyboard focus expands the bar at once.
              NEW_FOLDER_BUTTON_MOTION,
              "data-[compact]:pointer-events-none",
              // Reduced motion: the bar never shrinks, but hover still fades.
              "motion-reduce:transition-[background-color]",
            )}
            onPointerDown={onPress}
            onFocus={onFocusIn}
            onClick={(event) => {
              if (atCap) {
                toast.error(
                  `You’ve reached ${max} folders. Delete one to add another.`,
                );
                return;
              }
              // Enter or Space: a click with no pointer presses.
              viaKeyboard.current = event.detail === 0;
              setOpen(true);
            }}
          >
            <FolderPlus className="size-5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          {atCap ? `Limit of ${max} folders reached` : "New folder"}
        </TooltipContent>
      </Tooltip>
      <DialogFolderForm
        mode="create"
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Back to the button only for a keyboard: after a touch, focus
          // left there would count as using the bar and keep it from
          // shrinking.
          if (viaKeyboard.current) buttonRef.current?.focus();
        }}
      />
    </>
  );
}
