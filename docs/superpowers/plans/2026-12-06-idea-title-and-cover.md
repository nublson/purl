# Idea title field and card covers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ideas get an optional, typed title above the editor ("New idea" when empty) and feed cards that show the idea's first image, or a preview of its text.

**Architecture:** `Idea.title` stops being derived from the document and becomes a field the client sends beside `content`. Every save also derives a cover (`coverUrl`, `coverWidth`, `coverHeight`) from the document's first block, so the feed never loads documents. A one-time SQL migration moves each existing idea's simple first line into its title and backfills covers.

**Tech Stack:** Next.js App Router, Prisma 7 / Postgres (`jsonb`), Tiptap v3, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-idea-title-and-cover-design.md`

## Global Constraints

- Title: plain text, trimmed, whitespace collapsed to single spaces, at most `MAX_IDEA_TITLE_LENGTH` (120) characters, `null` when empty.
- The display fallback is exactly `"New idea"` everywhere ("Untitled idea" disappears from the codebase).
- Cover: the first block that isn't an empty paragraph, only when it's an `image` with an http(s) `src`; width/height through the same forgiving parse as `mediaSize` (positive numbers, else null). No YouTube, video or audio covers.
- `PATCH /api/ideas/[id]`: `title` omitted = unchanged; `null` or empty = cleared; over 120 characters = `400 { code: "INVALID_TITLE" }`. `content` omitted = unchanged.
- A PATCH broadcasts (`broadcastLinksChanged`) when the title, the folder or the cover changed; a body-only save doesn't.
- The migration never changes `updatedAt`, and only moves a first block that is a `paragraph` or `heading` made only of `text` nodes without `link` marks, with collapsed text non-empty and at most 120 characters.
- Feed queries never select `content`.
- Ideas stay out of links, shared folders, v1 and the landing demo.
- Persisted copy (code comments, CLAUDE.md, commits) in English.

## Review Focus

1. **A title of spaces only** must save as `null` and show "New idea" (Task 1 test `normalizeIdeaTitle("   ")`).
2. **A pasted multi-line title** must become one line with spaces, and never exceed 120 characters (Task 6 e2e "pasting lines into the title joins them").
3. **An old localStorage draft without `title`** must still load its text and keep the server's title (Task 5 test `readDraft keeps a draft written before titles`).
4. **A cover image that fails to load** must fall back to the text preview, not a broken image (Task 7 e2e "a broken cover falls back to the text preview").
5. **An idea whose first line carries a mention or link** must keep it in the body after the migration (Task 2 verification row "mention first").

---

### Task 1: Shared title, snippet and cover rules

**Files:**
- Modify: `src/lib/ideas-shared.ts`
- Modify: `src/lib/ideas-path.ts:48-51`
- Test: `src/lib/ideas-shared.test.ts`, `src/lib/ideas-path.test.ts`

**Interfaces:**
- Produces:
  - `type IdeaCover = { url: string; width: number | null; height: number | null }`
  - `ideaCover(doc: IdeaDoc): IdeaCover | null`
  - `normalizeIdeaTitle(value: string): string | null` (trim + collapse; does not cut)
  - `ideaSnippet(doc)` / `ideaSnippetFromText(text)` now start at the first non-empty line (body only).
  - `isEmptyIdea(doc: IdeaDoc, title?: string | null): boolean` (a non-null title makes it non-empty)
  - `type IdeaEdit = { title: string | null; content: IdeaDoc }`
  - `IdeaSummary` gains `cover: IdeaCover | null`.
  - `ideaHeading(title)` returns `"New idea"` for null.
  - `ideaTitle` is removed (no caller is left after Task 3).

- [ ] **Step 1: Write the failing tests** in `ideas-shared.test.ts`:
  - `ideaCover` returns `{ url: "https://x.test/a.png", width: 800, height: 600 }` for `[emptyParagraph, image(src, width: 800, height: "600")]`.
  - `ideaCover` returns `null` when the first non-empty block is a paragraph, a `youtube`, a `video`, or an image with `src: "blob:…"`.
  - `ideaCover` keeps `width`/`height` null for `0`, `-1`, `"abc"`.
  - `normalizeIdeaTitle("  Big \n idea  ")` → `"Big idea"`; `normalizeIdeaTitle("   ")` → `null`.
  - `ideaSnippet` of `First\nSecond` is `"First Second"` (it no longer skips the first line).
  - `isEmptyIdea(emptyDoc, "Hi")` is `false`; `isEmptyIdea(emptyDoc, null)` is `true`.
  - In `ideas-path.test.ts`: `ideaHeading(null)` → `"New idea"`; `ideaDocumentTitle(null)` → `"New idea · Purl"`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/ideas-shared.test.ts src/lib/ideas-path.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `snippetOf` drops the `i + 1` skip. `ideaCover` reads `mediaSize`'s rule inline (a shared `positiveNumber(v: unknown): number | null` here, imported by `idea-media.ts`'s `mediaSize` so the two never drift). Update the `ideaHeading` doc comment.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `pnpm typecheck`: the only errors are callers of `ideaTitle` and of `IdeaSummary` without `cover` (fixed in Task 3).
- [ ] **Step 5: Commit** `feat(ideas): title, snippet and cover rules for typed titles`.

### Task 2: Schema columns and the one-time move

**Files:**
- Modify: `prisma/schema.prisma` (model `Idea`)
- Create: `prisma/migrations/20261207120000_idea_title_cover/migration.sql`
- Create (scratch, not committed): `$SCRATCH/check-idea-migration.mjs`

**Interfaces:**
- Produces: `Idea.coverUrl String?`, `Idea.coverWidth Int?`, `Idea.coverHeight Int?`. Update the `title` doc comment to "The title the user typed; null when empty (shown as "New idea")."

- [ ] **Step 1: Write the migration.** In one file:
  1. `ALTER TABLE "ideas" ADD COLUMN "coverUrl" TEXT, ADD COLUMN "coverWidth" INTEGER, ADD COLUMN "coverHeight" INTEGER;`
  2. `ALTER TABLE "ideas" DISABLE TRIGGER USER` is not needed (Prisma's `@updatedAt` is client-side); still, the `UPDATE`s set only `title`, `content`, `text`, `cover*`, never `updatedAt`.
  3. A temporary plpgsql function `pg_temp.idea_first_block(content jsonb) RETURNS int` returning the index of the first block that isn't an empty paragraph (a paragraph with no `content` or only whitespace `text` nodes), or `-1`.
  4. The move: for rows where that block qualifies (rules in Global Constraints), set `title` to its collapsed text (`regexp_replace(trim(string_agg(text)), '\s+', ' ', 'g')`), set `content` to the document without blocks `0..index`, and recompute `text`. `text` recomputation in SQL is hard to match exactly, so recompute it as: the old `text` with its leading lines removed up to and including the first line equal (after collapse) to the moved title. Both are derived from the same `lines()` walk, so the first non-empty line of `text` is exactly the moved block's text.
  5. The cover: for every row, set `coverUrl`, `coverWidth`, `coverHeight` from the (updated) first non-empty block when it's `type = 'image'` and `attrs->>'src' ~ '^https?://'`; width/height only when they cast to a positive integer (`attrs->>'width' ~ '^[0-9]+(\.[0-9]+)?$'` and `> 0`, rounded).
- [ ] **Step 2: Verify locally** against a throwaway database (never the dev or production one):

  ```bash
  docker exec purl-postgres psql -U purl -c 'CREATE DATABASE purl_migcheck'
  ```
  ```bash
  DATABASE_URL=postgresql://purl:purl@127.0.0.1:5432/purl_migcheck pnpm prisma migrate deploy
  ```
  Before the new migration is applied (move its folder aside, deploy, seed, move it back, deploy again), seed one idea per row below with `$SCRATCH/check-idea-migration.mjs` (plain `pg`), then check each:

  | Seeded first block | Expected after |
  | --- | --- |
  | paragraph "Plan for Q3" + paragraph "Body" | title "Plan for Q3", content starts at "Body", text "Body" |
  | empty paragraph, heading "Trip" | title "Trip", both blocks gone |
  | paragraph with a mention (mention first) | content and title unchanged |
  | paragraph with a link mark | unchanged |
  | bullet list | unchanged |
  | paragraph of 121 characters | unchanged |
  | image (800×600) then paragraph | content unchanged, cover set 800/600 |
  | empty doc | unchanged, cover null |
  | every row | `updatedAt` equal before and after |

  Expected: every row matches. Then drop the database.
- [ ] **Step 3: Run** `pnpm prisma generate && pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` against the local e2e database after deploying. Expected: no drift.
- [ ] **Step 4: Commit** `feat(ideas): cover columns and move first lines into titles` (schema + migration only).

### Task 3: Server writes, routes and the feed

**Files:**
- Modify: `src/lib/ideas.ts`, `src/lib/ideas-route.ts`, `src/app/api/ideas/route.ts`, `src/app/api/ideas/[id]/route.ts`, `src/utils/feed.ts`, `src/lib/idea-markdown.ts:198`, `src/lib/mcp-ideas.ts:20`, `src/app/(private)/(app)/ideas/[id]/page.tsx`
- Test: `src/lib/ideas.test.ts`, `src/lib/idea-markdown.test.ts`, `src/lib/mcp-ideas.test.ts`

**Interfaces:**
- Consumes: Task 1's `ideaCover`, `normalizeIdeaTitle`, `isEmptyIdea(doc, title)`, `IdeaCover`.
- Produces:
  - `createIdea(userId, edit: { content: unknown; title: string | null }, clientId?, folderId?): Promise<IdeaDetail>`; empty only when both content and title are empty (`EMPTY_IDEA`).
  - `updateIdea(userId, id, patch: { content?: unknown; title?: string | null }): Promise<{ idea: IdeaDetail; listChanged: boolean }>`; `listChanged` is true when the stored title or `coverUrl` changed.
  - `IdeaContentError` code `"INVALID_TITLE"` ("Titles can be up to 120 characters."); `parseIdeaTitle(value: unknown): string | null | undefined | NextResponse` in `ideas-route.ts` (`undefined` = omitted).
  - `readIdeaContent` also returns `title`.
  - `IdeaItem` gains `cover: IdeaCover | null`; `IdeaSummary`/`IdeaDetail` carry `cover` from the columns.
  - `parseJsonFeedGroups` passes `cover` through unchanged.

- [ ] **Step 1: Write the failing tests** in `ideas.test.ts` (Prisma mocked as the file already does):
  - `createIdea` stores `title: "Trip"`, `coverUrl` from an image-first doc, and accepts an empty doc with a title.
  - `createIdea` with empty doc and `title: null` throws `EMPTY_IDEA`.
  - `updateIdea` with `{ content }` only leaves `title` out of the `data` it writes.
  - `updateIdea` with `{ title: null }` only writes `title: null` and doesn't touch `content`/`text`/cover.
  - `listChanged` is false for a body edit with the same cover, true when the cover URL changes, true when the title changes.
  - `listIdeasPage` maps `coverUrl/coverWidth/coverHeight` to `cover`, and `null` when `coverUrl` is null; its `select` has no `content`.
  - Route-level: `parseIdeaTitle` returns `undefined` for a missing key, `null` for `""`/`"  "`/`null`, the normalized string, and a 400 `INVALID_TITLE` for 121 characters or a non-string.
  - `idea-markdown.test.ts`: a null title renders `# New idea`. `mcp-ideas.test.ts`: resource names fall back to `"New idea"`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/ideas.test.ts src/lib/idea-markdown.test.ts src/lib/mcp-ideas.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Cover fields come from `ideaCover(doc)` on every content write. The PATCH route keeps its shape: validate everything first (content, title, folder) so a rejected request writes nothing, then move, then `updateIdea` when `content` or `title` was sent; broadcast on `listChanged || folder moved`. The `[id]` page passes `title` and `cover` through `IdeaPage` (Task 6 reads `title`).
- [ ] **Step 4: Run** the same tests plus `pnpm typecheck`. Expected: PASS (client errors from the saver's new shape belong to Task 5; if typecheck reports them, leave them for Task 5 and note it in the commit body).
- [ ] **Step 5: Commit** `feat(ideas): typed titles and covers on the server and in the feed`.

### Task 4: Grid card and list row covers

**Files:**
- Modify: `src/components/idea-card.tsx`, `src/components/idea-item.tsx`, `src/components/link-icon.tsx`
- Test: `e2e/ideas-feed.spec.ts`, `e2e/support/db.ts` (`seedIdea` takes `cover?: { url; width?; height? }`)

**Interfaces:**
- Consumes: `IdeaItem.cover` (Task 3), `cardAspectRatio({ width, height })` from `src/lib/link-kind.ts`.
- Produces: `IdeaCoverIcon({ src, size }: { src: string; size: "row" })` exported from `link-icon.tsx`, a thin wrapper over the existing `RemoteFavicon` with `cover` (fallback: the image icon).

- [ ] **Step 1: Write the failing e2e tests** in `ideas-feed.spec.ts` (grid view set as the fixtures do; covers served with `page.route("https://example.test/**")`):
  - "an image-first idea shows its image as the card cover": the card has an `img[data-idea-cover]` with that `src`, and the box's computed `aspect-ratio` is `800 / 600`.
  - "a text idea's card shows its text, then its title": `[data-idea-preview]` holds the snippet, and it comes before the title in the DOM.
  - "a broken cover falls back to the text preview": the route answers 404; `[data-idea-preview]` becomes visible and no `img[data-idea-cover]` is shown.
  - "an untitled idea reads New idea" in the row and the card.
  - "a row shows the cover in the icon slot": the row's icon slot holds an `img` with object-fit `cover`, not the lightbulb.
- [ ] **Step 2: Run** `pnpm test:e2e e2e/ideas-feed.spec.ts --project=chromium`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Card layout, top to bottom: the cover (`aspect-ratio` from `cardAspectRatio`, `object-cover`, top corners rounded to the frame, fade-in like `ImageFace`, `onError` → falls back), else the preview (`data-idea-preview`, the snippet, `line-clamp-6`, muted, `wrap-anywhere`, `dir="auto"`), else nothing; then the strip: the lightbulb/checkbox slot, the title (two lines), and the meta line. The checkbox moves onto the cover's top-left corner when there is one (as `LinkCard` places it on a thumbnail); with no cover it stays in the lightbulb slot. Row: `IdeaCoverIcon` in place of the `Lightbulb` when `idea.cover` is set.
- [ ] **Step 4: Run** the same command for Chromium and WebKit. Expected: PASS, and the existing ideas-feed tests still pass.
- [ ] **Step 5: Commit** `feat(ideas): cards and rows show an idea's cover or its text`.

### Task 5: Saver and draft carry the title

**Files:**
- Modify: `src/lib/idea-saver.ts`, `src/lib/idea-draft.ts`, `src/hooks/use-idea-autosave.ts`
- Test: `src/lib/idea-saver.test.ts`, `src/lib/idea-draft.test.ts`

**Interfaces:**
- Consumes: `IdeaEdit`, `isEmptyIdea(doc, title)` (Task 1).
- Produces:
  - `IdeaSaver.schedule(edit: IdeaEdit)`, `IdeaSaver.adopt(edit: IdeaEdit, updatedAt: number)`.
  - Every POST and PATCH body sends `{ content, title }`.
  - `IdeaDraft` gains `title: string | null`; `inFlight: IdeaEdit | null`.
  - `pickInitialContent(server: (IdeaEdit & { updatedAt }) | null, draft) → { edit: IdeaEdit; fromDraft: boolean }`.
  - `clearDraftIfContent(key, edits: IdeaEdit[], storage?)`.

- [ ] **Step 1: Write the failing tests:**
  - saver: a title-only edit on a new idea POSTs `{ content: emptyDoc, title: "Trip", clientId }`.
  - saver: an edit changing only the title PATCHes `{ content, title }` and counts as a new version.
  - saver: an empty title and empty doc on a new idea clears the draft and sends nothing.
  - draft: `readDraft keeps a draft written before titles` (stored JSON without `title`) returns `title: undefined`, and `pickInitialContent` then uses the server's title with the draft's content.
  - draft: `inFlight` compares both title and content.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/idea-saver.test.ts src/lib/idea-draft.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `jsonEqual` on whole `IdeaEdit`s. `IdeaDraft.title` is optional on read (old drafts); `pickInitialContent` fills a missing draft title from the server (or `null`).
- [ ] **Step 4: Run** the same tests and `pnpm typecheck`. Expected: PASS except `idea-page.tsx` callers (Task 6).
- [ ] **Step 5: Commit** `feat(ideas): autosave and drafts carry the title`.

### Task 6: The title field on the idea page

**Files:**
- Create: `src/components/ideas/idea-title-field.tsx`
- Modify: `src/components/ideas/idea-page.tsx`, `src/components/ideas/idea-editor.tsx`, `src/components/ideas/idea-format-bar.tsx` (Hide keyboard while the title is focused), `src/components/skeletons/idea.tsx` (a title-sized line first), `src/app/(private)/(app)/ideas/[id]/page.tsx`, `src/app/(private)/(app)/ideas/new/page.tsx`
- Test: `e2e/ideas.spec.ts`

**Interfaces:**
- Consumes: Task 5's saver shape; `takeHeldKeyboard()` from `src/lib/keyboard-handoff.ts`.
- Produces:
  - `IdeaTitleField({ value, onChange, onExit, autofocus }: { value: string; onChange(v: string): void; onExit(): void; autofocus: boolean })`, forwarding a ref to its `textarea`.
  - `IdeaEditorHandle` gains `focusStart(): void`.
  - `IdeaEditor` prop `onExitUp(): void`, called on Backspace at the document's very start with an empty selection, and on ArrowUp on its first line.
  - `IdeaPageProps.idea` gains `title: string | null`.

- [ ] **Step 1: Write the failing e2e tests** in a new `test.describe("The idea's title")` in `ideas.spec.ts`:
  - "a new idea focuses the title; typing a title alone creates the idea" (the URL moves to `/ideas/<id>`, the tab title is `"<title> · Purl"`, the row on Home shows it).
  - "Enter in the title moves to the text" (focus lands in `[contenteditable]` at its start; the title has no newline).
  - "Backspace at the text's start goes back to the title's end."
  - "pasting lines into the title joins them": pasting `"a\nb"` gives `"a b"`; a 200-character paste keeps 120.
  - "clearing the title shows New idea": placeholder `"New idea"` visible, reload shows the empty field and Home says "New idea".
  - "a migrated idea opens with its title in the field and the body below" (seed `title: "Trip"`, content without it).
- [ ] **Step 2: Run** `pnpm test:e2e e2e/ideas.spec.ts --project=chromium -g "title"`. Expected: FAIL.
- [ ] **Step 3: Implement.** The field: `textarea`, `rows={1}`, `field-sizing: content` with a `scrollHeight` fallback for WebKit, `text-2xl font-semibold tracking-tight`, `dir="auto"`, `placeholder="New idea"`, `maxLength={120}`, `aria-label="Title"`, `enterKeyHint="next"`, no border or ring (`outline-hidden`, the caret is the focus cue, as in the editor). Newlines from input or paste become spaces. ArrowDown at its end or on its last line, and Enter, call `onExit` (the page calls `editor.current.focusStart()`). `onFocus` takes a held keyboard. A new idea autofocuses the title instead of the editor (the editor's `autofocus` becomes false). The page keeps `title` in state beside `latest`, schedules `{ title, content }` on either change, and sets `document.title` / the `sr-only` heading from it on each change. The return refresh adopts the server's title with its content.
- [ ] **Step 4: Run** `pnpm test:e2e e2e/ideas.spec.ts e2e/idea-media.spec.ts e2e/new-idea-fan.spec.ts` (Chromium and WebKit). Expected: PASS, existing tests included (update any that typed a first line expecting it to become the title: they now type into the title field).
- [ ] **Step 5: Commit** `feat(ideas): a title field above the idea's text`.

### Task 7: Docs and the whole check

**Files:**
- Modify: `CLAUDE.md` (Ideas section: the title field, covers, "New idea", the migration note), `public/llms.txt` only if it mentions idea titles.

- [ ] **Step 1:** Update CLAUDE.md's Ideas paragraphs to describe: `Idea.title` typed and stored as is; the cover columns and their rule; the feed card and row; `PATCH` partial semantics and broadcasts; the title field's keys; the migration.
- [ ] **Step 2: Run** `pnpm lint && pnpm typecheck && pnpm test`. Expected: 0 errors, all pass.
- [ ] **Step 3: Run** `pnpm test:e2e e2e/ideas.spec.ts e2e/ideas-feed.spec.ts e2e/idea-media.spec.ts e2e/new-idea-fan.spec.ts`. Expected: all pass in Chromium and WebKit.
- [ ] **Step 4: Check** the page at 390px and 1440px on the local app: no layout shift when the title field and the text load (the skeleton's first line matches the title's height).
- [ ] **Step 5: Commit** `docs: idea titles and covers`. The PR body states: the migration rewrites stored idea documents with `UPDATE`, which the release's destructive-migration check doesn't catch, so back up production before releasing.
