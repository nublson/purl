"use client";

import { useEffect, useState, type RefObject } from "react";
import { useNearScreen } from "@/hooks/use-near-screen";
import { watchCardSize } from "@/lib/card-sizes";
import {
  cardHeightKey,
  isCardFull,
  measuredHeight,
  resized,
  settled,
  UNMEASURED,
} from "@/lib/card-weight";
import { useIsMediaOpen } from "@/lib/media-viewer";
import type { Link } from "@/utils/links";

/**
 * How long a card stays full after the viewer lets go of it: the morph back
 * onto its face, which `MediaAnchor` ends itself after a second at most.
 */
const VIEWER_HOLD_MS = 1200;

/** Whether the viewer shows this pearl, or is still morphing back to it. */
function useInViewer(id: string): boolean {
  const open = useIsMediaOpen(id);
  const [held, setHeld] = useState(false);
  if (open && !held) setHeld(true);
  useEffect(() => {
    if (open || !held) return;
    const timer = setTimeout(() => setHeld(false), VIEWER_HOLD_MS);
    return () => clearTimeout(timer);
  }, [open, held]);
  return open || held;
}

/**
 * Whether a grid card is drawn in full (`isCardFull`), and while it isn't,
 * the exact height to hold. `ref` is its frame.
 */
export function useCardWeight(
  ref: RefObject<HTMLElement | null>,
  link: Link,
  { demo, focused, menuOpen }: { demo: boolean; focused: boolean; menuOpen: boolean },
): { full: boolean; height: number | null } {
  const near = useNearScreen(ref);
  const inViewer = useInViewer(link.id);
  const key = cardHeightKey(link);
  const [size, setSize] = useState(UNMEASURED);
  const { round } = size;

  // Watching starts over in the commit that fills a card in (`round`), or
  // changes its link (`key`): only a full card's height counts, and one that
  // fills in at the size it had would otherwise never be reported.
  useEffect(() => {
    const element = ref.current;
    if (!element || demo) return;
    return watchCardSize(element, {
      onResize: () => setSize(resized),
      onSettled: (height) => setSize((now) => settled(now, { round, key, height })),
    });
  }, [ref, demo, round, key]);

  const height = measuredHeight(size, key);
  const full = isCardFull({
    demo,
    near,
    measured: height !== null,
    focused,
    menuOpen,
    inViewer,
  });
  return { full, height: full ? null : height };
}
