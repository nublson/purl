# Purl Ideas (test version) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ideas: rich-text pages, written on the phone, that mention links and folders and that an agent reads through Purl's MCP server with every mention resolved. On for allow-listed accounts only, for a two-week self-test.

**Architecture:** A new `Idea` model stores the Tiptap document as JSON. It also stores a derived title and plain text, used for the list, the snippet and search. Mentions live inside the document as `purlMention` nodes `{ kind, id, label, url }`, and are resolved when the idea is read: in the app, to draw the chips live; over MCP, to write the References section. The app talks to session-only routes under `/api/ideas`. There is no public REST API. The MCP server registers the idea tools and the idea resource per request, only when the caller's account is allow-listed. The editor is a lazily loaded Tiptap v3 client component with debounced autosave, and it keeps a copy in `localStorage` until the server confirms.

**Tech Stack:** Next.js 16.4 App Router, Prisma 7 / Postgres, Better Auth, `mcp-handler` 1.1 + `@modelcontextprotocol/sdk`, Tiptap 3.35 (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-list`, `@tiptap/extension-mention`, `@tiptap/extensions`), Vitest, Playwright.

**Spec:** Notion, "Purl Ideas: smallest real version (design)": https://app.notion.com/p/428b17268ab381c89330d4d499e85b60. The executor reads it before starting.

## Global Constraints

- Branch `feature/ideas` from `develop`. Make small commits per task. Open a PR only when Nubelson asks (AGENTS.md: each PR costs a paid review).
- The Next.js in this repo has breaking changes. Read `node_modules/next/dist/docs/` before writing routes or pages.
- Server modules start with `import "server-only"`. Code shared with the client goes in a `*-shared.ts` sibling. Context files export only the context and its Provider. Consumer hooks go in `src/hooks/use-*.ts`.
- Use the existing wrappers: `alert-dialog-wrapper` for the delete confirm, `dropdown-wrapper` for the idea menu.
- Icons come from `reicon-react` (named imports only). Never use `lucide-react`.
- Make no new outbound fetches. Pasted URLs go through `POST /api/links`, which uses `safeFetch`.
- Existing limits apply unchanged: `MAX_SAVED_LINKS`, `MAX_PASTED_URLS`, upload size and storage.
- New limits go in `src/lib/limits.ts`:
  - `MAX_IDEAS = 500`
  - `MAX_IDEA_CONTENT_BYTES = 256 * 1024` (UTF-8 bytes of `JSON.stringify(content)`)
  - `MAX_IDEA_TITLE_LENGTH = 120`
  - `MAX_IDEA_SNIPPET_LENGTH = 160`
- Times in `/api/ideas` responses are epoch milliseconds (numbers).
- Allowed formatting:
  - Paragraphs, headings (levels 1–3), bullet lists, numbered lists, task lists, hard breaks.
  - Marks: bold, italic and link. The link mark exists only for a failed paste's fallback text.
  - Mentions.
  - Nothing else: no code, code block, blockquote, strike, underline or horizontal rule.
- Markdown typing shortcuts come from Tiptap's input rules: `#`, `-`, `1.`, `[]`, `**`, `_`. There is no toolbar.
- Access switch: the env var `IDEAS_USER_IDS` holds comma-separated user ids. `*` means everyone and is for `.env.e2e` only. When it's unset, nobody gets Ideas.
- When the switch is off, a user sees no Ideas entry. `/ideas*` pages answer `notFound()`, `/api/ideas*` answers 404, and MCP neither lists nor serves idea tools or resources.
- Save-only tokens (`links:save`) never reach ideas. `verifyToken` already refuses them for all of MCP, so add no new code path for them.
- Copy: "New idea", "Ideas", "Untitled idea", "Delete idea", "Removed" (on a dead chip), "Couldn't save. Your text is kept on this device." (save failure toast).
- Do not change the MCP registry listing (`server.json`) or the `/docs/mcp` page.
- Medication logic: not applicable here.

## Review Focus

1. **The connection drops before the first save of a new idea.** Expected: reopening "New idea" on the same device restores the text. The `new` draft key and `pickInitialContent` are tested in Task 7.
2. **An existing idea is emptied.** Expected: it is kept, titled "Untitled idea" (only a never-saved idea is discarded). Server test in Task 3: `updateIdea` accepts an empty document and the title becomes `null`.
3. **A mention points at a link or folder deleted later, or at a link in another account (a forged id).** Expected: the chip shows "Removed", and the agent sees it listed as removed, never another user's data. Task 3: `resolveIdeaMentions` filters by `userId`. Task 5 renders the removed entries.
4. **An autosave fires while a pasted URL is still saving (a pending chip, `id: null`).** Expected: the save succeeds, and the agent sees the bare URL as a normal link. Tests in Task 2 (validation accepts `id: null` with a `url`) and Task 5 (renders `<url>`).
5. **Two devices edit the same idea.** Expected: the last save wins, with no error. When you come back to the tab, the idea refreshes only if it has no unsaved local edits. Test in Task 7 (`shouldAdoptServer`).

---

## File Structure

| File | Responsibility |
|---|---|
| `prisma/schema.prisma`, `prisma/migrations/20261203120000_ideas/` | `Idea` model |
| `src/lib/limits.ts` | idea limits |
| `src/lib/ideas-access.ts` | `ideasEnabledFor(userId)` (server-only, reads env) |
| `src/lib/ideas-shared.ts` | pure doc helpers: types, validation, title, plain text, snippet, mentions |
| `src/lib/ideas.ts` | server CRUD, mention resolution, title search |
| `src/lib/idea-markdown.ts` | pure Markdown rendering for agents |
| `src/app/api/ideas/route.ts`, `src/app/api/ideas/[id]/route.ts` | session routes |
| `src/lib/mcp-ideas.ts` | `registerIdeaTools`, `registerIdeaResources` |
| `src/lib/mcp-request-auth.ts` | per-request `AuthInfo` via `AsyncLocalStorage` |
| `src/app/api/[transport]/route.ts` | registers idea tools per request |
| `src/lib/idea-draft.ts` | local draft store and the choice rules (client) |
| `src/hooks/use-idea-autosave.ts` | debounced save queue, flush on hide |
| `src/components/ideas/idea-editor.tsx` | Tiptap editor (dynamically imported) |
| `src/components/ideas/idea-extensions.ts` | extension list, `PurlMention` node |
| `src/components/ideas/mention-chip.tsx` | chip node view |
| `src/components/ideas/mention-popup.tsx` | `@` suggestion list |
| `src/components/ideas/idea-paste.ts` | paste and drop handling: URLs and files into chips |
| `src/components/ideas/ideas-list.tsx`, `idea-row-menu.tsx` | list page UI |
| `src/app/(private)/(app)/ideas/page.tsx`, `ideas/new/page.tsx`, `ideas/[id]/page.tsx` | routes |
| `src/components/folder-select-dropdown.tsx` | "Ideas" row and label |
| `src/contexts/current-user-context.tsx`, `(app)/layout.tsx` | `ideasEnabled` flag |
| `public/manifest.json` | "New idea" shortcut |
| `e2e/ideas.spec.ts` | end to end |
| `CLAUDE.md`, `.env.example` | docs |

---

### Task 1: Model, limits and the access switch

**Files:**
- Modify: `prisma/schema.prisma` (add `Idea`, add `ideas Idea[]` to `User`)
- Create: `prisma/migrations/20261203120000_ideas/migration.sql`
- Modify: `src/lib/limits.ts`
- Create: `src/lib/ideas-access.ts`, `src/lib/ideas-access.test.ts`
- Modify: `.env.example` (document `IDEAS_USER_IDS`; add `IDEAS_USER_IDS=*` to the e2e template)

**Interfaces:**
- Produces:
  - The Prisma model `Idea { id String @id @default(cuid()); userId String; user User @relation(onDelete: Cascade); title String?; text String @default(""); content Json; createdAt DateTime @default(now()); updatedAt DateTime @updatedAt; @@index([userId, updatedAt]); @@map("ideas") }`.
  - `title` is null when the first line is empty (shown as "Untitled idea").
  - `text` is the plain text, used for search and the snippet.
  - `ideasEnabledFor(userId: string): boolean`.
  - The limit constants listed in Global Constraints.

- [ ] **Step 1: Write the failing test** `ideas-access.test.ts`:
  - `IDEAS_USER_IDS` unset → `ideasEnabledFor("u1") === false`.
  - `"u1, u2"` → true for `u2`, false for `u3`.
  - `"*"` → true for any id.
  - `""` → false.
  - Use `vi.stubEnv`.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/ideas-access.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `ideasEnabledFor`. Read `process.env.IDEAS_USER_IDS` on each call, not at module load, so tests can stub it. Split on `,` and trim.
- [ ] **Step 4:** Add the model and the limits. Run `pnpm prisma migrate dev --name ideas --create-only`, then rename the folder to `20261203120000_ideas`. Check that the SQL is additive only: a `CREATE TABLE`, an index and a foreign key with `ON DELETE CASCADE`. Apply it with `pnpm prisma migrate dev`.
- [ ] **Step 5:** Run `pnpm vitest run src/lib/ideas-access.test.ts && pnpm typecheck`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(ideas): add Idea model, limits and access switch`.

### Task 2: Document helpers (pure)

**Files:**
- Create: `src/lib/ideas-shared.ts`, `src/lib/ideas-shared.test.ts`

**Interfaces:**
- Produces:
  - `type IdeaDoc = { type: "doc"; content?: IdeaNode[] }`.
  - `type IdeaNode = { type: string; attrs?: Record<string, unknown>; content?: IdeaNode[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] }`.
  - `type MentionAttrs = { kind: "link" | "folder"; id: string | null; label: string; url: string | null }`.
  - `MENTION_NODE = "purlMention"`.
  - `parseIdeaDoc(value: unknown): IdeaDoc | null`:
    - Returns null for an unknown node or mark type.
    - Returns null for a heading level outside 1–3.
    - Returns null for a mention whose `kind` is not `link` or `folder`.
    - Returns null for a mention with `id: null` and no http(s) `url`.
    - Returns null for a link mark whose `href` is not http(s).
    - Returns null for nesting deeper than 20.
  - `ideaPlainText(doc): string`: blocks joined by `\n`; a mention reads as its `label`; a task item reads as its text.
  - `ideaTitle(doc): string | null`: the first non-empty line of the plain text, whitespace collapsed, cut to `MAX_IDEA_TITLE_LENGTH` with "…"; null when nothing has been typed.
  - `ideaSnippet(doc): string`: the plain text after the title line, whitespace collapsed, cut to `MAX_IDEA_SNIPPET_LENGTH` with "…".
  - `isEmptyIdea(doc): boolean`: no text and no mentions.
  - `ideaMentions(doc): MentionAttrs[]`: in document order, deduplicated by `kind:id`. A pending mention (`id: null`) is excluded.
  - `ideaContentBytes(doc): number`.
  - `IdeaSummary = { id: string; title: string | null; snippet: string; updatedAt: number }`.
  - `IdeaDetail = IdeaSummary & { content: IdeaDoc; createdAt: number }`.
  - `MentionLink = { id: string; title: string; url: string; favicon: string; contentType: ContentType; upload: boolean }`.

- [ ] **Step 1: Write failing tests** in `ideas-shared.test.ts`:
  - `parseIdeaDoc` accepts a doc that has every allowed node and mark.
  - It rejects `{type:"codeBlock"}` and `{type:"blockquote"}`.
  - It rejects a mark `strike`, a heading `level: 4`, and a link mark with `href: "javascript:alert(1)"`.
  - It accepts a mention `{kind:"link", id:null, label:"https://a.com", url:"https://a.com"}`.
  - It rejects the same mention with `url: null`.
  - `ideaTitle` of a doc whose first paragraph is `"Let's look at "` plus a mention labelled `Design engineering` is `"Let's look at Design engineering"`.
  - `ideaTitle` of an empty doc is `null`.
  - `ideaTitle` of a 200-character first line is 120 characters long and ends with `"…"`.
  - `ideaSnippet` skips the title line.
  - `isEmptyIdea` is true for `{type:"doc",content:[{type:"paragraph"}]}` and false for a doc that holds only a mention.
  - `ideaMentions` dedupes two mentions of the same folder and keeps document order.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/ideas-shared.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the helpers. The allowed node set:
  - `doc`, `paragraph`, `heading`, `bulletList`, `orderedList`, `listItem`, `taskList`, `taskItem` (`attrs.checked` boolean), `text`, `hardBreak`, `purlMention`.

  The allowed marks: `bold`, `italic`, `link`. Ignore unknown attrs on allowed nodes, since Tiptap adds some; don't reject them.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): document helpers`.

### Task 3: Server CRUD, mention resolution, search

**Files:**
- Create: `src/lib/ideas.ts`, `src/lib/ideas.test.ts` (mock `@/lib/prisma` the way `folders.test.ts` does)

**Interfaces:**
- Consumes: everything from Task 2, plus the limits from Task 1.
- Produces:
  - `class IdeaContentError extends Error { code: "INVALID_CONTENT" | "TOO_LARGE" | "EMPTY_IDEA" }`.
  - `class IdeaLimitError extends LimitError`. `LimitError` comes from `@/lib/entitlements`; widen its `feature` union to `"SAVE_LIMIT" | "STORAGE_LIMIT" | "IDEAS_LIMIT"`. Use `feature: "IDEAS_LIMIT"` and the message "You've reached 500 ideas. Delete some to start new ones."
  - `class IdeaNotFoundError extends Error`.
  - `listIdeas(userId): Promise<IdeaSummary[]>`: ordered by `updatedAt desc`, at most `MAX_IDEAS`. It selects `content` to build the snippet.
  - `getIdea(userId, id): Promise<IdeaDetail | null>`.
  - `createIdea(userId, content: unknown): Promise<IdeaDetail>`:
    - Runs `parseIdeaDoc`, the size check and `isEmptyIdea`, which throws `EMPTY_IDEA`.
    - Checks the count against `MAX_IDEAS` inside a transaction holding a per-user advisory lock. Reuse the lock pattern `createFolder` uses, with its own key namespace.
  - `updateIdea(userId, id, content: unknown): Promise<IdeaDetail>`: the same validation, but an empty document is allowed and `title` becomes null. Last write wins: there is no version check.
  - `deleteIdea(userId, id): Promise<void>`: throws `IdeaNotFoundError` when the idea is missing.
  - `resolveIdeaMentions(userId, doc): Promise<{ links: Map<string, Link>; folders: Map<string, FolderSummary> }>`:
    - `Link` is the app type from `@/utils/links`, built with `mapRowToLink`.
    - Two queries, `where: { id: { in }, userId }`, so another user's ids never resolve.
    - Folders go through the same summary mapping `listFoldersForUser` uses. Add a `getFoldersByIds(userId, ids)` helper to `src/lib/folders.ts` if none exists.
  - `findIdeas(userId, query: string): Promise<{ idea: IdeaSummary; score: number }[]>`:
    - Matching is case-insensitive.
    - Score 3: the title equals the query.
    - Score 2: the title contains every word of the query.
    - Score 1: the text contains every word.
    - Ideas that match nothing are left out.
    - Results are sorted by score desc, then `updatedAt` desc, at most 10.
    - Filtering happens in memory over `listIdeas`, which holds at most 500 ideas.

- [ ] **Step 1: Write failing tests:**
  - `createIdea` with an empty doc throws `EMPTY_IDEA`.
  - With a doc over 256 KiB it throws `TOO_LARGE`.
  - With a `codeBlock` it throws `INVALID_CONTENT`.
  - At 500 existing ideas it throws `IdeaLimitError`.
  - `updateIdea` with an empty doc saves `title: null` (Review Focus 2).
  - `updateIdea` on another user's id throws `IdeaNotFoundError`.
  - `resolveIdeaMentions` queries with `userId` in the `where`, and an id the mock doesn't return is absent from the map (Review Focus 3).
  - `findIdeas("onboarding")` ranks a title "Onboarding" above a title "New onboarding flow", which ranks above an idea that only mentions onboarding in its body.
  - Two equal-score matches are both returned.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/ideas.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Store `title: ideaTitle(doc)` and `text: ideaPlainText(doc)` on every write. Return `updatedAt` and `createdAt` as `getTime()`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): server CRUD, mentions and search`.

### Task 4: App API routes

**Files:**
- Create: `src/app/api/ideas/route.ts`, `src/app/api/ideas/route.test.ts`, `src/app/api/ideas/[id]/route.ts`, `src/app/api/ideas/[id]/route.test.ts`

**Interfaces:**
- Consumes: Task 3, `getBrowserSessionUserId`, `ideasEnabledFor`.
- Produces:
  - `GET /api/ideas` → `200 { ideas: IdeaSummary[] }`.
  - `POST /api/ideas { content }` → `201 { idea: IdeaDetail }`.
  - `GET /api/ideas/[id]` → `200 { idea: IdeaDetail, links: MentionLink[] }`. `links` holds the resolved link mentions, each `Link` picked down to `MentionLink`; folders are drawn from `FoldersProvider` on the client.
  - `PATCH /api/ideas/[id] { content }` → `200 { idea: IdeaDetail }`.
  - `DELETE /api/ideas/[id]` → `204`.
  - All responses carry `Cache-Control: no-store`.
  - Errors:
    - No session → `401 { error: "Unauthorized" }`.
    - Switch off, or a missing or foreign idea → `404 { error: "Not found" }`.
    - `IdeaContentError` → `400 { error, code }`.
    - `IdeaLimitError` → `403 { error, code: "LIMIT_REACHED", feature: "IDEAS_LIMIT" }`.
    - Bad JSON → `400 { error: "Invalid JSON body" }`.

- [ ] **Step 1: Write failing route tests**, mocking `@/lib/ideas`, `@/lib/ideas-access` and `@/lib/require-browser-session` as `src/app/api/folders/route.test.ts` does. Cover each status above. Also check that the switch-off path never calls `@/lib/ideas`.
- [ ] **Step 2:** Run `pnpm vitest run src/app/api/ideas`. Expected: FAIL.
- [ ] **Step 3:** Implement the routes. Do not add proxy rate limits: the routes are session-only and limited to the allow-list.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): app API routes`.

### Task 5: Markdown for agents (pure)

**Files:**
- Create: `src/lib/idea-markdown.ts`, `src/lib/idea-markdown.test.ts`

**Interfaces:**
- Consumes:
  - `IdeaDetail`, `IdeaDoc` and `ideaMentions` (Task 2).
  - `renderFolderResource`'s link rendering. To share it, export `renderLinks` from `src/lib/mcp-resources.ts` and leave its output unchanged.
  - `FolderSummary`, `ResourceLink`.
- Produces:
  - `type ResolvedMentions = { links: Map<string, Link>; folders: Map<string, { folder: FolderSummary; links: ResourceLink[] }> }`.
  - `renderIdeaMarkdown(idea: IdeaDetail, resolved: ResolvedMentions, now: Date): string`.
  - `ideaResourceUri(id): string` → `purl://ideas/${id}`. Also `IDEA_URI_TEMPLATE = "purl://ideas/{ideaId}"`.

Output shape (exact):

```
# <title or "Untitled idea">

_Created 2026-12-03 09:12 UTC · Last edited 2026-12-03 18:40 UTC_

<body as Markdown>

## References

- [Design engineering](purl://folders/<id>) · folder · <description>
  <the folder's links as renderLinks renders them, indented two spaces>
- [nublson.com](https://nublson.com) · Web · <description cut to 200>
- [photo](https://…blob…) · Image · uploaded file
- ~~Old link~~ · removed
```

Formatting rules:
- Headings render as `#`, `##` and `###`, each shifted down one level so the idea's own `#` title stays alone at the top.
- Lists render as `-`, `1.` and `- [ ]` / `- [x]`, nested with two spaces.
- Bold renders as `**…**`, italic as `_…_`, a link mark as `[text](href)`.
- A mention renders inline as `[label](purl://folders/<id>)` for a folder and `[title](<url>)` for a link. The current name or title wins over the stored `label`.
- A removed item renders inline as `label (removed)`.
- A pending mention renders inline as `<url>`.
- An idea with no mentions omits the References section.

- [ ] **Step 1: Write failing tests** that assert exact strings:
  - The spec's example sentence with a folder mention and a link mention renders inline as `[Design engineering](purl://folders/f1)` and `[nublson.com](https://nublson.com)`.
  - The References section lists each mention once, even when it is mentioned twice.
  - A removed link reads `~~Old link~~ · removed` (Review Focus 3).
  - A pending mention renders as `<https://a.com>` (Review Focus 4).
  - A task list renders `- [x] done` and `- [ ] todo`.
  - A level-1 heading in the body renders `## …`.
  - An untitled idea renders `# Untitled idea`.
  - The `mcp-resources.test.ts` tests still pass.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/idea-markdown.test.ts src/lib/mcp-resources.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the renderer and export `renderLinks`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): markdown rendering for agents`.

### Task 6: MCP tools and resource, per account

**Files:**
- Create: `src/lib/mcp-request-auth.ts`, `src/lib/mcp-ideas.ts`, `src/lib/mcp-ideas.test.ts`
- Modify: `src/app/api/[transport]/route.ts`

**Interfaces:**
- Consumes: Tasks 3 and 5, `getUserId`, `jsonContent` and `errorContent` from `src/lib/mcp.ts`, `listLinksForResource`.
- Produces:
  - `mcpAuthStorage: AsyncLocalStorage<AuthInfo | undefined>`.
  - `currentMcpUserId(): string | null`.
  - `listIdeasTool(userId): Promise<ToolResult>` → `jsonContent({ ideas: [{ id, title, updatedAt: ISO string, snippet }] })`. ISO here matches the existing MCP tools' date style.
  - `getIdeaTool(userId, { id?: string; query?: string }): Promise<ToolResult>`:
    - With `id`, it returns the idea's Markdown as a `text` content block, or `errorContent("Idea not found")`.
    - With `query`, it runs `findIdeas`:
      - No match → `errorContent("No idea matches \"<query>\". Use list_ideas to see them all.")`.
      - Exactly one match, or a top score strictly above the second → that idea's Markdown.
      - Otherwise → `jsonContent({ candidates: [{ id, title, updatedAt }] })` with the text "Several ideas match; ask the user which one, then call get_idea with its id."
    - Neither argument → `errorContent("Pass id or query.")`.
  - `registerIdeaTools(server)` registers both tools, with descriptions saying they are read-only.
  - `registerIdeaResources(server)` registers a `ResourceTemplate(IDEA_URI_TEMPLATE)`:
    - `list` returns ideas, most recently edited first; `name` is the title or "Untitled idea" and `description` is the snippet.
    - `read` returns the Markdown, or throws `McpError(RESOURCE_NOT_FOUND)`.
  - Mentions resolve through `resolveIdeaMentions`. Each mentioned folder's links come from `listLinksForResource(userId, { folderId })`, read live.

Route change:

```ts
const handler = createMcpHandler(async (server) => {
  registerPurlTools(server);
  registerPurlResources(server);
  const userId = currentMcpUserId();
  if (userId && ideasEnabledFor(userId)) {
    registerIdeaTools(server);
    registerIdeaResources(server);
  }
}, …);
const authHandler = withMcpAuth(
  (req) => mcpAuthStorage.run(req.auth, () => handler(req)),
  verifyToken,
  { required: true },
);
```

`mcp-handler` 1.1 builds a new `McpServer` per request and awaits `initializeServer` inside the request (see `node_modules/mcp-handler/dist/index.js` near line 324), so the store is set when the callback runs. Step 1 proves this.

- [ ] **Step 1: Write failing tests** in `mcp-ideas.test.ts`:
  - Call the route's POST with a mocked `verifyToken` and a JSON-RPC `tools/list` body.
    - For an allow-listed user, the result includes `list_ideas` and `get_idea`.
    - For another user it includes neither.
    - In both cases it still includes `save_link`.
  - `resources/templates/list` includes `purl://ideas/{ideaId}` only for the allow-listed user.
  - `getIdeaTool` with two equal-score matches returns `candidates`.
  - With one clear winner it returns Markdown that starts with `# `.
  - With no argument it returns the error.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/mcp-ideas.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the module and change the route.
- [ ] **Step 4:** Run `pnpm vitest run src/lib/mcp-ideas.test.ts src/lib/mcp.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): read-only MCP tools and resources`.

### Task 7: Local draft and autosave

**Files:**
- Create: `src/lib/idea-draft.ts`, `src/lib/idea-draft.test.ts`, `src/hooks/use-idea-autosave.ts`

**Interfaces:**
- Produces:
  - `type IdeaDraft = { content: IdeaDoc; editedAt: number }`.
  - `draftKey(ideaId: string | "new"): string` → `purl:idea-draft:<id>`.
  - `readDraft(key)`, `writeDraft(key, draft)`, `clearDraft(key)`. They never throw: storage failures are ignored.
  - `pickInitialContent(server: { content: IdeaDoc; updatedAt: number } | null, draft: IdeaDraft | null): { content: IdeaDoc; fromDraft: boolean }`. It takes the draft when there is no server copy, or when `draft.editedAt > server.updatedAt`.
  - `shouldAdoptServer(server: { updatedAt: number }, lastKnownUpdatedAt: number, hasUnsavedEdits: boolean): boolean`.
  - `useIdeaAutosave({ ideaId: string | null; onCreated(id: string): void }) → { schedule(content: IdeaDoc): void; flush(): Promise<void>; status: "idle" | "saving" | "error" }`:
    - Debounce of 800 ms. One request in flight at a time; only the latest content is sent next.
    - The draft is written on every `schedule`.
    - With `ideaId === null`, the first non-empty save POSTs and then calls `onCreated`. After that it PATCHes. The `new` draft moves to the id key.
    - The draft is cleared only once the server's answer is for the latest scheduled content.
    - On `visibilitychange` to hidden and on `pagehide`, it flushes with `fetch(…, { keepalive: true })`.
    - On failure, status becomes `error` and the save toast shows once per failure streak. The draft stays.

- [ ] **Step 1: Write failing tests** for `pickInitialContent`:
  - Server only.
  - Draft only, for a new idea (Review Focus 1).
  - A draft newer than the server copy wins.
  - A draft older than the server copy loses.

  And for `shouldAdoptServer`:
  - `(2000, 1000, false)` → true.
  - `(2000, 1000, true)` → false (Review Focus 5).
  - `(1000, 1000, false)` → false.

  And `readDraft` returns null on malformed JSON.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/idea-draft.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `idea-draft.ts`, then the hook. The hook is covered by e2e in Task 10.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): local draft and autosave`.

### Task 8: Editor, mention node and `@` popup

**Files:**
- Modify: `package.json`. Run `pnpm add @tiptap/react@^3.35 @tiptap/pm@^3.35 @tiptap/starter-kit@^3.35 @tiptap/extension-list@^3.35 @tiptap/extension-mention@^3.35 @tiptap/extensions@^3.35`.
- Create: `src/components/ideas/idea-extensions.ts`, `mention-chip.tsx`, `mention-popup.tsx`, `idea-editor.tsx`

**Interfaces:**
- Consumes: Task 2 types, `useFolders()`, `GET /api/links/search?q=&limit=8`, `MentionLink` from Task 4.
- Produces:
  - `ideaExtensions(opts: { suggestion: Omit<SuggestionOptions, "editor">; paste: { userId: string; uploadsEnabled: boolean } }): Extensions`:
    - `paste` is used from Task 9 on.
    - `StarterKit.configure({ code: false, codeBlock: false, blockquote: false, strike: false, underline: false, horizontalRule: false, heading: { levels: [1, 2, 3] }, link: { autolink: false, openOnClick: true, protocols: ["http", "https"] } })`.
    - `TaskList`, `TaskItem.configure({ nested: true })` from `@tiptap/extension-list`.
    - `Placeholder` from `@tiptap/extensions`, with "Write an idea…".
    - `PurlMention`.
  - `PurlMention = Mention.extend({ name: "purlMention", addAttributes: kind/id/label/url, addNodeView: ReactNodeViewRenderer(MentionChip) })`.
  - `<IdeaEditor initialContent: IdeaDoc, links: MentionLink[], onChange(doc: IdeaDoc): void, autofocus: boolean />`:
    - Default export, loaded with `next/dynamic` with `ssr: false` (CLAUDE.md's first-load bundle rule).
    - `useEditor({ immediatelyRender: false, autofocus: autofocus ? "end" : false })`.
  - `MentionChip` draws:
    - A folder: its emoji and current name from `useFolders()` by id. A folder chip tap goes to `/folders/<slug>`.
    - A link: favicon and title from the `links` prop, or from a link fetched once with `GET /api/links/<id>` when the chip is new.
      - A link chip tap opens the URL in a new tab.
      - An image or video upload opens `/home?pearl=<id>` (the viewer's deep link).
    - Pending (`id: null`): a spinner and the URL.
    - Removed (the id has no match): "Removed", muted, no tap.

    A chip is an inline, non-editable button. It has no hover card.
  - `MentionPopup`:
    - Triggered by `@`.
    - Folders whose name contains the query come first, then links from the search endpoint, at most 5 + 8.
    - An empty query shows the first 5 folders in menu order, then 5 recent links (the same endpoint with `q=`).
    - ↑, ↓, Enter and Esc work. Choosing an item inserts the chip followed by a space.

- [ ] **Step 1:** Add the packages. Run `pnpm typecheck`. Expected: PASS.
- [ ] **Step 2:** Implement the extensions, chip, popup and editor. Style with existing tokens only:
  - Body `text-base leading-7`.
  - Headings use the `typography.tsx` sizes.
  - Chips `bg-muted rounded px-1`.
  - The popup reuses the popover surface classes (`bg-popover ring-1 ring-foreground/10 rounded-lg`).

  Respect reduced motion. Calm: no toolbar.
- [ ] **Step 3:** Run `pnpm lint && pnpm typecheck`. Expected: PASS. Behaviour is covered by e2e in Task 10.
- [ ] **Step 4:** Commit `feat(ideas): editor with mentions`.

### Task 9: Paste and drop into an idea

**Files:**
- Create: `src/components/ideas/idea-paste.ts`
- Modify: `src/components/ideas/idea-extensions.ts` (wire `editorProps.handlePaste` / `handleDrop`)

**Interfaces:**
- Consumes:
  - `parsePastedUrls` (`src/lib/pasted-urls.ts`).
  - `saveLink(url, { quiet: true })` (`src/lib/save-link.ts`).
  - `uploadFiles(files, handlers)` (`src/lib/save-uploads.ts`).
  - `useCurrentUser().user.id`.
  - `useCurrentUser().uploadsEnabled`.
- Produces: `handleIdeaPaste(editor, event, ctx): boolean` and `handleIdeaDrop(editor, event, ctx): boolean`, where `ctx = { userId: string; uploadsEnabled: boolean }`.
  - **Text with one or more URLs** (only when the text holds nothing but URLs, as `parsePastedUrls` decides):
    - Insert one pending chip per URL at the cursor, separated by spaces. More than `MAX_PASTED_URLS` URLs inserts nothing and toasts like the page paste.
    - Save them one at a time with `saveLink`. On `{ id }`, set the chip's `id`, and set `label` from `GET /api/links/<id>`.
    - On an error, replace the chip with the URL as text carrying a link mark, and toast once at the end with the count that failed.
    - The save limit stops the rest, which fall back to text.
  - **Text that mixes prose and URLs:** leave it to Tiptap's default paste. No auto-saving.
  - **Files** (paste or drop):
    - Insert a pending chip labelled with the file name, `url: null`. Allow `id: null` with `url: null` only for the client's transient state, and strip such chips before each save (`ideaDocForSave`, added to `ideas-shared.ts` with a test).
    - Call `uploadFiles` with `onDone` setting the chip's `id` and `label`, and `onError` removing the chip and toasting.
    - With uploads off: toast `UPLOADS_UNAVAILABLE_MESSAGE` and insert nothing.
  - Saves land on Home: no `folderId`.

- [ ] **Step 1: Write a failing test** in `src/lib/ideas-shared.test.ts`. `ideaDocForSave` removes a mention with `id: null, url: null` and keeps one with a `url`.
- [ ] **Step 2:** Run it. Expected: FAIL. Implement `ideaDocForSave` and run again. Expected: PASS.
- [ ] **Step 3:** Implement `idea-paste.ts` and wire it in. The autosave from Task 7 sends `ideaDocForSave(doc)`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ideas): paste links and files as mentions`.

### Task 10: Pages, navigation, manifest shortcut, e2e, docs

**Files:**
- Create:
  - `src/app/(private)/(app)/ideas/page.tsx` (server: `notFound()` unless `ideasEnabledFor`; renders `IdeasList` with `listIdeas`)
  - `ideas/new/page.tsx` (client editor with `ideaId=null`)
  - `ideas/[id]/page.tsx` (server: `getIdea` and resolved `links`, or `notFound()`)
  - `src/components/ideas/ideas-list.tsx`, `idea-row-menu.tsx`, `idea-page.tsx` (client shell: editor, autosave, draft choice, refresh on return)
  - `e2e/ideas.spec.ts`
- Modify:
  - `src/contexts/current-user-context.tsx`: `ideasEnabled: boolean`, default false.
  - `src/app/(private)/(app)/layout.tsx`: pass `ideasEnabled={ideasEnabledFor(user.id)}`.
  - `src/components/folder-select-dropdown.tsx`: an "Ideas" row under Home, a link to `/ideas`, when `ideasEnabled`. The trigger label reads "Ideas" when `pathname.startsWith("/ideas")`.
  - `public/manifest.json`: add `"shortcuts": [{ "name": "New idea", "short_name": "New idea", "url": "/ideas/new", "icons": [{ "src": "/icons/icon-192.png", "sizes": "192x192" }] }]`.
  - `CLAUDE.md`: a short "Ideas (test)" bullet under Folders. It names the switch, the routes, the MCP tools and resource, and the files.

**Interfaces:**
- Consumes: Tasks 3, 4, 7, 8 and 9.
- Behaviour:
  - **List:**
    - Rows show the title (or "Untitled idea") and a relative "Edited 2h ago", most recently edited first.
    - A "New idea" button at the top is a link to `/ideas/new`.
    - The row menu holds "Delete idea", which opens the alert dialog, then `DELETE`, then the row leaves.
    - Deleting never touches links or folders.
    - An empty state reads "No ideas yet." with the New idea button.
  - **New:**
    - The editor is focused with the keyboard up: autofocus at mount, with no dialog.
    - Nothing is POSTed until the doc is non-empty.
    - After creation, `history.replaceState` changes the URL to `/ideas/<id>` without a remount.
    - Leaving with an empty doc saves nothing and clears the `new` draft.
  - **Open:** `pickInitialContent(server, readDraft(draftKey(id)))`. When the draft wins, schedule a save at once.
  - **Refresh on return:** on `visibilitychange` to visible after `RETURN_REFRESH_AFTER_MS` (30 s) hidden. The constant is local to `src/components/home-shell.tsx:102`; move it to `src/lib/return-refresh.ts` and import it in both places:
    - The list refetches.
    - An open idea GETs and runs `setContent` when `shouldAdoptServer` is true.
  - **Header:** keep the existing header. Hide `FolderSharePopover` and `HeaderAddMenu` on `/ideas*`: they act on folders and Home.

- [ ] **Step 1: Write the failing e2e** `e2e/ideas.spec.ts`. It needs `IDEAS_USER_IDS=*` in `.env.e2e`; skip with a clear message when Ideas is off. Use `seed.folder` and `seed.link`.
  - "New idea" from `/ideas`: typing `Plan the onboarding` and waiting for the URL to match `/ideas/<id>` → the list shows the title.
  - `# ` at line start makes an `h1`; `- [ ] ` makes a task checkbox.
  - `@Des` lists the seeded folder "Design engineering"; Enter inserts a chip with its emoji and name. Renaming the folder through the API, then reloading, shows the new name.
  - Pasting `https://example.com` (needs network, like the existing save test) shows a pending chip, then a chip titled "Example Domain"; `/home` lists the link.
  - Deleting a mentioned link shows the chip as "Removed".
  - On `/ideas/new`, go offline (`context.setOffline(true)`), type `Metro thought`, wait 1 s, go back online, and open `/ideas/new` again in the same context → the editor shows `Metro thought` (Review Focus 1, draft path).
  - Leaving `/ideas/new` without typing adds no row.
  - Delete idea from the row menu removes the row and leaves the mentioned link on `/home`.
- [ ] **Step 2:** Run `pnpm test:e2e e2e/ideas.spec.ts`. Expected: FAIL, the pages don't exist yet.
- [ ] **Step 3:** Implement the pages, list, menu, navigation, flag, manifest and docs.
- [ ] **Step 4:** Run `pnpm test:e2e e2e/ideas.spec.ts && pnpm lint && pnpm typecheck && pnpm test`. Expected: all PASS.
- [ ] **Step 5:** Check by hand in the iOS Simulator's Safari, at `localhost:3000/ideas/new`:
  - The keyboard comes up.
  - The header stays on screen (`KeyboardInset`).
  - Typing `@` opens the popup above the keyboard.

  Record the outcome in the PR notes.
- [ ] **Step 6:** Commit `feat(ideas): ideas pages, navigation and PWA shortcut`.

### Release notes (no task: owner actions)

- Production needs `IDEAS_USER_IDS=<Nubelson's user id>` in Vercel Production, and the same for Preview if dev.purl.live should have it. Nubelson sets this. The migration ships through the normal release (additive).
- After deploying, check from Claude's existing connector that `list_ideas` appears without reconnecting. Clients may cache the tool list until the next session.
