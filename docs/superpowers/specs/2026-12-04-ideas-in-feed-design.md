# Ideas in the feed: design

Date: 2026-12-04 · Branch: `feature/ideas`

## Intent

Ideas (short notes) should behave like links. They should not live on their own `/ideas` page. Home lists links and ideas together under the same day headings. Ideas can be filed in folders, searched, selected, moved and deleted exactly like links. The separate Ideas row in the folder menu is already gone. The `/ideas` list page goes too.

## Goals

- Home shows every link and idea, newest first, grouped by day.
- A folder page shows that folder's links and ideas the same way.
- An idea sorts by its **last edit**. Editing an idea moves it back up to Today on the next reload, which is the owner's choice.
- Ideas can be filed in a folder:
  - from the selection bar's Move;
  - from the row or card menu's "Move to folder";
  - from the search field's "Add to [folder]" section;
  - by creating a new idea while on a folder page.
- The search field also matches ideas, by title and text, case-insensitive.
- Selection, Select all, Shift ranges, bulk Move (with Undo) and bulk Delete (with Undo) work on a mix of links and ideas.
- Grid view shows an idea as a text card.
- Folder tags work on idea rows and cards on Home.
- Other tabs and devices see idea changes through the existing Realtime "links changed" signal.

## Non-goals

- Shared (public) folders never show ideas. That covers the page, its load-more endpoint, its Atom feed and its preview image. Ideas stay private.
- The v1 API, MCP link tools (`list_saved_items`, `move_link(s)`, …), MCP link resources, export and import stay links-only.
  - MCP keeps `list_ideas` / `get_idea` as they are.
- Ideas don't count toward the 1,000-link cap. They keep their own `MAX_IDEAS` cap.
- The header's Add links popover (`AddLinksPopover`) stays links-only.
- No change to the idea editor itself.

## Anti-goals

- Links break or lose behavior because the list now holds two kinds of item. Examples: the media viewer, audio, uploads, pending saves, paste batches, FLIP motion and the delete or move-out fades.
- An idea's text leaks to a public page.

## Constraints

- The migration must be additive, because the previous deploy keeps serving until the new one is live:
  - a nullable `Idea.folderId` with `onDelete: SetNull`;
  - an index on `(userId, folderId, updatedAt)`.
- Link and idea ids are both cuids, so one selection or bulk id list can hold both kinds.
- A folder deleted "with links" also deletes its ideas. The dialog says "with its contents".

## Approaches

1. **Mixed feed (picked).** Ideas stay their own table and gain a folder. A server function merges links and ideas into one paged, cursor-based feed. Home and folder pages read it, and the list, grid, selection and bulk endpoints accept both kinds.
   - This keeps ideas out of everything that is links-only by contract: the API, MCP, export, the cap and shared folders.
   - Cost: the client list code must handle a union type.
2. **Ideas become links.** Each idea is stored as a `Link` row of a new `IDEA` type.
   - Rejected for three reasons. Ideas would leak into every links surface: the v1 API, MCP, export, the cap and public folders. `url` is required. Sorting by last edit fights the links' saved-date order.

## The design

### Data

- Migration `…_idea_folders`: adds `Idea.folderId String?`, the relation to `Folder` (`onDelete: SetNull`), and `@@index([userId, folderId, updatedAt])`.
- `FolderSummary.linkCount` becomes the count of links plus ideas, so the folder menu's numbers match what the folder shows. The name stays, to keep the change small. Its comment says it counts items.

### The feed (server)

- New `src/lib/feed.ts` with `getFeedPage(userId, { folderId?, query?, cursor?, limit })`. It returns `{ items: FeedItem[], nextCursor }`.
- `FeedItem` is either `{ kind: "link", link: Link }` or `{ kind: "idea", idea: IdeaItem }`.
- `IdeaItem` is `{ id, title, snippet, folderId, updatedAt: Date }`.
- Sort key (`sortAt`): a link's `createdAt`, an idea's `updatedAt`. Order is `sortAt desc`, then `id desc`.
- Cursor: `<ISO sortAt>_<id>`, the same shape as today's link cursor.
- How a page is built:
  - Query `limit + 1` links and `limit + 1` ideas past the cursor, with the same folder and search filters.
  - Merge the two by `(sortAt, id)` and take `limit`.
  - `nextCursor` is the last item's key if anything was left over.
  - This is correct for any mix and needs no SQL union.
- Search on ideas: `title` or `text` contains `q`, case-insensitive.
- Day grouping uses `sortAt`. `groupLinksByDate` becomes `groupFeedByDate` over `FeedItem`, with the same labeler. The current helpers (`mergeLinkGroups`, `countGroupedLinks`, `parseJsonLinkGroups`) become feed-aware and dedupe by `kind:id`.
- `GET /api/links`, the app's session-only route, and the Home and folder loaders return feed groups.
  - Response shape: `groups: { label, items: FeedItem[] }[]`.
  - `total` stays the link count, which is what Settings → Usage uses.
- `GET /api/links/search?notInFolderId=` (the search field's Add section) also returns ideas outside the folder.

### Writes

- Bulk endpoints `PATCH` / `DELETE /api/links/bulk`:
  - Ids that aren't the user's links are tried as the user's ideas. Anything else is still skipped as not found.
  - Move returns `{ moved: [{ id, previousFolderId }] }` for both kinds, so Undo works unchanged.
  - Delete removes both kinds.
- `PATCH /api/ideas/[id]` accepts `folderId`, where `null` unfiles. The folder ownership check is the same as for links.
- `POST /api/ideas` accepts an optional `folderId`. A new idea started from a folder page is filed there.
  - The New idea button on a folder page links to `/ideas/new?folder=<id>`.
- Every idea create, update, move and delete calls `broadcastLinksChanged`.
- `deleteFolder` with `withLinks` deletes the folder's ideas in the same transaction.

### Client

- `HomeShell` state holds feed groups. These keep working on ids, which are unique across both kinds:
  - selection;
  - pending deletes;
  - leaving rows;
  - FLIP keys: ideas use `idea:<id>`;
  - the `settled` snapshot;
  - the reload limit, which counts items.
- The media viewer only registers links, as today: `isViewerLink` runs over link items.
- Uploads, pending saves and the synthetic "Today" group behave as they do now. They attach to the group labelled "Today".
- **Row:** `IdeaItem`, drawn like a link row.
  - The icon slot holds a Reicon `Lightbulb`. The checkbox swaps in on hover or while selecting, and the folder badge shows when tags are on.
  - The title is `title ?? "Untitled idea"`. The second line reads "Idea · edited 2h ago", where a link row shows its domain.
  - The main element is a same-tab link to `/ideas/<id>`.
  - Long-press, Shift-click and the selection rules are the link row's.
  - The `⋯` menu holds: Go to [folder] (on Home, when filed), Move to folder, Delete.
- **Card:** `IdeaCard`, a text card in the masonry.
  - Its frame is the page card's, with no thumbnail.
  - It shows the lightbulb, the title (two lines) and the snippet (up to four lines). Its foot reads "Idea · edited 2h ago".
  - It has the same checkbox and `⋯` corners as `LinkCard`.
- Delete always goes through `deleteLinksWithUndo`, from the menu or from the selection bar: the 5-second toast with Undo, then the bulk `DELETE`. An idea's local draft is cleared once the delete is sent.
- Empty states: "No links yet" becomes "Nothing here yet", and "No links match" becomes "Nothing matches".
- `/ideas` redirects to `/home`. `IdeasList` and its row menu are removed; the menu's Delete logic moves into the shared delete path.
- On an idea page, the folder menu trigger shows the idea's folder, or Home. The menu has no "Ideas" state anymore.
- The e2e spec `e2e/ideas.spec.ts` is updated, and a new `e2e/ideas-feed.spec.ts` covers:
  - mixed order on Home;
  - search;
  - selecting both kinds;
  - bulk move with Undo;
  - bulk delete with Undo;
  - a folder page;
  - a new idea started from a folder;
  - the grid card.
- Unit tests cover the merge and cursor, and the feed grouping.

## Left to the builder

- Exact Tailwind classes for `IdeaItem` and `IdeaCard`, matched to `LinkItem` and `LinkCard`.
- Whether `LinkItem` and `LinkCard` share pieces (the checkbox, menu corners and long-press) through a small extraction, or the idea components reuse the existing sub-components as they are.
- Calls I made, marked here for review:
  - `linkCount` counts ideas.
  - A folder deleted "with links" deletes its ideas.
  - `/ideas` redirects to `/home`.
  - The idea page trigger shows the idea's folder.
