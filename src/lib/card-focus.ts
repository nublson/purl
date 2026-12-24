/**
 * Whether a grid card should keep keyboard focus state after a blur.
 * React runs `onBlur` before focus lands on the next control inside the
 * card; clearing too early removes Tab targets from a light card.
 */
export function retainsCardFocusOnBlur(
  contains: (node: Node | null) => boolean,
  relatedTarget: Node | null,
  activeElement: Element | null,
): boolean {
  return contains(relatedTarget) || contains(activeElement);
}