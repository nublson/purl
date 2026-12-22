import type { Link } from "@/utils/links";

/** What can keep a grid card fully drawn. */
export type CardReasons = {
  /** The landing demo: its cards never go light. */
  demo: boolean;
  /** Within a screen of the visible area. */
  near: boolean;
  /** Its height is known, for the link and column width it has now. */
  measured: boolean;
  /** Keyboard focus is inside it. */
  focused: boolean;
  /** Its menu, or a dialog opened from it, is open. */
  menuOpen: boolean;
  /** The media viewer opened from it, shows it, or is morphing back to it. */
  inViewer: boolean;
};

/**
 * Whether a grid card is drawn in full. Otherwise it's light: its frame,
 * link and text at the same height. iOS Safari can't scroll hundreds of
 * full cards smoothly.
 */
export function isCardFull(reasons: CardReasons): boolean {
  return (
    !reasons.measured ||
    reasons.demo ||
    reasons.near ||
    reasons.focused ||
    reasons.menuOpen ||
    reasons.inViewer
  );
}

/**
 * Changes when something that can change the card's height does. Compared
 * instead of the link object: a reload makes new objects for every link.
 */
export function cardHeightKey(
  link: Pick<
    Link,
    "title" | "contentType" | "embed" | "width" | "height" | "url" | "thumbnail"
  >,
): string {
  return JSON.stringify([
    link.title,
    link.contentType,
    link.embed,
    link.width,
    link.height,
    link.url,
    link.thumbnail,
  ]);
}

/** A card's measured height, and which round of measuring it is. */
export type CardSize = {
  /** Goes up when a measured card resizes: measuring starts over. */
  round: number;
  measured: { height: number; key: string } | null;
};

export const UNMEASURED: CardSize = { round: 0, measured: null };

/** The card resized: its height isn't known any more. */
export function resized(size: CardSize): CardSize {
  return size.measured ? { round: size.round + 1, measured: null } : size;
}

/**
 * The card's size held, as seen by the watching that began in `round`. A
 * later round means the card was still light when that size was read (a
 * slow render on a phone being turned), so it says nothing about the card.
 */
export function settled(
  size: CardSize,
  { round, key, height }: { round: number; key: string; height: number },
): CardSize {
  return size.round === round ? { round, measured: { height, key } } : size;
}

/** The height to hold while light, if it's known for the link as it is now. */
export function measuredHeight(size: CardSize, key: string): number | null {
  return size.measured?.key === key ? size.measured.height : null;
}
