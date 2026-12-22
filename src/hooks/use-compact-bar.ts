"use client";

import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import {
  atRest,
  BAR_SETTLE_MS,
  INITIAL_COMPACT,
  nextCompact,
  settledProgress,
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
      document.documentElement.hasAttribute("data-keyboard-open"),
  );
}

/**
 * `--bar-p`, how far the bar has collapsed (0 full, 1 the pill), registered as
 * a number so it can be transitioned when the bar settles, and so the field's
 * end slot inherits it. Registered here, not with `@property` in
 * globals.css: Next's CSS pipeline (Turbopack) drops that rule. Until it
 * runs, every use reads `var(--bar-p,0)`: the full bar.
 */
if (typeof window !== "undefined" && typeof CSS !== "undefined" && "registerProperty" in CSS) {
  try {
    CSS.registerProperty({
      name: "--bar-p",
      syntax: "<number>",
      inherits: true,
      initialValue: "0",
    });
  } catch {
    // Already registered (a hot reload re-ran this module).
  }
}

/** The elements drawn from the bar's progress (`--bar-p`). */
function morphElements(): NodeListOf<HTMLElement> {
  return document.querySelectorAll<HTMLElement>("[data-bar-morph]");
}

/** How long a still list waits before a part-way collapse settles. */
const IDLE_MS = 120;

/**
 * The bottom bar's collapse on Home and folder pages, the way Safari's
 * toolbar does it on iOS: fed by the page's scroll container (`<main>`,
 * where app pages scroll), through `nextCompact`.
 *
 * It follows the list both ways: scrolling down collapses it and scrolling
 * up brings it back, in step with the finger. `--bar-p` (0 full, 1 the
 * "Search" pill) is written straight onto the bar's elements
 * (`[data-bar-morph]`) every scroll frame, with no React render and no
 * transition, and their size, place and fade are drawn from it in CSS.
 * Only two things animate it (`data-settling` transitions `--bar-p`): a
 * scroll that stops part way, once the finger is up and the list is still,
 * settles on the nearer end, and reaching an end of the list (`atRest`)
 * brings it back to full. A scroll during either animation carries on from
 * where the bar is on screen, not from where it was headed.
 * `data-shrinking` is on while it's anything but full (or still getting
 * there).
 *
 * `compact` is true only once it's fully the pill (placeholder "Search",
 * Add files inert, New folder takes no taps).
 *
 * Phones and tablets only (a touch screen): on a desktop it stays full.
 * `blocked` (text in the field, links selected) and reduced motion keep it
 * full too. Those only ever expand it: collapsing always takes a new scroll
 * down, so clearing the field never snaps it small. While a finger is down
 * on the bar it stays as it is: a list still gliding must not change what's
 * being pressed.
 *
 * `hasMore` (another page follows) keeps the end of what's loaded from
 * counting as the end of the list. When it turns false with the list already
 * at its end, the bar comes back without waiting for a scroll.
 *
 * `expand({ instant })` brings it back, with no transition when the focus
 * came from a keyboard (`instant` stays on for two frames).
 */
export function useCompactBar(
  blocked: boolean,
  hasMore: boolean,
): {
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
  const more = useRef(hasMore);
  const pressed = useRef(false);
  const touching = useRef(false);
  /** `--bar-p` is animating towards `state.progress`. */
  const settling = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const instantFrame = useRef<number | null>(null);

  /**
   * Draws the bar at `progress`: at once (tracking a scroll) or animated.
   * `compact` turns on once a whole pill is drawn; turning it off is
   * `apply`'s.
   */
  const draw = useCallback((progress: number, animate: boolean) => {
    state.current = { ...state.current, progress };
    settling.current = animate;
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    for (const el of morphElements()) {
      el.toggleAttribute("data-settling", animate);
      if (progress > 0) el.setAttribute("data-shrinking", "");
      else if (!animate) el.removeAttribute("data-shrinking");
      el.style.setProperty("--bar-p", String(progress));
    }
    settleTimer.current = setTimeout(
      () => {
        settleTimer.current = null;
        settling.current = false;
        const settled = state.current.progress;
        for (const el of morphElements()) {
          el.removeAttribute("data-settling");
          if (settled === 0) el.removeAttribute("data-shrinking");
        }
        if (settled === 1) setCompact(true);
      },
      animate ? BAR_SETTLE_MS : 0,
    );
  }, []);
  /** `draw`, and `compact` off as soon as it's less than a whole pill. */
  const apply = useCallback(
    (progress: number, animate: boolean) => {
      draw(progress, animate);
      if (progress < 1) setCompact(false);
    },
    [draw],
  );

  /** Where the bar is on screen right now (mid-animation, too). */
  const presentation = useCallback((): number => {
    const el = morphElements()[0];
    const value = el ? parseFloat(getComputedStyle(el).getPropertyValue("--bar-p")) : NaN;
    return Number.isFinite(value) ? value : state.current.progress;
  }, []);

  /** Measures the next move from where the list is now, keeping the progress. */
  const restart = useCallback(() => {
    const main = document.querySelector("main");
    const top = main
      ? Math.min(Math.max(main.scrollTop, 0), main.scrollHeight - main.clientHeight)
      : 0;
    state.current = { last: Math.max(top, 0), progress: state.current.progress };
  }, []);
  const reset = useCallback(() => {
    if (state.current.progress !== 0) apply(0, true);
    restart();
  }, [apply, restart]);

  // Held or let go, it's full afterwards: being let go never shrinks it.
  const heldNow = blocked || reducedMotion || !touchScreen;
  const [wasHeld, setWasHeld] = useState(heldNow);
  if (heldNow !== wasHeld) {
    setWasHeld(heldNow);
    setCompact(false);
  }
  useEffect(() => {
    held.current = heldNow;
    // `compact` was cleared while rendering; this draws it full.
    if (state.current.progress !== 0) draw(0, true);
    restart();
  }, [heldNow, draw, restart]);

  useEffect(() => {
    more.current = hasMore;
    if (hasMore) return;
    // The last page is in: where the list stands may now be its real end,
    // and no scroll has to follow to say so. A frame later, once it's laid
    // out.
    const frame = requestAnimationFrame(() => {
      const main = document.querySelector("main");
      if (!main || pressed.current) return;
      const max = main.scrollHeight - main.clientHeight;
      if (atRest({ top: main.scrollTop, max })) reset();
    });
    return () => cancelAnimationFrame(frame);
  }, [hasMore, reset]);

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    /** A collapse left part way settles on the nearer end. */
    const settle = () => {
      idleTimer.current = null;
      const { progress } = state.current;
      if (held.current || pressed.current || settling.current) return;
      if (progress > 0 && progress < 1) apply(settledProgress(progress), true);
    };
    const waitForIdle = () => {
      if (idleTimer.current !== null) clearTimeout(idleTimer.current);
      idleTimer.current = touching.current ? null : setTimeout(settle, IDLE_MS);
    };
    const sample = () => {
      if (held.current || barInUse()) {
        reset();
        return;
      }
      if (pressed.current) {
        restart();
        return;
      }
      let current = state.current;
      const sampled = {
        top: main.scrollTop,
        max: main.scrollHeight - main.clientHeight,
        hasMore: more.current,
      };
      // An end of the list brings it back animated; anything else is tracked.
      const resting = atRest(sampled);
      // Scrolling mid-animation: carry on from what's on screen.
      if (settling.current && !resting && sampled.top !== current.last) {
        current = { ...current, progress: presentation() };
      }
      const next = nextCompact(current, sampled);
      state.current = { ...next, progress: current.progress };
      if (next.progress !== current.progress) apply(next.progress, resting);
      waitForIdle();
    };
    const onPress = (event: PointerEvent) => {
      pressed.current =
        event.target instanceof Element &&
        event.target.closest("[data-bottom-bar]") !== null;
    };
    const onRelease = () => {
      pressed.current = false;
    };
    const onTouchStart = () => {
      touching.current = true;
      if (idleTimer.current !== null) clearTimeout(idleTimer.current);
      idleTimer.current = null;
    };
    const onTouchEnd = () => {
      touching.current = false;
      waitForIdle();
    };
    main.addEventListener("scroll", sample, { passive: true });
    main.addEventListener("touchstart", onTouchStart, { passive: true });
    main.addEventListener("touchend", onTouchEnd, { passive: true });
    main.addEventListener("touchcancel", onTouchEnd, { passive: true });
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("pointerup", onRelease, true);
    document.addEventListener("pointercancel", onRelease, true);
    // A resize can leave the list too short to scroll, or put it at its end.
    window.addEventListener("resize", sample);
    return () => {
      if (idleTimer.current !== null) clearTimeout(idleTimer.current);
      main.removeEventListener("scroll", sample);
      main.removeEventListener("touchstart", onTouchStart);
      main.removeEventListener("touchend", onTouchEnd);
      main.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("resize", sample);
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("pointerup", onRelease, true);
      document.removeEventListener("pointercancel", onRelease, true);
    };
  }, [apply, presentation, reset, restart]);

  useEffect(
    () => () => {
      if (instantFrame.current !== null) cancelAnimationFrame(instantFrame.current);
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    },
    [],
  );

  const expand = useCallback(
    ({ instant: now = false }: { instant?: boolean } = {}) => {
      // Already full (or on its way): nothing to change (an instant here
      // would only snap the field's focus ring and the button's press for
      // two frames).
      if (state.current.progress === 0) return;
      apply(0, !now);
      restart();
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
    [apply, restart],
  );

  return { compact, instant, expand };
}
