"use client";

import { isIdeasPath } from "@/lib/ideas-path";
import { usePathname } from "next/navigation";

/**
 * Placeholder for the signed-in header actions while they stream in, with
 * the same slots the page will have: the Share button on a folder page, the List / Grid switch and the +
 * button (hover-capable devices only) off the Ideas pages, and the avatar.
 * So the actions arrive without the group changing width.
 */
export function HeaderActionsFallback() {
  const pathname = usePathname() ?? "";
  const ideas = isIdeasPath(pathname);
  const folder = pathname.startsWith("/folders/");
  return (
    <div
      className="flex items-center justify-end gap-2"
      aria-hidden="true"
      data-slot="header-actions-fallback"
    >
      {folder ? (
        <div className="size-8 shrink-0 rounded-md bg-muted animate-pulse" />
      ) : null}
      {ideas ? null : (
        // The List / Grid switch: one 32px button on phones.
        <div className="h-8 w-[60px] shrink-0 rounded-[10px] bg-muted animate-pulse phone:w-8" />
      )}
      {ideas ? null : (
        <div className="hidden size-8 shrink-0 rounded-md bg-muted animate-pulse [@media(hover:hover)]:block" />
      )}
      <div className="size-8 shrink-0 rounded-full bg-muted animate-pulse" />
    </div>
  );
}
