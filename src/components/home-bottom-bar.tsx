"use client";

import { useCompactBar } from "@/hooks/use-compact-bar";
import { useCurrentFolder } from "@/hooks/use-folders";
import { useIsPhone } from "@/hooks/use-is-phone";
import { useIsSelectionActive } from "@/lib/link-selection";
import { LinkOmnibox } from "./link-omnibox";
import { NewFolderButton } from "./new-folder-button";

/**
 * The bottom bar of Home and folder pages: the New folder button and the
 * search field. It shrinks to a pill while you scroll down the list, but
 * never while it's in use: text in the field, or links selected (the
 * selection bar sits a fixed distance above the full bar).
 *
 * The compact state lives here, not in `HomeShell`: a flip there would
 * re-render every row mid-scroll, just as the bar starts to move.
 */
export function HomeBottomBar({
  inFolder,
  hasMore,
  query,
  onQueryChange,
  onSave,
  canSave,
  onAddFiles,
}: {
  /** On a folder page: the field names the folder it searches. */
  inFolder: boolean;
  /** The list has another page to load: its end isn't the real one yet. */
  hasMore: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onSave: () => void;
  canSave: boolean;
  onAddFiles?: () => void;
}) {
  const folder = useCurrentFolder();
  const isPhone = useIsPhone();
  const selectionActive = useIsSelectionActive();
  const { compact, instant, expand } = useCompactBar(
    Boolean(query) || selectionActive,
    hasMore,
  );

  return (
    <>
      {/* Create a folder from the field's start. */}
      <NewFolderButton
        compact={compact}
        instant={instant}
        onPress={expand}
        onFocusIn={() => expand({ instant: true })}
      />
      <LinkOmnibox
        compact={compact}
        instant={instant}
        onFocusIn={(fromPointer) => expand({ instant: !fromPointer })}
        value={query}
        onChange={onQueryChange}
        onSave={onSave}
        canSave={canSave}
        onAddFiles={onAddFiles}
        placeholder={
          inFolder
            ? // A phone's field has room for the folder or the hint, not both.
              `Search ${folderPlaceholderName(folder?.name)}${isPhone ? "" : " or paste a link"}`
            : "Search or paste a link"
        }
      />
    </>
  );
}

/**
 * The folder's name in the search field's placeholder, or "this folder" when
 * it's too long to fit beside "or paste a link" on a phone (names run to 60
 * characters, and a placeholder can't truncate in the middle).
 */
function folderPlaceholderName(name: string | undefined): string {
  return name && name.length <= 20 ? name : "this folder";
}
