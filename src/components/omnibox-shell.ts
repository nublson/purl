/**
 * The band of page background behind a shared folder's footer (bare text),
 * so content scrolling underneath doesn't show below or around it: solid
 * exactly up to a 44px bar's top (1rem + 44px + the safe area), then a
 * 1.75rem fade. The search field floats without one: its own surface and
 * shadow keep it legible.
 */
export const BOTTOM_BAR_BAND =
  "pointer-events-none fixed inset-x-0 bottom-0 z-20 h-[calc(5.5rem+var(--bottom-inset))] bg-[linear-gradient(to_top,var(--background)_calc(3.75rem+var(--bottom-inset)),transparent)]";

/**
 * The search field's surface (pinned to the bottom, raised, layered
 * shadow), shared by `LinkOmnibox` and the page skeleton so the field
 * doesn't jump when the page loads. Plain module: server components can
 * use it.
 */
export const OMNIBOX_SHELL =
  "fixed inset-x-0 bottom-[calc(1rem+var(--bottom-inset))] z-30 mx-auto flex h-11 w-[calc(100%-2rem)] max-w-2xl items-center gap-2 rounded-xl bg-popover ps-3 pe-1.5 text-popover-foreground shadow-[0_0_0_1px_var(--border),0_2px_4px_-1px_oklch(0_0_0/0.12),0_8px_24px_-4px_oklch(0_0_0/0.24)]";

/**
 * The search field drawn from the bar's collapse (`--bar-p`, 0 full, 1 the
 * "Search" pill; `useCompactBar` writes it every scroll frame), so it shrinks
 * in step with the list, the way Safari's toolbar does. Each value runs from
 * the full field's (`OMNIBOX_SHELL`, `OMNIBOX_BUTTON_ROOM`) to the pill's:
 * 6.5rem wide (sized to its magnifier and "Search" with 12px either side:
 * the end's 4px plus the gap before the closed button slot), 36px tall, an
 * 18px radius (not `rounded-full`, whose huge radius interpolates badly),
 * centred (no `OMNIBOX_BUTTON_ROOM` shift) and 4px lower. It clips while
 * it's shrinking, so the text and a fading button never poke past it.
 * Add after both.
 */
export const OMNIBOX_COMPACT =
  "w-[calc(min(100%-2rem,42rem)-3.25rem-(min(100%-2rem,42rem)-9.75rem)*var(--bar-p,0))] h-[calc(2.75rem_-_0.5rem*var(--bar-p,0))] pe-[calc(0.375rem_-_0.125rem*var(--bar-p,0))] rounded-[calc(var(--radius-xl)_+_(18px_-_var(--radius-xl))*var(--bar-p,0))] translate-x-[calc(1.625rem*(1_-_var(--bar-p,0)))] translate-y-[calc(0.25rem*var(--bar-p,0))] data-[shrinking]:overflow-hidden";

/**
 * How the bar moves. While a scroll drives it, not at all: `--bar-p` changes
 * every frame and the bar follows 1:1, down and back up. When it settles
 * (`data-settling`: a scroll left part way, or an end of the list), `--bar-p` itself
 * animates, 280ms (`BAR_SETTLE_MS`), and everything drawn from it follows.
 * `scale` (the pill pressing in) keeps the press timing.
 */
export const BAR_MOTION =
  "transition-[scale] duration-150 ease-out-strong data-[settling]:[transition-property:--bar-p,scale] data-[settling]:duration-[280ms] data-[instant]:duration-0 motion-reduce:transition-none";

/**
 * The field's end slot (✕ / Add files) closes as the bar shrinks, fading out
 * in the first half, so the text beside it never loses room in one jump.
 */
export const BAR_SLOT_MOTION =
  "w-[calc(2rem*(1_-_var(--bar-p,0)))] opacity-[max(0,calc(1_-_2*var(--bar-p,0)))]";

/**
 * The field's text: an ellipsis at rest, but a cut whenever the bar is
 * anything but full, so the placeholder is cut down to "Search" as the field
 * narrows (and grows back from it) instead of passing through "S…". The cut
 * fades out over its last 1.5rem, so no glyph is sliced in half, until the
 * pill's own "Search" (which fits) takes over.
 */
export const BAR_TEXT_MOTION =
  "text-ellipsis in-data-[shrinking]:text-clip not-in-data-[compact]:in-data-[shrinking]:[mask-image:linear-gradient(to_right,#000_calc(100%_-_1.5rem),transparent)]";

/**
 * The New folder button, drawn from the bar's collapse like Safari's side
 * buttons: it stays on the field's start edge, 8px before it, all the way
 * in (the edge travels half the bar's width less 6.5rem: the pill's half
 * width plus the button's room), shrinking towards the field and fading as
 * it goes (gone by 80% of the way). It drops 8px with the field's middle
 * line (4px of lost height, 4px of the pill's nudge), so the two stay
 * centred on each other. `vw`, not `%`: a translate's `%` is the
 * button's own size, and the bar spans the viewport. Its press and hover
 * keep their 150ms, except while a scroll drives it (`data-shrinking`), when
 * its scale follows the scroll 1:1.
 */
export const NEW_FOLDER_BUTTON_MOTION =
  "origin-right opacity-[max(0,calc(1_-_1.25*var(--bar-p,0)))] scale-[calc(1_-_0.35*var(--bar-p,0))] translate-x-[calc((min(50vw_-_1rem,21rem)_-_6.5rem)*var(--bar-p,0))] translate-y-[calc(0.5rem*var(--bar-p,0))] transition-[background-color] not-data-[shrinking]:transition-[scale,background-color] data-[settling]:[transition-property:--bar-p,background-color] data-[settling]:duration-[280ms] duration-150 ease-out-strong data-[instant]:duration-0";

/**
 * The New folder button sits at the search field's start
 * (`NewFolderButton`): the field gives up 52px there (44px and an 8px gap),
 * keeping its end where it was. Add to `OMNIBOX_SHELL`.
 */
export const OMNIBOX_BUTTON_ROOM =
  "w-[calc(min(100%-2rem,42rem)-3.25rem)] translate-x-[1.625rem]";

/**
 * Where that button sits: a 44px circle at the start of the field's
 * original box, on its line. Shared with the page skeleton, so it doesn't
 * pop in when the page loads.
 */
export const NEW_FOLDER_BUTTON_SPOT =
  "fixed bottom-[calc(1rem+var(--bottom-inset))] left-[calc(50%-min(50%-1rem,21rem))] z-30 size-11 rounded-full";
