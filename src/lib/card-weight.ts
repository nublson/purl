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
