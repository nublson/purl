"use client";

import { useLinkView } from "@/contexts/link-view-context";
import { haptic } from "@/lib/haptics";
import { ViewToggle } from "./view-toggle";

/**
 * The header's List / Grid switch, beside the + button: Home's view on Home
 * (the account's, also every folder's that has none of its own), the current
 * folder's on a folder page (`useLinkView`; the landing demo's is local
 * state). On phones one button naming the other view (`ViewToggle`'s
 * `compact`).
 */
export function HeaderViewToggle() {
  const { view, setView } = useLinkView();
  return (
    <ViewToggle
      view={view}
      onChange={(next) => {
        haptic("selection");
        setView(next);
      }}
    />
  );
}
