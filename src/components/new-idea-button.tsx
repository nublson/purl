"use client";

import { useCurrentUser } from "@/hooks/use-current-user";
import { useCurrentFolder, useFolders } from "@/hooks/use-folders";
import { useLongPress } from "@/hooks/use-long-press";
import { preloadIdeaEditor } from "@/components/ideas/idea-editor-lazy";
import { haptic } from "@/lib/haptics";
import { holdKeyboard } from "@/lib/keyboard-handoff";
import { NEW_IDEA_SHORTCUT, newIdeaPath } from "@/lib/ideas-path";
import { isOverlayOpen, isTypingTarget } from "@/lib/keyboard";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderPlus, Lightbulb } from "reicon-react";
import { useEffect, useRef, useState } from "react";
import { DialogFolderForm } from "./dialog-folder-form";
import {
  NEW_IDEA_BUTTON_MOTION,
  NEW_IDEA_BUTTON_SPOT,
  NEW_IDEA_FAN_SPOT,
} from "./omnibox-shell";
import { Kbd } from "./ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

type Choice = "idea" | "folder";

/** The fan's exit (a dismiss, not a pick): matches its `duration-150`. */
const FAN_EXIT_MS = 150;

/** The fan's choice under a point, skipping disabled ones. */
function choiceAt(x: number, y: number): Choice | null {
  const el = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-fan-choice]:not(:disabled)");
  return (el?.dataset.fanChoice as Choice | undefined) ?? null;
}

/**
 * The quick way to start an idea: a round button at the search field's
 * start (the field makes room for it, `OMNIBOX_IDEA_ROOM`), on every
 * pointer, plus `N` (not while typing or with a dialog or menu open, like
 * `A` and `U`). Only with Ideas on. On a folder page the new idea is filed
 * in that folder (`/ideas/new?folder=<id>`).
 *
 * On touch screens a long-press fans out New idea and New folder above it
 * (`data-new-idea-fan`): slide onto one and lift to pick it in one gesture,
 * or lift elsewhere and tap one. ↑ on the focused button opens it from a
 * keyboard; Esc or a tap outside closes it.
 *
 * While the bar is `compact` (scrolling down the list) it steps out: fades
 * and shrinks a little, and takes no taps once it's gone (until then a tap
 * is still meant for it, not for the row underneath). It stays in the Tab order (and
 * for screen readers): focusing it brings the bar back at once.
 */
export function NewIdeaButton({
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
} = {}) {
  const { ideasEnabled } = useCurrentUser();
  const folder = useCurrentFolder();
  const { folders, max } = useFolders();
  const atFolderCap = folders.length >= max;
  const router = useRouter();
  const href = newIdeaPath(folder?.id);
  const buttonRef = useRef<HTMLAnchorElement>(null);
  const fanRef = useRef<HTMLDivElement>(null);
  // "closing" plays the fan's exit before it unmounts; a keyboard-opened
  // fan (`still`) neither enters nor leaves with motion.
  const [fan, setFan] = useState<"closed" | "open" | "closing">("closed");
  const [still, setStill] = useState(false);
  const fanOpen = fan === "open";
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hovered, setHovered] = useState<Choice | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const openFan = (viaKeyboard: boolean) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setStill(viaKeyboard);
    setFan("open");
  };
  const { handlers, consumeLongPress, cancel } = useLongPress(() => {
    haptic("selection");
    openFan(false);
  });
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  /** Closes the fan: with its exit when dismissed, at once when a pick takes over. */
  const closeFan = ({ refocus = false, instant = false } = {}) => {
    setHovered(null);
    if (refocus) buttonRef.current?.focus();
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (instant || still) {
      setFan("closed");
      return;
    }
    setFan("closing");
    closeTimer.current = setTimeout(() => setFan("closed"), FAN_EXIT_MS);
  };
  const pick = (choice: Choice) => {
    closeFan({ instant: true });
    if (choice === "idea") {
      holdKeyboard();
      router.push(href);
    }
    else setNewFolderOpen(true);
  };

  // The editor's chunk, ahead of the click: once the page is idle (touch
  // and the N key have no hover to warn of them), or on hover or focus.
  useEffect(() => {
    if (!ideasEnabled) return;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preloadIdeaEditor, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preloadIdeaEditor, 2000);
    return () => window.clearTimeout(id);
  }, [ideasEnabled]);

  useEffect(() => {
    if (!ideasEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      if (event.key.toLowerCase() !== NEW_IDEA_SHORTCUT.toLowerCase()) return;
      if (isTypingTarget(event.target) || isOverlayOpen()) return;
      event.preventDefault();
      router.push(href);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [ideasEnabled, href, router]);

  if (!ideasEnabled) return null;
  return (
    <>
      {fan !== "closed" && (
        <>
          <div
            aria-hidden
            data-state={fan}
            className={cn(
              "fixed inset-0 z-40 touch-none bg-background/60",
              fan === "closing" && "pointer-events-none",
              !still &&
                "duration-150 ease-out-strong data-[state=closing]:animate-out data-[state=closing]:fade-out-0 data-[state=closing]:fill-mode-forwards data-[state=open]:animate-in data-[state=open]:fade-in-0",
            )}
            onClick={() => closeFan()}
          />
          <div
            ref={fanRef}
            role="menu"
            aria-label="Start something new"
            data-new-idea-fan={fan}
            className={cn(
              NEW_IDEA_FAN_SPOT,
              "group/fan z-50 flex flex-col-reverse items-start gap-2",
              fan === "closing" && "pointer-events-none",
            )}
            onKeyDown={(event) => {
              const items = [
                ...(fanRef.current?.querySelectorAll<HTMLButtonElement>(
                  "[data-fan-choice]:not(:disabled)",
                ) ?? []),
              ];
              const at = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (event.key === "Escape") {
                event.preventDefault();
                closeFan({ refocus: true });
              } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                // Items are in DOM order, idea first; on screen idea is lowest.
                const step = event.key === "ArrowUp" ? 1 : -1;
                items[(at + step + items.length) % items.length]?.focus();
              } else if (event.key === "Tab") {
                closeFan();
              }
            }}
          >
            <FanChoice
              choice="idea"
              label="New idea"
              icon={<Lightbulb className="size-5" />}
              hovered={hovered === "idea"}
              onPick={pick}
              index={0}
              still={still}
              autoFocus
            />
            <FanChoice
              choice="folder"
              label="New folder"
              icon={<FolderPlus className="size-5" />}
              hovered={hovered === "folder"}
              index={1}
              still={still}
              disabled={atFolderCap}
              hint={atFolderCap ? `Limit of ${max} reached` : undefined}
              onPick={pick}
            />
          </div>
        </>
      )}
      <Tooltip open={fan === "closed" ? undefined : false}>
        <TooltipTrigger asChild>
          <Link
            ref={buttonRef}
            href={href}
            // The whole page, not just its loading frame: a new idea has no
            // content to go stale, so the click shows the editor at once
            // (React holds content back ~300ms once a fallback has shown).
            prefetch
            aria-label="New idea"
            aria-keyshortcuts={NEW_IDEA_SHORTCUT}
            aria-haspopup="menu"
            aria-expanded={fanOpen}
            data-cy="new-idea-button"
            data-bottom-bar
            data-compact={compact ? "" : undefined}
            data-instant={instant ? "" : undefined}
            draggable={false}
            className={cn(
              NEW_IDEA_BUTTON_SPOT,
              fanOpen && "z-50",
              // touch-none: a slide onto the fan mustn't turn into a scroll
              // (which cancels the pointer); no callout on a long-press.
              "inline-flex touch-none items-center justify-center bg-foreground text-background shadow-[0_2px_4px_-1px_oklch(0_0_0/0.12),0_8px_24px_-4px_oklch(0_0_0/0.24)] outline-none select-none [-webkit-touch-callout:none] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.96] motion-reduce:active:scale-100",
              // Compact: steps out, quicker than the field shrinks so the rows
              // don't show through it for long. It stays in the Tab order:
              // keyboard focus expands the bar at once.
              "data-[compact]:pointer-events-none data-[compact]:scale-90 data-[compact]:opacity-0",
              NEW_IDEA_BUTTON_MOTION,
              // Reduced motion: the bar never shrinks, but hover still fades.
              "motion-reduce:transition-[background-color]",
            )}
            {...handlers}
            onPointerDown={(event) => {
              handlers.onPointerDown(event);
              onPress?.();
            }}
            onPointerEnter={preloadIdeaEditor}
            onFocus={() => {
              preloadIdeaEditor();
              onFocusIn?.();
            }}
            onPointerMove={(event) => {
              handlers.onPointerMove(event);
              if (!fanOpen || event.pointerType !== "touch") return;
              const next = choiceAt(event.clientX, event.clientY);
              if (next !== hovered) {
                if (next) haptic("selection");
                setHovered(next);
              }
            }}
            onPointerUp={(event) => {
              handlers.onPointerUp();
              if (!fanOpen || event.pointerType !== "touch") return;
              const choice = choiceAt(event.clientX, event.clientY);
              setHovered(null);
              if (choice) pick(choice);
            }}
            onPointerCancel={() => {
              cancel();
              setHovered(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp" && !fanOpen) {
                event.preventDefault();
                openFan(true);
              }
            }}
            onClick={(event) => {
              // The long-press already acted, or a tap closes the open fan.
              if (consumeLongPress()) {
                event.preventDefault();
              } else if (fanOpen) {
                event.preventDefault();
                closeFan();
              } else {
                // In the tap itself: iOS raises the keyboard for nothing later.
                holdKeyboard();
              }
            }}
          >
            <Lightbulb className="size-5" />
          </Link>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8}>
          New idea
          <Kbd>{NEW_IDEA_SHORTCUT}</Kbd>
        </TooltipContent>
      </Tooltip>
      <DialogFolderForm
        mode="create"
        open={newFolderOpen}
        onOpenChange={setNewFolderOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Back to the button only for a keyboard: after a touch, focus
          // left there would count as using the bar and keep it from
          // shrinking.
          if (still) buttonRef.current?.focus();
        }}
      />
    </>
  );
}

function FanChoice({
  choice,
  label,
  icon,
  hovered,
  index,
  still,
  disabled,
  hint,
  autoFocus,
  onPick,
}: {
  choice: Choice;
  label: string;
  icon: React.ReactNode;
  hovered: boolean;
  /** 0 nearest the button: each one further up enters 40ms later. */
  index: number;
  /** Opened from a keyboard: no motion. */
  still: boolean;
  disabled?: boolean;
  hint?: string;
  autoFocus?: boolean;
  onPick: (choice: Choice) => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-fan-choice={choice}
      data-cy={`fan-${choice}`}
      disabled={disabled}
      // Opened by a long-press, the finger is still down: focus only shows
      // for keyboards (focus-visible), so autofocus costs touch nothing.
      autoFocus={autoFocus}
      onClick={() => onPick(choice)}
      style={{ "--fan-delay": `${index * 40}ms` } as React.CSSProperties}
      className={cn(
        // Rises out of the button (origin at its corner) and settles; leaves
        // the same way, all together. The finger's choice grows a little.
        !still &&
          "origin-bottom-left fill-mode-both group-data-[new-idea-fan=open]/fan:animate-in group-data-[new-idea-fan=open]/fan:[animation-delay:var(--fan-delay)] group-data-[new-idea-fan=open]/fan:duration-200 group-data-[new-idea-fan=open]/fan:ease-out-strong group-data-[new-idea-fan=open]/fan:fade-in-0 motion-safe:group-data-[new-idea-fan=open]/fan:zoom-in-90 motion-safe:group-data-[new-idea-fan=open]/fan:slide-in-from-bottom-2 group-data-[new-idea-fan=closing]/fan:animate-out group-data-[new-idea-fan=closing]/fan:duration-150 group-data-[new-idea-fan=closing]/fan:ease-out-strong group-data-[new-idea-fan=closing]/fan:fade-out-0 motion-safe:group-data-[new-idea-fan=closing]/fan:zoom-out-95 motion-safe:group-data-[new-idea-fan=closing]/fan:slide-out-to-bottom-1",
        "[transition:scale_150ms_var(--ease-out-strong),background-color_150ms_ease] motion-safe:data-[hovered]:scale-[1.04]",
        "flex min-h-11 max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-full py-1.5 text-start whitespace-nowrap bg-popover ps-3 pe-4 text-[15px] text-popover-foreground shadow-[0_0_0_1px_var(--border),0_8px_24px_-4px_oklch(0_0_0/0.24)] outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground",
        hovered && "bg-accent",
      )}
      data-hovered={hovered ? "" : undefined}
    >
      {icon}
      <span className="flex flex-col items-start leading-tight">
        {label}
        {hint && (
          <span className="text-xs text-muted-foreground">
            <span className="sr-only">. </span>
            {hint}
          </span>
        )}
      </span>
    </button>
  );
}
