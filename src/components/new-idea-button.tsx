"use client";

import { useCurrentUser } from "@/hooks/use-current-user";
import { useCurrentFolder } from "@/hooks/use-folders";
import { NEW_IDEA_SHORTCUT, newIdeaPath } from "@/lib/ideas-path";
import { isOverlayOpen, isTypingTarget } from "@/lib/keyboard";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lightbulb } from "reicon-react";
import { useEffect } from "react";
import { NEW_IDEA_BUTTON_SPOT } from "./omnibox-shell";
import { Kbd } from "./ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/**
 * The quick way to start an idea: a round button at the search field's
 * start (the field makes room for it, `OMNIBOX_IDEA_ROOM`), on every
 * pointer, plus `N` (not while typing or with a dialog or menu open, like
 * `A` and `U`). Only with Ideas on. On a folder page the new idea is filed
 * in that folder (`/ideas/new?folder=<id>`).
 */
export function NewIdeaButton() {
  const { ideasEnabled } = useCurrentUser();
  const folder = useCurrentFolder();
  const router = useRouter();
  const href = newIdeaPath(folder?.id);

  useEffect(() => {
    if (!ideasEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      if (event.key.toLowerCase() !== NEW_IDEA_SHORTCUT.toLowerCase()) return;
      if (isTypingTarget(event.target) || isOverlayOpen()) return;
      event.preventDefault();
      router.push(href);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [ideasEnabled, href, router]);

  if (!ideasEnabled) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={href}
          aria-label="New idea"
          aria-keyshortcuts={NEW_IDEA_SHORTCUT}
          data-cy="new-idea-button"
          className={cn(
            NEW_IDEA_BUTTON_SPOT,
            "inline-flex items-center justify-center bg-foreground text-background shadow-[0_2px_4px_-1px_oklch(0_0_0/0.12),0_8px_24px_-4px_oklch(0_0_0/0.24)] outline-none [transition:scale_150ms_var(--ease-out-strong),background-color_150ms_ease] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.96] motion-reduce:active:scale-100",
          )}
        >
          <Lightbulb className="size-5" />
        </Link>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={8}>
        New idea
        <Kbd>{NEW_IDEA_SHORTCUT}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}
