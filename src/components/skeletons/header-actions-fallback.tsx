"use client";

import { usePathname } from "next/navigation";

/**
 * Placeholder for the signed-in header actions while they stream in, with
 * the same slots the page will have: the Share button on a folder page, the List / Grid
 * switch, the + button (hover-capable devices only) and the avatar. So the actions arrive without the group changing width.
 */
export function HeaderActionsFallback() {
  const pathname = usePathname() ?? "";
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
      {/* The List / Grid switch: one 32px button on phones and in narrow windows. */}
      <div className="h-8 w-15 shrink-0 rounded-[10px] bg-muted animate-pulse phone:w-8 max-[25rem]:w-8" />
      <div className="hidden size-8 shrink-0 rounded-md bg-muted animate-pulse [@media(hover:hover)_and_(min-width:25rem)]:block" />
      <div className="size-8 shrink-0 rounded-full bg-muted animate-pulse" />
    </div>
  );
}
