/**
 * The band of page background behind something pinned to the bottom (the
 * search field, a shared folder's footer), so content scrolling underneath
 * doesn't show below or around it: solid exactly up to a 44px bar's top
 * (1rem + 44px + the safe area), then a 1.75rem fade.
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
 * With Ideas on, a New idea button sits at the search field's start
 * (`NewIdeaButton`): the field gives up 52px there (44px and an 8px gap),
 * keeping its end where it was. Add to `OMNIBOX_SHELL`.
 */
export const OMNIBOX_IDEA_ROOM =
  "w-[calc(min(100%-2rem,42rem)-3.25rem)] translate-x-[1.625rem]";

/**
 * Where that button sits: a 44px circle at the start of the field's
 * original box, on its line. Shared with the page skeleton, so it doesn't
 * pop in when the page loads.
 */
export const NEW_IDEA_BUTTON_SPOT =
  "fixed bottom-[calc(1rem+var(--bottom-inset))] left-[calc(50%-min(50%-1rem,21rem))] z-30 size-11 rounded-full";

/**
 * Where `NewIdeaButton`'s long-press fan opens: above the button (its 44px
 * and a 12px gap), on its start edge.
 */
export const NEW_IDEA_FAN_SPOT =
  "fixed bottom-[calc(1rem+var(--bottom-inset)+3.5rem)] left-[calc(50%-min(50%-1rem,21rem))]";
