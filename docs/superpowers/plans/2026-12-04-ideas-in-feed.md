# Ideas in the Feed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home and folder pages list links and ideas together, and ideas can be filed, searched, selected, moved and deleted like links.

**Architecture:** Ideas keep their own table and gain a nullable `folderId`. A server feed merges one page of links (by `createdAt`) and one page of ideas (by `updatedAt`) into `FeedItem`s under one cursor. The app's list, grid, selection and bulk endpoints accept both kinds, keyed by id. Ideas never reach the public folder, v1, MCP-link, export or import paths.

**Tech Stack:** Next.js 16 App Router, React 19, Prisma 7 (Postgres), Vitest, Playwright, Tailwind v4, reicon-react.

**Spec:** `docs/superpowers/specs/2026-12-04-ideas-in-feed-design.md`

## Global Constraints

- The migration is additive only: nullable `Idea.folderId`, FK `onDelete: SetNull`, `@@index([userId, folderId, updatedAt])`.
- Sort key (`sortAt`): a link's `createdAt`, an idea's `updatedAt`. Order is `sortAt desc, id desc`. The cursor is `<ISO sortAt>_<id>`.
- An idea with `title === null` reads "Untitled idea". Its second line reads `Idea · edited <formatEditedAgo>`.
- Empty states: "No links yet" → "Nothing here yet", and "No links match" → "Nothing matches".
- These stay links-only: shared folders (page, load-more, `feed.xml`, OG image), `/api/v1/*`, MCP link tools and resources, export, import, `AddLinksPopover`, the landing demo's data, and the 1,000-link cap.
- `FolderSummary.linkCount` counts links plus ideas. The field name stays.
- Every idea create, update, move and delete calls `broadcastLinksChanged(userId)`.
- FLIP keys: `idea:<id>` for idea rows and cards.
- Icons come from Reicon only (`Lightbulb`).

## Review Focus

1. **An idea and a link with the same `sortAt`.** The cursor must page past both without skipping or repeating either. Pinned in Task 3: `getFeedPage pages across a sortAt tie between a link and an idea`.
2. **An idea edited while pages are loaded** (its `updatedAt` jumps). Merging pages must not show it twice. Pinned in Task 2: `mergeFeedGroups keeps the first copy of a kind:id`.
3. **Search matching only an idea's body text.** It must still be found. Pinned in Task 3: `getFeedPage with query matches idea text`.
4. **A public folder holding an idea.** Visitors must never see it. Pinned in Task 1: `listPublicFolderLinks ignores ideas in the folder`, a unit test asserting that only `prisma.link` is queried.
5. **A bulk delete mixing a link, an idea and a foreign id.** Both of the user's items are removed and the foreign id is `notFound`. Pinned in Task 4: `DELETE /api/links/bulk deletes links and ideas`.

---

### Task 1: Ideas get a folder

**Files:**
- Modify: `prisma/schema.prisma` (model `Idea`; `Folder` gets `ideas Idea[]`)
- Create: `prisma/migrations/20261204120000_idea_folders/migration.sql`
- Modify: `src/lib/ideas.ts` (`createIdea`, `updateIdea`, `deleteIdea`, new `moveIdea`)
- Modify: `src/app/api/ideas/route.ts` (POST `folderId`), `src/app/api/ideas/[id]/route.ts` (PATCH `folderId`)
- Modify: `src/lib/folders.ts` (counts add `ideas`; `deleteFolder` `withLinks` also runs `idea.deleteMany`)
- Test: `src/app/api/ideas/route.test.ts`, `src/app/api/ideas/[id]/route.test.ts`, `src/lib/folders.test.ts`, `src/lib/public-folders.test.ts`

**Interfaces:**
- Produces:
  - `createIdea(userId, content, clientId, folderId?: string | null): Promise<IdeaDetail>`
  - `moveIdea(userId: string, id: string, folderId: string | null): Promise<void>`. It checks folder ownership with `assertFolderOwned` and throws `IdeaNotFoundError`.
  - `IdeaDetail` gains `folderId: string | null`.
  - `PATCH /api/ideas/[id]` accepts body `{ folderId: string | null }` alone, or together with `content`.

- [ ] **Step 1: Write the failing tests**
  - `POST /api/ideas files the idea in folderId`: expects `createIdea` to be called with that folderId, and 201.
  - `POST /api/ideas with another user's folder is 404 FOLDER_NOT_FOUND`: use the existing folder error mapping.
  - `PATCH /api/ideas/[id] { folderId: null } unfiles the idea`.
  - `idea writes broadcast links changed`: POST, PATCH and DELETE each call `broadcastLinksChanged(userId)`.
  - `listFoldersForUser counts links and ideas in linkCount`: `_count` `{ links: 2, ideas: 1 }` gives `linkCount: 3`.
  - `deleteFolder withLinks deletes the folder's ideas`: expects `tx.idea.deleteMany({ where: { userId, folderId } })`.
  - `listPublicFolderLinks ignores ideas in the folder`: `prisma.idea` is never called.
- [ ] **Step 2:** Run `pnpm vitest run src/app/api/ideas src/lib/folders.test.ts src/lib/public-folders.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Add the schema change and the migration.**
  - Schema: `folderId String?`, `folder Folder? @relation(fields: [folderId], references: [id], onDelete: SetNull)`, `@@index([userId, folderId, updatedAt])`.
  - Run `pnpm prisma migrate dev --name idea_folders --create-only` against the local Docker DB. Rename the folder to the path above.
  - Run `pnpm prisma generate`.
- [ ] **Step 4: Implement the library and route changes.**
  - Every `_count: { select: { links: true } }` in `folders.ts` becomes `{ links: true, ideas: true }`. `linkCount` is their sum.
  - The routes reuse `mapFolderError` for folder errors.
- [ ] **Step 5:** Run the same tests and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 6:** Commit with `feat(ideas): ideas can be filed in a folder`.

### Task 2: Feed types and grouping (client-safe)

**Files:**
- Create: `src/utils/feed.ts`
- Test: `src/utils/feed.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type IdeaItem = { id: string; title: string | null; snippet: string; folderId: string | null; updatedAt: Date };
  export type FeedItem = { kind: "link"; link: Link } | { kind: "idea"; idea: IdeaItem };
  export type FeedGroup = { label: string; items: FeedItem[] };
  export function feedItemId(item: FeedItem): string;      // link.id or idea.id
  export function feedSortAt(item: FeedItem): Date;        // link.createdAt or idea.updatedAt
  export function groupFeedByDate(items: FeedItem[], opts: { now?: Date; timeZone: string }): FeedGroup[];
  export function mergeFeedGroups(current: FeedGroup[], next: FeedGroup[]): FeedGroup[];
  export function countFeedItems(groups: FeedGroup[]): number;
  export function feedLinks(groups: FeedGroup[]): Link[];  // link items only, in order
  export function parseJsonFeedGroups(groups: unknown): FeedGroup[]; // revives Dates
  ```
  `groupFeedByDate` uses the same `createDateGroupLabeler` as `groupLinksByDate`. `mergeFeedGroups` dedupes by `kind:id`, keeping the first copy.

- [ ] **Step 1: Write the failing tests**
  - `groupFeedByDate buckets ideas by updatedAt and links by createdAt`: a link created today and an idea created a month ago but edited today both land in "Today".
  - `groupFeedByDate orders by sortAt desc then id desc`.
  - `mergeFeedGroups keeps the first copy of a kind:id`.
  - `parseJsonFeedGroups revives createdAt and updatedAt`.
- [ ] **Step 2:** Run `pnpm vitest run src/utils/feed.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `src/utils/feed.ts`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(ideas): feed item types and day grouping`.

### Task 3: Server feed page

**Files:**
- Create: `src/lib/feed.ts`
- Modify: `src/lib/ideas.ts` (new `listIdeasPage`), `src/lib/links.ts` (export `parseLinksCursor`)
- Test: `src/lib/feed.test.ts`

**Interfaces:**
- Consumes: `FeedItem` and `feedSortAt` (Task 2), and `listLinksForUser(userId, { limit, cursor, contentType: null, folderId, query })` (existing).
- Produces:
  - `listIdeasPage(userId, { limit, cursor, folderId?, query? }): Promise<IdeaItem[]>`. Ordered `updatedAt desc, id desc`, strictly past the cursor. `query` is matched against `title` or `text`, `contains`, `mode: "insensitive"`. `snippet` is the first 160 chars of `text` after the title line.
  - `getFeedPage(userId, { limit, cursor?: string | null, folderId?: string, query?: string }): Promise<{ items: FeedItem[]; nextCursor: string | null }>`.

- [ ] **Step 1: Write the failing tests** (mock `listLinksForUser` and `prisma.idea.findMany`)
  - `getFeedPage merges links and ideas by sortAt`: 2 links and 2 ideas interleave in time order.
  - `getFeedPage asks each source for limit + 1 and returns limit with nextCursor = last item key`.
  - `getFeedPage nextCursor is null when both sources are exhausted`.
  - `getFeedPage pages across a sortAt tie between a link and an idea`: same instant, ids `b` (link) and `a` (idea). Page 1 at limit 1 returns `b`; page 2 from its cursor returns `a`.
  - `getFeedPage with query matches idea text`: asserts the idea `where` holds an `OR` over `title` and `text` with `mode: "insensitive"`.
  - `getFeedPage with folderId filters both sources`.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/feed.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. The cursor `<ISO>_<id>` parses with the same rule as links. "Past the cursor" means `sortAt < t OR (sortAt = t AND id < id)`, applied in each source's own query.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(ideas): merged links and ideas feed page`.

### Task 4: App endpoints and loaders serve the feed

**Files:**
- Modify:
  - `src/app/api/links/route.ts` (GET)
  - `src/app/(private)/(app)/home/home-shell-loader.tsx`
  - `src/app/(private)/(app)/folders/[slug]/folder-shell-loader.tsx`
  - `src/lib/links.ts` (`moveLinksToFolder`, `deleteLinksForUser` fall through to ideas)
  - `src/app/api/links/bulk/route.ts`
  - `src/app/api/links/search/route.ts` with `src/lib/links.ts` `searchLinksForUser`, for `notInFolderId` ideas
- Test: `src/app/api/links/route.test.ts`, `src/app/api/links/bulk/route.test.ts`, `src/app/api/links/search/route.test.ts`

**Interfaces:**
- Consumes: `getFeedPage` (Task 3), `groupFeedByDate` (Task 2), `moveIdea` (Task 1).
- Produces:
  - `GET /api/links` → `{ groups: FeedGroup[], nextCursor, total, timeZone }`. `total` stays the link count.
  - Bulk `moved[]` and `deleted` include ideas.
  - `GET /api/links/search?notInFolderId=` → `{ items: FeedItem[], hasMore }`. Without `notInFolderId` it keeps `{ links }`, because `AddLinksPopover` uses it.
  - `HomeShell`'s `initialGroups` prop becomes `FeedGroup[]`.

- [ ] **Step 1: Write the failing tests**
  - `GET /api/links returns feed groups with ideas`.
  - `PATCH /api/links/bulk moves an idea and reports its previousFolderId`.
  - `DELETE /api/links/bulk deletes links and ideas`: ids are a link, an idea and a foreign id. Expect `deleted: 2`, and the foreign id is skipped.
  - `bulk writes on ideas broadcast once`.
  - `GET /api/links/search with notInFolderId returns ideas outside the folder`.
- [ ] **Step 2:** Run `pnpm vitest run src/app/api/links`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
  - Ids not found among links are retried with `prisma.idea.updateMany` / `deleteMany` scoped to `userId`.
  - Ideas' `previousFolderId` values are read before the write, the same way links' are.
  - Idea deletes don't touch blobs.
- [ ] **Step 4:** Run `pnpm vitest run src/app/api/links` and `pnpm typecheck`. Expected: PASS. Typecheck errors in client files are expected until Task 5.
- [ ] **Step 5:** Commit with `feat(ideas): app feed endpoint and bulk move/delete for ideas`.

### Task 5: The list and grid draw ideas

**Files:**
- Create: `src/components/idea-item.tsx` (row), `src/components/idea-card.tsx` (card)
- Modify:
  - `src/components/home-shell.tsx`
  - `src/components/link-group.tsx` (`LinkGroup` takes `items: FeedItem[]`; `LinkGrid` groups are `FeedGroup[]`)
  - `src/components/link-group-empty.tsx` (copy)
  - `src/components/landing/landing-demo.tsx` (wrap its links as `{ kind: "link" }` items)
  - `src/lib/pending-link-deletes.ts` (types only)
  - `src/utils/formatter.ts` (if it references `LinkGroup`)
- Test: `e2e/ideas-feed.spec.ts` (new; the list part)

**Interfaces:**
- Consumes: everything in Task 2, and `GET /api/links` (Task 4).
- Produces:
  - `IdeaItem({ idea: IdeaItem })`: the row. The `data-cy="idea-row"` main element is `<a href={ideaPath(id)}>`.
  - `IdeaCard({ idea, dayHeadingId, arriving })`: the card, `data-cy="idea-card"`.
  - Both use `useIsLinkSelected(id)`, `linkSelection.toggle`, `useLongPress`, `useFolderTag`, and the row's menu from Task 6.

- [ ] **Step 1: Write the failing e2e test** `Home lists links and ideas by last edit`.
  - Seed with a new `seed.idea({ title, text, updatedAt, folderId? })` fixture in `e2e/support/db.ts` and `e2e/fixtures.ts`.
  - Seed a link from yesterday, an idea edited today and an idea edited 2 days ago.
  - Assert the order idea, link, idea. The second line reads `Idea · edited`, and the row's href is `/ideas/<id>`.
  - Switch to grid view: `[data-cy=idea-card]` shows the title and the snippet.
  - Empty account: "Nothing here yet".
- [ ] **Step 2:** Run `pnpm test:e2e e2e/ideas-feed.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `HomeShell` keeps its logic and switches the types.
  - `shown` ids come from every item. The media viewer registers `feedLinks(shownGroups).filter(isViewerLink)`.
  - `isHidden` and the pending-delete and leaving checks use `feedItemId`.
  - The synthetic "Today" group and uploads are unchanged.
  - The reload limit is `countFeedItems`.
  - Idea rows sit in `<div data-flip={"idea:" + id}>`.
- [ ] **Step 4:** Run the e2e test, `pnpm typecheck`, `pnpm lint` and `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(ideas): Home and folder lists draw ideas as rows and cards`.

### Task 6: Idea menu, selection, move and delete

**Files:**
- Create: `src/components/idea-menu.tsx` (`⋯`: Go to [folder] on Home when filed, Move to folder via `LinkFolderItems`, Delete)
- Modify:
  - `src/components/link-selection-bar.tsx`, so Move and Delete work on mixed ids (they already send ids; check nothing filters to links)
  - `src/lib/pending-link-deletes.ts`, so an idea's local draft is cleared with `clearDraft(id)` once its delete is sent
- Modify: the delete-folder dialog (`grep -rn "withLinks" src/components`), so its "delete links too" option reads "Delete its contents too" (links and ideas)
- Delete: `src/components/ideas/ideas-list.tsx`, `src/components/ideas/idea-row-menu.tsx`
- Modify: `src/app/(private)/(app)/ideas/page.tsx`, so it is `redirect("/home")` while still honouring `ideasEnabledFor` (`notFound()` when off)
- Test: `e2e/ideas-feed.spec.ts`

**Interfaces:**
- Consumes: `useFolderActions().moveLinks(ids, folderId)` and `deleteLinksWithUndo(ids)` (existing), and bulk endpoints that accept ideas (Task 4).

- [ ] **Step 1: Write the failing e2e tests**
  - `select a link and an idea, move them to a folder, Undo puts both back`.
  - `delete an idea from its menu, Undo restores it; without Undo it is gone after reload`.
  - `Shift-click selects a range across links and ideas`.
  - `/ideas redirects to /home`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm test:e2e e2e/ideas-feed.spec.ts e2e/bulk-selection.spec.ts`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(ideas): select, move and delete ideas like links`.

### Task 7: Search, folder pages and new ideas in a folder

**Files:**
- Modify:
  - `src/components/omnibox-add-section.tsx` (renders idea rows from `items`; a click moves with `moveLinks`; the FLIP key is `idea:<id>`)
  - `src/components/new-idea-button.tsx` (on a folder page, `href = NEW_IDEA_PATH + "?folder=" + id` via `useCurrentFolder`)
  - `src/components/ideas/idea-page.tsx` (reads `?folder=` and sends `folderId` with the first POST)
  - `src/components/folder-select-dropdown.tsx` (on `/ideas/[id]` the trigger shows the idea's folder, else Home; drop the `IDEAS_EMOJI` / "Ideas" trigger state)
  - The idea page loader, which passes the idea's `folderId` to `CurrentFolderProvider`
- Modify: `e2e/ideas.spec.ts` (drop `/ideas` list checks), `CLAUDE.md` (Ideas and Folders sections)
- Test: `e2e/ideas-feed.spec.ts`

- [ ] **Step 1: Write the failing e2e tests**
  - `search on Home finds an idea by a word in its body`.
  - `a folder page lists its ideas, and its Add section adds an idea from elsewhere`.
  - `New idea on a folder page files the idea there`.
  - `an idea page's folder menu reads its folder`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm test:e2e e2e/ideas.spec.ts e2e/ideas-feed.spec.ts e2e/shared-folders.spec.ts`, `pnpm test`, `pnpm typecheck` and `pnpm lint`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(ideas): search, folder pages and new ideas in a folder`.
