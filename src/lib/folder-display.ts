/**
 * Client-safe folder display constants and copy helpers (no server imports),
 * shared by the folder UI and `src/lib/folders.ts`.
 */

/** Emoji shown for a folder that has none stored (the oyster — home of a pearl). */
export const DEFAULT_FOLDER_EMOJI = "🦪";

/** Max length (in characters) of a folder description; enforced by `src/lib/folders.ts`. */
export const MAX_FOLDER_DESCRIPTION_LENGTH = 160;

/** How a folder is named in copy such as toasts: its emoji, then its name ("🦪 Reading"). */
export function formatFolderLabel(folder: { emoji: string; name: string }): string {
  return `${folder.emoji} ${folder.name}`;
}

/**
 * What a folder holds as the app counts it: its links and ideas
 * (`ideaCount` is 0 when Ideas is off). v1 and MCP report `linkCount` alone.
 */
export function folderItemCount(folder: {
  linkCount: number;
  ideaCount?: number;
}): number {
  return folder.linkCount + (folder.ideaCount ?? 0);
}

/** "1 link", "0 links", "3 links". */
export function formatLinkCount(count: number): string {
  return `${count} ${count === 1 ? "link" : "links"}`;
}

/** What a batch of items is called: links, ideas, or "items" when mixed. */
export type ItemNoun = "link" | "idea" | "item";

/**
 * The noun for a selection: "link" when every item is a link (or its kind
 * is unknown, as before ideas), "idea" when every one is an idea, "item"
 * when both are in it. An empty selection is "link".
 */
export function selectionNoun(
  kinds: Iterable<"link" | "idea" | undefined>,
): ItemNoun {
  let links = false;
  let ideas = false;
  for (const kind of kinds) {
    if (kind === "idea") ideas = true;
    else links = true;
  }
  if (ideas && links) return "item";
  return ideas ? "idea" : "link";
}

/** "link"/"links", "idea"/"ideas", "item"/"items", by count. */
export function pluralizeNoun(noun: ItemNoun, count: number): string {
  return count === 1 ? noun : `${noun}s`;
}

/** "1 link", "3 ideas", "2 items": `formatLinkCount` for any noun. */
export function formatItemCount(count: number, noun: ItemNoun = "link"): string {
  return `${count} ${pluralizeNoun(noun, count)}`;
}

/**
 * Toast copy for a bulk move of `count` links: "Moved 3 links to 🦪 Reading"
 * into `target`; with no target (taken out of their folders), "Removed 3
 * links from 🦪 Reading" when they all left `source`, else "Removed 3 links
 * from their folders". `noun` names ideas ("Moved 1 idea to 🦪 Reading")
 * or a mix ("Moved 2 items to 🦪 Reading") instead.
 */
export function formatBulkMoveMessage({
  count,
  target,
  source,
  noun = "link",
}: {
  count: number;
  target: { emoji: string; name: string } | null;
  source: { emoji: string; name: string } | null;
  noun?: ItemNoun;
}): string {
  const links = formatItemCount(count, noun);
  if (target) return `Moved ${links} to ${formatFolderLabel(target)}`;
  if (source) return `Removed ${links} from ${formatFolderLabel(source)}`;
  return `Removed ${links} from their folders`;
}

/**
 * Toast copy for a folder deleted with its contents: "Folder and 3 links
 * deleted", "Folder and 1 idea deleted", "Folder and 4 items deleted" (both
 * kinds), or "Folder deleted" when it held nothing.
 */
export function formatFolderDeletedMessage(
  deletedLinks: number,
  deletedIdeas: number,
): string {
  const count = deletedLinks + deletedIdeas;
  if (count === 0) return "Folder deleted";
  const noun: ItemNoun =
    deletedLinks > 0 && deletedIdeas > 0
      ? "item"
      : deletedIdeas > 0
        ? "idea"
        : "link";
  return `Folder and ${formatItemCount(count, noun)} deleted`;
}
