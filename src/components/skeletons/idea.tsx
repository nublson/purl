"use client";

import { preloadIdeaEditor } from "@/components/ideas/idea-editor-lazy";
import { IDEA_TITLE_ROOM } from "@/components/ideas/idea-title-field";
import { cn } from "@/lib/utils";
import { useEffect } from "react";
import { Skeleton } from "../ui/skeleton";

/** Line widths, so the placeholder reads as a few lines of text, not a block. */
const LINES = ["w-2/5", "w-full", "w-11/12", "w-3/5"];

/**
 * An idea's text (and, with `title`, its title) while it loads: a few lines in the editor's rhythm (28px
 * lines, 8px between paragraphs, the bar at the text's 16px height), so
 * nothing moves when the text takes over. Shown only after 300ms, so a
 * quick load never flashes it. `preload` starts loading the editor's chunk
 * meanwhile (the route's loading state), so the text follows the page.
 */
export function IdeaSkeleton({
  className,
  preload = false,
  title = false,
}: {
  className?: string;
  preload?: boolean;
  /** Draw the title's line too (the route's loading state; the page has its own field). */
  title?: boolean;
}) {
  useEffect(() => {
    if (preload) preloadIdeaEditor();
  }, [preload]);

  return (
    <div
      aria-hidden
      data-cy="idea-skeleton"
      className={cn(
        "min-h-40 animate-in fade-in duration-150 delay-300 ease-out-strong fill-mode-both",
        className,
      )}
    >
      {title && (
        <div className={cn(IDEA_TITLE_ROOM, "flex h-8 items-center")}>
          <Skeleton className="h-6 w-1/2" />
        </div>
      )}
      {LINES.map((width, i) => (
        <div key={i} className={cn("flex h-7 items-center", i > 0 && "mt-2")}>
          <Skeleton className={cn("h-4", width)} />
        </div>
      ))}
    </div>
  );
}
