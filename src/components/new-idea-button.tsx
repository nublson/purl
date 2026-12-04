"use client";

import { useCurrentUser } from "@/hooks/use-current-user";
import { useCurrentFolder } from "@/hooks/use-folders";
import { NEW_IDEA_PATH } from "@/lib/ideas-path";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { Lightbulb } from "reicon-react";
import { NEW_IDEA_BUTTON_SPOT } from "./omnibox-shell";

/**
 * Touch screens' quick way to start an idea: a round button at the search
 * field's start (the field makes room for it, `OMNIBOX_IDEA_ROOM`). Only
 * with Ideas on. On a folder page the new idea is filed in that folder
 * (`/ideas/new?folder=<id>`).
 */
export function NewIdeaButton() {
  const { ideasEnabled } = useCurrentUser();
  const folder = useCurrentFolder();
  if (!ideasEnabled) return null;
  return (
    <Link
      href={
        folder
          ? `${NEW_IDEA_PATH}?folder=${encodeURIComponent(folder.id)}`
          : NEW_IDEA_PATH
      }
      aria-label="New idea"
      data-cy="new-idea-button"
      className={cn(
        NEW_IDEA_BUTTON_SPOT,
        "hidden items-center justify-center bg-foreground text-background shadow-[0_2px_4px_-1px_oklch(0_0_0/0.12),0_8px_24px_-4px_oklch(0_0_0/0.24)] outline-none transition-[scale] duration-150 ease-out-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.96] motion-reduce:active:scale-100 pointer-coarse:inline-flex",
      )}
    >
      <Lightbulb className="size-5" />
    </Link>
  );
}
