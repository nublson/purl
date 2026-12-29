"use client";

import { linkSelection } from "@/lib/link-selection";
import type { PendingLinkDeletePhase } from "@/lib/pending-link-deletes";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { HapticTarget } from "./haptic-target";
import { Checkbox } from "./ui/checkbox";
import { ItemMedia } from "./ui/item";

/**
 * The pieces of a row in the owner's list (`LinkItem`): the row's frame, its opener's box, the icon slot that
 * gives way to the selection checkbox, and the floating actions.
 */

/**
 * The row's opener (its link or media button): over the whole row, under
 * its controls. ring-inset: the list clips each row to its box
 * (content-visibility), so a ring drawn outside it would be cut to the
 * corners.
 */
export const ROW_OPENER_CLASS =
  "absolute inset-0 z-0 w-full rounded-md outline-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset";

/**
 * A row's second line beside its title (a link's domain or `uploadMeta`): one line, never wrapping, and at most 256px
 * wide (more than any domain needs), so the title is what
 * truncates. Hidden on phones, where rows show the title alone.
 */
export const ROW_SECOND_LINE_CLASS =
  "hidden max-w-64 shrink-0 truncate font-normal text-muted-foreground md:block";

/** The row's frame, its tints and its exit / Undo motion. */
export function rowClass({
  selected,
  deletePhase,
  leaving,
}: {
  selected: boolean;
  deletePhase: PendingLinkDeletePhase | undefined;
  leaving: boolean;
}) {
  return cn(
    // border-0: Item's 1px border is for its outline variant and its own
    // focus ring; this row uses neither (the link draws the focus ring).
    // Two columns: the actions float over the row's end (see
    // rowActionsClass), so the text takes the whole width.
    "w-full border-0 p-2 gap-4 grid min-h-12 grid-cols-[20px_1fr] relative max-md:min-h-14 max-md:grid-cols-[24px_1fr] max-md:py-3 transition-none hover:bg-accent/40 pointer-coarse:active:bg-accent/40 data-[state=open]:bg-accent/40 has-data-[state=open]:bg-accent/40",
    // The row's color, opaque (its tints are translucent over the page),
    // for what sits on it: the floating actions and the folder badge.
    "[--row-bg:var(--color-background)] pointer-coarse:active:[--row-bg:color-mix(in_oklab,var(--color-accent)_40%,var(--color-background))] hover:[--row-bg:color-mix(in_oklab,var(--color-accent)_40%,var(--color-background))] data-[state=open]:[--row-bg:color-mix(in_oklab,var(--color-accent)_40%,var(--color-background))] has-data-[state=open]:[--row-bg:color-mix(in_oklab,var(--color-accent)_40%,var(--color-background))]",
    // Swiped (`LinkSwipeRow`): the pressed tint, for as long as it's held or open.
    "group-data-swiping/swipe:bg-accent/40 group-data-swiping/swipe:[--row-bg:color-mix(in_oklab,var(--color-accent)_40%,var(--color-background))]",
    // Touch has no hover: the row tints while pressed instead (the
    // browser's tap highlight is off: Tailwind's preflight), at the press.
    // Touch: a long-press selects the row, so it must not also start a
    // text selection (which then spreads to the headings around it).
    "[@media(pointer:coarse)]:select-none",
    selected && "bg-accent/60 hover:bg-accent/60 pointer-coarse:active:bg-accent/60",
    (deletePhase === "fading" || leaving) &&
      "pointer-events-none animate-out fade-out-0 slide-out-to-left-2 duration-200",
    // Undo: back in the way it left (fade only with reduced motion).
    deletePhase === "restoring" &&
      "animate-in fade-in-0 slide-in-from-left-2 duration-200 ease-out-strong motion-reduce:[--tw-enter-translate-x:0]",
  );
}

/**
 * The row's actions, floated over its end instead of holding a column, so
 * the title takes the whole width. Always shown on touch (covering the
 * title's end); with a pointer that hovers, only on hover, keyboard focus
 * or with the menu open. Its backing is the row's color, fading in over
 * 24px, so it covers the text's end cleanly. Hidden (and inert) while
 * selecting.
 */
export function rowActionsClass({ hidden }: { hidden: boolean }) {
  return cn(
    hidden && "invisible",
    "absolute inset-y-0 end-0 rounded-e-md bg-(--row-bg) ps-6 pe-2 [mask-image:linear-gradient(to_right,transparent,black_24px)]",
    "z-10 opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 [@media(hover:hover)]:group-has-[:focus-visible]/item:opacity-100 group-data-[state=open]/item:opacity-100 has-data-[state=open]:opacity-100",
  );
}

/**
 * The row's icon slot: the icon (favicon, media icon…) and its folder badge,
 * giving way to the selection checkbox on hover (pointer devices) or
 * keyboard focus, and on every row while selecting. The demo has no
 * checkbox.
 */
export function RowSelectSlot({
  id,
  label,
  selected,
  selecting,
  demo = false,
  consumeLongPress,
  onTap,
  children,
}: {
  /** The row's id in the selection. */
  id: string;
  /** The checkbox's name ("Select <title>"). */
  label: string;
  selected: boolean;
  selecting: boolean;
  demo?: boolean;
  /** True once after a long-press started here (it already toggled). */
  consumeLongPress: () => boolean;
  /** A touch tap on the checkbox (with its tick). */
  onTap: (event: { shiftKey: boolean }) => void;
  /** The icon and its badge. */
  children: ReactNode;
}) {
  return (
    <ItemMedia
      variant="image"
      // A slot exactly one title line tall (h-lh, in the title's type),
      // starting where the title does (pt-1.5): the icon centers on the
      // title's first line, however many lines follow. The middle of the
      // line box reads as the middle of a title in mixed case; the middle
      // of the lowercase letters sat ~1.5px low beside capitals.
      // Phones: a 16px title on a 24px line, so a 24px icon, 4px down.
      className="mt-1.5 h-lh w-5 self-start overflow-visible text-sm leading-normal max-md:mt-1 max-md:w-6 max-md:text-base max-md:leading-6"
    >
      <div className="group/media relative size-5 rounded max-md:size-6">
        <div
          data-cy="row-favicon"
          className={cn(
            // Morphs into the checkbox: it shrinks to the checkbox's size
            // (16/20) as it fades while the checkbox settles from the
            // icon's (20/16), so they read as one shape changing size. The
            // badge rides along. Reduced motion keeps the fade only.
            "absolute inset-0 transition-[opacity,scale] duration-150 ease-out-strong",
            demo
              ? null
              : selecting
                ? "opacity-0 motion-safe:scale-80"
                : // Keyboard focus only: a mouse click leaves focus on the
                  // checkbox, and the icon must come back once you move away.
                  // While its icon morphs to or from the media viewer it
                  // stays whole, hovered or not: the morph lands in it.
                  "[@media(hover:hover)]:group-hover/item:opacity-0 motion-safe:[@media(hover:hover)]:group-hover/item:scale-80 group-has-[:focus-visible]/media:opacity-0 motion-safe:group-has-[:focus-visible]/media:scale-80 group-has-[[data-pearl-morphing]]/item:opacity-100! group-has-[[data-pearl-morphing]]/item:scale-100!",
          )}
        >
          {children}
        </div>
        {demo ? null : (
          <>
            <Checkbox
              checked={selected}
              aria-label={label}
              className={cn(
                "absolute inset-0.5 z-10 size-4 cursor-pointer bg-background max-md:size-5 transition-[opacity,scale,box-shadow] duration-150 ease-out-strong",
                selecting
                  ? "opacity-100"
                  : // Hidden while the icon morphs (the favicon shows).
                    "opacity-0 motion-safe:scale-125 focus-visible:opacity-100 motion-safe:focus-visible:scale-100 [@media(hover:hover)]:group-hover/item:opacity-100 motion-safe:[@media(hover:hover)]:group-hover/item:scale-100 group-has-[[data-pearl-morphing]]/item:opacity-0!",
              )}
              onClick={(event) => {
                event.preventDefault();
                // A long-press started here already toggled the row.
                if (consumeLongPress()) return;
                linkSelection.toggle(id, { shiftKey: event.shiftKey });
              }}
            />
            {/* Touch: the checkbox's tap, with a tick. Over its hit area (its
                after: extension included); the checkbox's own onClick stays
                for the mouse and keyboard. */}
            <HapticTarget
              inList
              className="-inset-x-2.5 -inset-y-1.5 z-[11]"
              onTap={onTap}
            />
          </>
        )}
      </div>
    </ItemMedia>
  );
}
