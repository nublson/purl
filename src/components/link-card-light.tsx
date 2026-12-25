import { linkKind } from "@/lib/link-kind";
import { linkSecondLine } from "@/lib/upload-meta";
import type { Link } from "@/utils/links";

/**
 * What a card far from the screen shows: the words the full card has, so
 * Find on Page still lands on it, and nothing that costs a scrolled frame.
 * Nothing here may be positioned (see `LIGHT_FRAME` in `link-card.tsx`).
 * Hidden from screen readers: the card's opener already says the title.
 */
export function LinkCardLight({ link }: { link: Link }) {
  const kind = linkKind(link);
  // Their full cards have no words: a match here would vanish on arrival.
  if (kind === "image" || kind === "video") return null;
  // An uploaded song's second line is its clock, on narrow cards only.
  const secondLine = kind === "audio" && link.upload ? null : linkSecondLine(link);
  return (
    <div aria-hidden className="pointer-events-none p-3 text-sm md:p-4">
      <p className="line-clamp-2 wrap-anywhere">{link.title}</p>
      {secondLine ? <p className="truncate">{secondLine}</p> : null}
    </div>
  );
}
