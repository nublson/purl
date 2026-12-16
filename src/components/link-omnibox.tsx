"use client";

import { isOverlayOpen, isTypingTarget } from "@/lib/keyboard";
import { UPLOAD_SHORTCUT } from "@/lib/upload-picker";
import { cn } from "@/lib/utils";
import { Paperclip, Search, X } from "reicon-react";
import * as React from "react";
import { useCurrentUser } from "@/hooks/use-current-user";
import {
  BAR_MOTION,
  BAR_SLOT_MOTION,
  BAR_TEXT_MOTION,
  OMNIBOX_COMPACT,
  OMNIBOX_IDEA_ROOM,
  OMNIBOX_SHELL,
} from "./omnibox-shell";
import { Kbd } from "./ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/** The field's end buttons (✕ and Add files): 32px, quiet until hovered. */
const FIELD_BUTTON =
  "flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground [transition:opacity_150ms_var(--ease-out-strong),scale_150ms_var(--ease-out-strong),filter_150ms_var(--ease-out-strong),color_150ms_ease,background-color_150ms_ease] hover:bg-accent hover:text-foreground active:scale-[0.94] motion-reduce:active:scale-100";

/** A press on the bar outside the field itself and its buttons. */
function onFieldArea(target: EventTarget): boolean {
  return target instanceof Element && !target.closest("input, button");
}

/** Keys that focus the field from anywhere on the page. */
const FOCUS_KEY = "/";

/**
 * The search field pinned to the bottom of Home and folder pages. Typing
 * filters the list (the page owns the query); when the text is a URL
 * (or several: `canSave`), Enter saves it instead. `/` or ⌘/Ctrl+K focuses it, Esc
 * clears it (and leaves it when already empty). With `onAddFiles` (uploads
 * on), an Add files button sits at its end while it's empty.
 *
 * `compact` (scrolling down the list, `useCompactBar`) draws it as a small
 * "Search" pill; it's still the same field, so a tap on it focuses it, and
 * `onFocusIn` lets the page bring it back to full.
 */
export function LinkOmnibox({
  value,
  onChange,
  onSave,
  canSave,
  placeholder,
  onAddFiles,
  compact = false,
  instant = false,
  onFocusIn,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Saves what the field holds; called on Enter when `canSave`. */
  onSave: () => void;
  canSave: boolean;
  placeholder: string;
  /** Opens the page's file picker; no Add files button without it. */
  onAddFiles?: () => void;
  /** Drawn as the compact "Search" pill. */
  compact?: boolean;
  /** Changes state without a transition (focus from a keyboard). */
  instant?: boolean;
  /** The field took focus; `fromPointer` when a tap or click brought it. */
  onFocusIn?: (fromPointer: boolean) => void;
  className?: string;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  // A press on the bar that may focus the field: that focus came from a
  // pointer, not a keyboard. Cleared once the press's click has run.
  const pressed = React.useRef(false);
  const { ideasEnabled } = useCurrentUser();

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const mod = event.metaKey || event.ctrlKey;
      const isFocusKey =
        (event.key === FOCUS_KEY && !mod && !event.altKey) ||
        (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k");
      if (!isFocusKey) return;
      if (isTypingTarget(event.target) || isOverlayOpen()) return;
      event.preventDefault();
      pressed.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    // Floats over the list with no band behind it: its own surface and
    // shadow keep it legible, and rows show around it.
    <form
      role="search"
      data-bottom-bar
      data-compact={compact ? "" : undefined}
      data-instant={instant ? "" : undefined}
      className={cn(
        // Same raised surface and layered shadow as the selection bar.
        OMNIBOX_SHELL,
        ideasEnabled && OMNIBOX_IDEA_ROOM,
        OMNIBOX_COMPACT,
        // Focused: the 1px edge takes the ring color (the input itself has
        // no outline), at once: focus mostly comes from / and ⌘K. Compact: the box shrinks in place (one fixed,
        // isolated element, so its size may animate).
        // No gray tap flash on iOS (the form takes clicks); the pill presses
        // in under the finger instead, before the release expands it.
        "[-webkit-tap-highlight-color:transparent] data-[compact]:active:scale-[0.96]",
        "has-[input:focus-visible]:shadow-[0_0_0_1px_var(--ring),0_2px_4px_-1px_oklch(0_0_0/0.12),0_8px_24px_-4px_oklch(0_0_0/0.24)]",
        BAR_MOTION,
        className,
      )}
      onPointerDown={() => {
        pressed.current = true;
      }}
      onPointerCancel={() => {
        pressed.current = false;
      }}
      // A press that never becomes a click (dragged off): forget it a task
      // later, after any focus it brings, so a later keyboard focus is
      // instant.
      onPointerUp={() => {
        setTimeout(() => {
          pressed.current = false;
        });
      }}
      // A press anywhere on the bar but its buttons is a press on the field
      // (the compact pill is mostly magnifier): keep focus from leaving on
      // mousedown, and focus the field in the click, the same gesture, so
      // iOS raises the keyboard.
      onMouseDown={(event) => {
        if (!onFieldArea(event.target)) return;
        event.preventDefault();
      }}
      onClick={(event) => {
        if (onFieldArea(event.target)) {
          // Still this press, even if its pointerup's task already ran.
          pressed.current = true;
          inputRef.current?.focus();
        }
        setTimeout(() => {
          pressed.current = false;
        });
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave();
        else inputRef.current?.blur();
      }}
    >
      <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        // "Go" on phone keyboards: Enter saves a URL or ends the search.
        enterKeyHint={canSave ? "go" : "search"}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-label="Search your links or paste a link to save"
        placeholder={compact ? "Search" : placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          onFocusIn?.(pressed.current);
          pressed.current = false;
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          if (value) onChange("");
          else event.currentTarget.blur();
        }}
        // 16px text: iOS zooms the page into smaller inputs. A placeholder
        // longer than the field ends in an ellipsis, not a cut glyph.
        className={cn(
          "h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:pointer-fine:text-sm [&::-webkit-search-cancel-button]:hidden",
          BAR_TEXT_MOTION,
        )}
      />
      {/* ✕ (with text) and Add files (empty) share one spot and
          cross-fade: opacity, scale and blur (opacity only with reduced
          motion). Both stay mounted; the hidden one is inert. Without
          uploads, the ✕ alone. Compact, both are hidden and their spot
          takes no room, so "Search" fits the pill. */}
      <div
        className={cn(
          "grid shrink-0 place-items-center *:col-start-1 *:row-start-1",
          BAR_SLOT_MOTION,
        )}
      >
        <button
          type="button"
          aria-label="Clear search"
          inert={!value}
          className={cn(
            FIELD_BUTTON,
            !value &&
              "pointer-events-none scale-25 opacity-0 blur-[4px] motion-reduce:scale-100 motion-reduce:blur-none",
          )}
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
        >
          <X className="size-4" />
        </button>
        {onAddFiles ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Add files"
                aria-keyshortcuts={UPLOAD_SHORTCUT}
                inert={Boolean(value) || compact}
                data-cy="omnibox-add-files"
                className={cn(
                  FIELD_BUTTON,
                  // 44px to the touch, 32px drawn, like the selection bar.
                  "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5",
                  (value || compact) &&
                    "pointer-events-none scale-25 opacity-0 blur-[4px] motion-reduce:scale-100 motion-reduce:blur-none",
                )}
                onClick={onAddFiles}
              >
                <Paperclip className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}>
              Add files
              <Kbd>{UPLOAD_SHORTCUT}</Kbd>
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </form>
  );
}
