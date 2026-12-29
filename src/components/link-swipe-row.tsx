"use client";

import { useFolders } from "@/hooks/use-folders";
import {
  decideLinkSwipe,
  folderShelfWidth,
  type LinkSwipeSide,
  restingOffset,
  swipeOffset,
} from "@/lib/link-swipe";
import { loadAnimate } from "@/lib/motion-features-loader";
import { cn } from "@/lib/utils";
import type { Link } from "@/utils/links";
import type { AnimationPlaybackControls, PanInfo } from "motion/react";
import { m, useMotionValue } from "motion/react";
import * as React from "react";
import { LinkSwipeActions } from "./link-swipe-actions";

/** Travel (px) before a touch counts as a swipe or a scroll. */
const LOCK_DISTANCE = 8;

/** How long after a swipe (ms) a click can still be the swipe's own. */
const CLICK_GRACE = 300;

/**
 * Critically damped, and set by stiffness rather than duration: only that
 * kind of spring carries on at the finger's own speed.
 */
const SETTLE = { type: "spring", stiffness: 520, damping: 46, restDelta: 0.5 } as const;

type Gesture = {
  axis: "x" | "y" | null;
  /** The finger's travel and the row's offset when the swipe took over. */
  startX: number;
  base: number;
  /** The row's width, read once: a read per move could force a layout. */
  width: number;
  from: LinkSwipeSide | null;
};

/**
 * A link row's swipe, on touch: right uncovers the first folders (a tap
 * files the link), left uncovers Delete, and a long swipe left deletes on
 * release. The row menu has every action too, for keyboards and screen
 * readers.
 *
 * Vertical moves and pinches stay the page's (`touch-action`). Neither a
 * swipe's release nor a tap on an open row (it shuts it) opens the link. The
 * actions are only on the page while the row is away from rest, so a long
 * list pays for none. Needs a `LazyMotion` around the list.
 */
export function LinkSwipeRow({
  link,
  enabled,
  leaving,
  onSwipeStart,
  onDelete,
  children,
}: {
  link: Link;
  /** Off while selecting: the row's taps select. */
  enabled: boolean;
  /** The row is fading out (deleted, or moved out of this folder). */
  leaving: boolean;
  /** A swipe took over the touch (the row's long-press must stop). */
  onSwipeStart: () => void;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  const { folders } = useFolders();
  const shelf = folderShelfWidth(folders.length);
  const x = useMotionValue(0);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const gesture = React.useRef<Gesture | null>(null);
  const settling = React.useRef<AnimationPlaybackControls | null>(null);
  /** Bumped to call off a settle still waiting for its animation code. */
  const settleId = React.useRef(0);
  // The click that follows a swipe mustn't open the link. Until when, since
  // a swipe may send none: a later one is the user's (Enter, a screen reader).
  const swallowUntil = React.useRef(0);
  /** Away from rest: the actions are on the page. */
  const [away, setAway] = React.useState(false);
  const [open, setOpen] = React.useState<LinkSwipeSide | null>(null);
  /** Under the finger, or open: the row is tinted. */
  const [held, setHeld] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);

  const settle = React.useCallback(
    (target: number) => {
      const id = ++settleId.current;
      void loadAnimate().then((animate) => {
        // A finger took the row back meanwhile, or it settles elsewhere.
        if (id !== settleId.current || gesture.current?.axis === "x") return;
        settling.current?.stop();
        const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
        settling.current = animate(x, target, {
          ...(reduced ? { duration: 0 } : SETTLE),
          onComplete: () => {
            if (target === 0) setAway(false);
          },
        });
      });
    },
    [x],
  );

  const close = React.useCallback(() => {
    setOpen(null);
    setHeld(false);
    setMenuOpen(false);
    settle(0);
  }, [settle]);

  /** Holds the row where it is. */
  const hold = React.useCallback(() => {
    settleId.current++;
    settling.current?.stop();
  }, []);

  React.useEffect(() => hold, [hold]);

  // Selecting started mid-swipe or on an open row (a long-press).
  React.useEffect(() => {
    if (enabled || !away) return;
    gesture.current = null;
    close();
  }, [enabled, away, close]);

  // Undone (or failed) before the row was gone: it was left off to the side.
  const wasLeaving = React.useRef(false);
  React.useEffect(() => {
    if (wasLeaving.current && !leaving) close();
    wasLeaving.current = leaving;
  }, [leaving, close]);

  // An open row shuts on a touch anywhere else (another row's included), or
  // a scroll. Not for its own folder menu, which is outside the row.
  React.useEffect(() => {
    if (!open || menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("scroll", close, true);
    };
  }, [open, menuOpen, close]);

  const resume = () => {
    if (!away || leaving || gesture.current?.axis === "x") return;
    settle(restingOffset(open, shelf));
  };

  const onPan = (event: PointerEvent, { offset }: PanInfo) => {
    const g = gesture.current;
    if (!g || g.axis === "y") return;
    if (!g.axis) {
      const dx = Math.abs(offset.x);
      const dy = Math.abs(offset.y);
      if (Math.max(dx, dy) < LOCK_DISTANCE) return;
      if (dy >= dx) {
        g.axis = "y";
        return;
      }
      // From here on, so the row doesn't jump by the travel so far.
      settling.current?.stop();
      g.axis = "x";
      g.startX = offset.x;
      g.base = x.get();
      g.width = rootRef.current?.offsetWidth ?? 0;
      swallowUntil.current = Infinity;
      onSwipeStart();
      setAway(true);
      setHeld(true);
    }
    x.set(
      swipeOffset(g.base + offset.x - g.startX, {
        from: g.from,
        shelf,
        width: g.width,
      }),
    );
  };

  const onPanEnd = (event: PointerEvent, { offset, velocity }: PanInfo) => {
    const g = gesture.current;
    gesture.current = null;
    if (swallowUntil.current === Infinity) {
      swallowUntil.current = performance.now() + CLICK_GRACE;
    }
    if (g?.axis !== "x") return;
    // Where the finger lifted: its last move may not have been drawn yet. Set
    // only then, since setting the same place again would zero the speed the
    // spring takes over.
    const lifted = swipeOffset(g.base + offset.x - g.startX, {
      from: g.from,
      shelf,
      width: g.width,
    });
    if (lifted !== x.get()) x.set(lifted);
    const outcome =
      event.type === "pointercancel"
        ? (g.from ?? "closed")
        : decideLinkSwipe({
            offset: x.get(),
            velocity: velocity.x,
            shelf,
            width: g.width,
          });
    if (outcome === "closed") {
      close();
      return;
    }
    if (outcome === "deleted") {
      settle(-g.width);
      onDelete();
      return;
    }
    setOpen(outcome);
    settle(restingOffset(outcome, shelf));
  };

  return (
    <div
      ref={rootRef}
      data-link-swipe={open ?? undefined}
      data-swiping={held || undefined}
      className={cn(
        "group/swipe relative rounded-md",
        // At rest nothing is clipped (the folder badge, a media morph).
        away && "overflow-clip",
        leaving && away && "opacity-0 transition-opacity duration-200 ease-out-strong",
      )}
    >
      {away ? (
        <LinkSwipeActions
          link={link}
          x={x}
          open={open}
          menuOpen={menuOpen}
          onMenuOpenChange={setMenuOpen}
          onClose={close}
          onDelete={() => {
            settle(-(rootRef.current?.offsetWidth ?? 0));
            onDelete();
          }}
        />
      ) : null}
      <m.div
        style={{ x }}
        className={cn(
          "relative rounded-md",
          // The page keeps scrolling and pinch zoom.
          enabled && "touch-pan-y touch-pinch-zoom",
          // Opaque, so the actions stay behind it.
          away && "bg-background",
        )}
        onPointerDownCapture={(event) => {
          swallowUntil.current = 0;
          gesture.current = null;
          // Still springing: the finger catches it where it is.
          if (event.pointerType === "touch" && enabled && !leaving) {
            hold();
          }
        }}
        // Caught but not swiped (a tap, or a scroll): it goes on.
        onPointerUp={resume}
        onPointerCancel={resume}
        onPanStart={(event) => {
          gesture.current =
            enabled && !leaving && event.pointerType === "touch"
              ? { axis: null, startX: 0, base: 0, width: 0, from: open }
              : null;
        }}
        onPan={onPan}
        onPanEnd={onPanEnd}
        onClickCapture={(event) => {
          // A menu's or dialog's click reaches here through React only.
          if (!rootRef.current?.contains(event.target as Node)) return;
          const fromSwipe = performance.now() < swallowUntil.current;
          swallowUntil.current = 0;
          if (!fromSwipe && !open) return;
          event.preventDefault();
          event.stopPropagation();
          if (!fromSwipe) close();
        }}
      >
        {children}
      </m.div>
    </div>
  );
}
