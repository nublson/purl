/**
 * The letter an avatar shows when there's no picture: the name's first
 * character, uppercased, or the username's when the name is blank. A whole
 * grapheme, not `charAt(0)`: half an emoji ("🦊 Fox") renders as "�" and
 * fails hydration, since the server can't send a lone surrogate.
 */
export function nameInitial(
  name: string | null | undefined,
  username?: string | null,
): string {
  const text = name?.trim() || username?.trim() || "";
  const [first] = new Intl.Segmenter(undefined, {
    granularity: "grapheme",
  }).segment(text);
  return first?.segment.toUpperCase() ?? "";
}
