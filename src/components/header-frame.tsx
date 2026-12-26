import { cn } from "@/lib/utils";

/**
 * On touch screens each control's tap area is 44px tall and reaches 4px into
 * the 8px gaps beside it, so neighbours meet and never overlap; what's drawn
 * stays 32px. The view switch's two buttons sit side by side, so theirs only
 * grow in height, and by more: they're drawn at 26px. The insets start
 * inside the buttons' 1px border.
 */
const TOUCH_TARGETS =
  "pointer-coarse:[&_:is(a,button)]:relative pointer-coarse:[&_:is(a,button)]:after:absolute pointer-coarse:[&_:is(a,button)]:after:-inset-y-[7px] pointer-coarse:[&_:is(a,button)]:after:-inset-x-px pointer-coarse:[&_:is(a,button):not([aria-pressed])]:after:-inset-x-[5px] pointer-coarse:[&_button[aria-pressed]]:after:-inset-y-[10px]";

/**
 * The frame of the app's header and the shared folder page's: a slim solid
 * bar pinned to the top, closed by a hairline. Solid, so its controls stay
 * readable whatever scrolls under them, and with no fade: over white image
 * cards a gradient turns to grey smears. The layouts' `<main>` pads its
 * scroll by the bar's height (`scroll-pt-16`), so keyboard focus never lands
 * under it.
 */
export function HeaderFrame({ children }: { children: React.ReactNode }) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 transform-none border-b border-border bg-background">
      {/* Beside a landscape iPhone's notch (viewport-fit=cover). */}
      <div
        className={cn(
          "flex w-full items-center justify-between gap-2 py-3 ps-[max(1rem,env(safe-area-inset-left))] pe-[max(1rem,env(safe-area-inset-right))]",
          TOUCH_TARGETS,
        )}
      >
        {children}
      </div>
    </header>
  );
}
