"use client";

import { useFolderActions, useFolders } from "@/hooks/use-folders";
import { afterTap, haptic } from "@/lib/haptics";
import {
  type LinkSwipeSide,
  SWIPE_DELETE_RATIO,
  SWIPE_DELETE_WIDTH,
  SWIPE_FOLDER_STEP,
  SWIPE_FOLDERS,
} from "@/lib/link-swipe";
import { cn } from "@/lib/utils";
import type { Link } from "@/utils/links";
import type { MotionValue } from "motion/react";
import { m, useMotionValueEvent, useTransform } from "motion/react";
import { MoreH, Trash2 } from "reicon-react";
import * as React from "react";
import { DropdownWrapper } from "./dropdown-wrapper";
import { HapticTarget } from "./haptic-target";
import { LINK_FOLDER_LIST, LinkFolderItems } from "./link-folder-submenu";
import { Typography } from "./typography";

/** How much of a folder button is uncovered when it appears. */
const FOLDER_SHOWS_AT = 32;

/**
 * What's behind a swiped link row (`LinkSwipeRow`): the first folders on
 * the left, Delete on the right. Usable only once the row rests open.
 */
export function LinkSwipeActions({
  link,
  x,
  open,
  menuOpen,
  onMenuOpenChange,
  onClose,
  onDelete,
}: {
  link: Link;
  /** The row's offset. */
  x: MotionValue<number>;
  open: LinkSwipeSide | null;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { folders } = useFolders();
  const { moveLink } = useFolderActions();
  const rootRef = React.useRef<HTMLDivElement>(null);
  /** How many folder buttons the row has uncovered. */
  const [uncovered, setUncovered] = React.useState(0);
  /** Letting go now would delete. */
  const [armed, setArmed] = React.useState(false);
  const armedRef = React.useRef(false);
  // Read once: these live only as long as one swipe.
  const widthRef = React.useRef(0);
  React.useLayoutEffect(() => {
    widthRef.current = rootRef.current?.offsetWidth ?? 0;
  }, []);

  const foldersVisibility = useTransform(x, (v) => (v > 0 ? "visible" : "hidden"));
  const deleteVisibility = useTransform(x, (v) => (v < 0 ? "visible" : "hidden"));
  // Delete's label stays in the middle of what the row has uncovered.
  const labelX = useTransform(x, (v) => Math.min(0, (v + SWIPE_DELETE_WIDTH) / 2));

  useMotionValueEvent(x, "change", (value) => {
    setUncovered(
      Math.max(0, Math.floor((value + SWIPE_FOLDER_STEP - FOLDER_SHOWS_AT) / SWIPE_FOLDER_STEP)),
    );
    const next =
      value < 0 && value <= -widthRef.current * SWIPE_DELETE_RATIO;
    if (next === armedRef.current) return;
    armedRef.current = next;
    setArmed(next);
    if (next) haptic("selection");
  });

  return (
    // isolate: the haptic targets' z-index would lift them over the row, and
    // a tap on an open row would hit Delete behind it.
    <div ref={rootRef} className="absolute inset-0 isolate">
      <m.div
        inert={open !== "folders"}
        style={{ visibility: foldersVisibility }}
        className="absolute inset-0 flex items-center gap-1 rounded-md px-2 ring-1 ring-border ring-inset"
      >
        {folders.slice(0, SWIPE_FOLDERS).map((folder, index) => {
          const current = folder.id === link.folderId;
          return (
            <FolderButton
              key={folder.id}
              shown={uncovered > index}
              aria-label={
                current ? `Remove from ${folder.name}` : `Move to ${folder.name}`
              }
              title={folder.name}
              className={cn("bg-secondary", current && "ring-2 ring-foreground")}
              onClick={() => {
                haptic("success");
                afterTap(() => {
                  onClose();
                  void moveLink(link.id, current ? null : folder.id, {
                    from: link.folderId,
                  });
                });
              }}
            >
              <Typography
                component="span"
                aria-hidden="true"
                className="text-lg leading-none"
              >
                {folder.emoji}
              </Typography>
            </FolderButton>
          );
        })}
        {folders.length > SWIPE_FOLDERS ? (
          <DropdownWrapper
            align="start"
            className={LINK_FOLDER_LIST}
            open={menuOpen}
            onOpenChange={(next) => {
              onMenuOpenChange(next);
              if (!next) onClose();
            }}
            // Its button leaves with the closing row.
            onCloseAutoFocus={(event) => event.preventDefault()}
            trigger={
              <FolderButton
                shown={uncovered > SWIPE_FOLDERS}
                aria-label="All folders"
                title="All folders"
              >
                <MoreH className="size-4 text-muted-foreground" />
              </FolderButton>
            }
          >
            <LinkFolderItems link={link} />
          </DropdownWrapper>
        ) : null}
      </m.div>
      {/* red-600, not the `destructive` token: white text on it is 4.8:1,
          as on the folder menu's swiped rows (`SwipeRow`). */}
      <m.button
        type="button"
        inert={open !== "delete"}
        aria-label={`Delete ${link.title}`}
        style={{ visibility: deleteVisibility }}
        className="absolute inset-0 flex cursor-pointer justify-end rounded-md bg-red-600 text-white outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={() => afterTap(onDelete)}
      >
        <m.span
          style={{ x: labelX, width: SWIPE_DELETE_WIDTH }}
          className="flex h-full items-center justify-center"
        >
          <Typography
            component="span"
            size="small"
            className={cn(
              "flex items-center gap-1.5 font-medium text-white transition-[scale] duration-150 ease-out-strong motion-reduce:scale-100",
              armed && "scale-115",
            )}
          >
            <Trash2 className="size-4" /> Delete
          </Typography>
        </m.span>
        <HapticTarget />
      </m.button>
    </div>
  );
}

function FolderButton({
  shown,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & { shown: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        // 44px to touch: the gap between buttons, and the row's padding.
        "relative flex size-10 shrink-0 cursor-pointer touch-manipulation before:absolute before:-inset-x-0.5 before:-inset-y-2 items-center justify-center rounded-full outline-none transition-[opacity,scale] duration-200 ease-out-strong focus-visible:ring-3 focus-visible:ring-ring motion-reduce:scale-100",
        shown ? "scale-100 opacity-100 active:scale-96" : "scale-50 opacity-0",
        className,
      )}
      {...props}
    >
      {children}
      <HapticTarget />
    </button>
  );
}
