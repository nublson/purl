"use client";

import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import {
  INITIAL_COMPACT,
  nextCompact,
  type CompactState,
} from "@/lib/bottom-bar-compact";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

/**
 * Phones and tablets: where the bar shrinks. A desktop has room to spare,
 * so its bar stays full.
 */
const TOUCH_QUERY = "(pointer: coarse)";

function subscribeTouch(onChange: () => void) {
  const query = window.matchMedia(TOUCH_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the main pointer is a finger (false until hydration). */
function useIsTouchScreen(): boolean {
  return useSyncExternalStore(
    subscribeTouch,
    () => window.matchMedia(TOUCH_QUERY).matches,
    () => false,
  );
}

/** Whether the bar is in use right now, so it must stay full. */
function barInUse(): boolean {
  return Boolean(
    document.activeElement?.closest("[data-bottom-bar]") ||
      document.querySelector('[data-new-idea-fan="open"]') ||
      document.documentElement.hasAttribute("data-keyboard-open"),
  );
}

/**
 * The bottom bar's compact state on Home and folder pages: fed by the page's
 * scroll container (`<main>`, where app pages scroll), through `nextCompact`.
 * Phones and tablets only (a touch screen): on a desktop it stays full.
 * `blocked` (text in the field, links selected) and reduced motion keep it
 * full too. Those only ever expand it: going compact always takes a new scroll
 * down, so clearing the field never snaps it small. While a finger is down on
 * the bar it stays as it is: a list still gliding must not change what's being
 * pressed.
 *
 * `expand({ instant })` brings it back, with no transition when the focus
 * came from a keyboard (`instant` stays on for two frames).
 */
export function useCompactBar(blocked: boolean): {
  compact: boolean;
  instant: boolean;
  expand: (opts?: { instant?: boolean }) => void;
} {
  const reducedMotion = usePrefersReducedMotion();
  const touchScreen = useIsTouchScreen();
  const [compact, setCompact] = useState(false);
  const [instant, setInstant] = useState(false);
  const state = useRef<CompactState>(INITIAL_COMPACT);
  const held = useRef(blocked || reducedMotion || !touchScreen);
  const pressed = useRef(false);
  const instantFrame = useRef<number | null>(null);

  /** Counts travel afresh from where the list is now; full unless told. */
  const restart = useCallback((compact = false) => {
    const main = document.querySelector("main");
    const top = main
      ? Math.min(Math.max(main.scrollTop, 0), main.scrollHeight - main.clientHeight)
      : 0;
    state.current = { last: Math.max(top, 0), travel: 0, compact };
  }, []);
  const reset = useCallback(() => {
    if (state.current.compact) setCompact(false);
    restart();
  }, [restart]);

  // Held or let go, it's full afterwards: being let go never shrinks it.
  const heldNow = blocked || reducedMotion || !touchScreen;
  const [wasHeld, setWasHeld] = useState(heldNow);
  if (heldNow !== wasHeld) {
    setWasHeld(heldNow);
    setCompact(false);
  }
  useEffect(() => {
    held.current = heldNow;
    restart();
  }, [heldNow, restart]);

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const sample = () => {
      if (held.current || barInUse()) {
        reset();
        return;
      }
      if (pressed.current) {
        restart(state.current.compact);
        return;
      }
      const was = state.current.compact;
      state.current = nextCompact(state.current, {
        top: main.scrollTop,
        max: main.scrollHeight - main.clientHeight,
      });
      if (state.current.compact !== was) setCompact(state.current.compact);
    };
    const onPress = (event: PointerEvent) => {
      pressed.current =
        event.target instanceof Element &&
        event.target.closest("[data-bottom-bar]") !== null;
    };
    const onRelease = () => {
      pressed.current = false;
    };
    main.addEventListener("scroll", sample, { passive: true });
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("pointerup", onRelease, true);
    document.addEventListener("pointercancel", onRelease, true);
    // A resize can leave the list too short to scroll, or put it at its end.
    window.addEventListener("resize", sample);
    return () => {
      main.removeEventListener("scroll", sample);
      window.removeEventListener("resize", sample);
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("pointerup", onRelease, true);
      document.removeEventListener("pointercancel", onRelease, true);
    };
  }, [reset, restart]);

  useEffect(
    () => () => {
      if (instantFrame.current !== null) cancelAnimationFrame(instantFrame.current);
    },
    [],
  );

  const expand = useCallback(
    ({ instant: now = false }: { instant?: boolean } = {}) => {
      // Already full: nothing to change (an instant here would only snap the
      // field's focus ring and the button's press for two frames).
      if (!state.current.compact) return;
      reset();
      if (!now) return;
      setInstant(true);
      if (instantFrame.current !== null) cancelAnimationFrame(instantFrame.current);
      // Two frames: the instant change paints before transitions come back.
      instantFrame.current = requestAnimationFrame(() => {
        instantFrame.current = requestAnimationFrame(() => {
          instantFrame.current = null;
          setInstant(false);
        });
      });
    },
    [reset],
  );

  return { compact, instant, expand };
}
