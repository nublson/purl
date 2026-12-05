"use client";

import { isIdeasPath } from "@/lib/ideas-path";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Renders nothing on the Ideas pages: the header's share and + controls act
 * on folders and Home, not on ideas.
 */
export function HideOnIdeas({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return isIdeasPath(pathname) ? null : children;
}
