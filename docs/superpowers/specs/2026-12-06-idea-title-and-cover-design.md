# Idea title field and card covers

Date: 2026-12-06. Status: approved approaches, design for review.

## Intent

Ideas should work like Notion pages:

- **A title of its own.** Every idea gets an optional title, typed in a field above the text. Empty, it shows "New idea" as its placeholder, and "New idea" is also what the feed, search results, the header, MCP and the browser tab call it.
- **A card that shows what the idea is.** An idea that starts with an image shows that image on its card. Any other idea shows a preview of its text, with the title at the foot, as in Notion's gallery.

Why: ideas now hold files and richer text, and the card (title, then a snippet) no longer represents them. Today the title is just the first line of the text, so there's no clean way to have a title separate from the body.

## Goals

- An optional, plain-text title field above the editor, with "New idea" as its placeholder.
- When the title is empty, "New idea" stands in everywhere a title is shown.
- Existing ideas keep the titles they show today, and their text doesn't read twice: their first line moves into the title.
- Grid card: the cover image (image-first ideas) or a text preview on top, the title at the foot.
- List row: the cover in the icon slot as a small rounded square, like image pearls; the lightbulb otherwise.

## Non-goals

- Rendered "preview images" (a picture of the note). The text preview is real text.
- Rich text in titles (bold, links, mentions). The title is plain text.
- Covers from videos, audio or anything after the first block.
- Changes to links, shared folders, v1, or the landing demo. Ideas stay out of all of them.

## Anti-goals

- Old ideas suddenly reading "New idea" in the feed.
- An idea's first line showing twice (as the title and again as the body's first line).
- Losing content in the move: a first line that carries mentions, links or other structure is never deleted.
- A heavier Home: the feed must not start loading every idea's whole document.

## Constraints

- Migrations run at release, before the deploy, and must be additive or safe for the previous deploy. The data move rewrites stored documents, so production is backed up first (the release's `allow_destructive_migrations` check doesn't catch `UPDATE`; say so in the PR).
- Ideas are behind `IDEAS_USER_IDS`; everything here is invisible to other users.
- Dates in APIs are epoch milliseconds where the API already uses them; don't change existing shapes beyond the new fields.

## Approaches

**Title field**

1. **A plain field above the editor (picked).** Stored in the existing `Idea.title` column, which stops being derived from the text. The document stays as it is; moving between the title and the text is a few key handlers.
2. A title block inside the Tiptap document. Shares undo and selection with the text, but every stored document, the document rules, the Markdown and MCP output would need the new block. Rejected: more change, little gain.

**Card cover**

1. **Save the cover with the idea (picked).** Each save records the first block's image (address and size) in new columns, the way the plain text is already recorded for the feed.
2. Work it out in the feed. The feed would load every idea's full document (up to 256 KB) to read its first block. Rejected: makes Home heavier for every idea.

**Existing ideas' first line** (picked: A)

- A. Move it: a one-time update lifts each idea's first line into the title and removes it from the text.
- B. Leave the text alone: old ideas start untitled, "New idea" everywhere. Rejected (anti-goal).
- C. Keep a first-line fallback for untitled ideas. Rejected: "empty means New idea" would only hold for new ideas.

## Design

### Data

- `Idea.title` (existing, nullable): now the title the user typed, trimmed, at most `MAX_IDEA_TITLE_LENGTH` (120) characters, `null` when empty. It's no longer derived from the content.
- `Idea.text` and the snippet: the plain text of the body only. The snippet now starts at the body's first line (it no longer skips a line for the title).
- New, nullable, additive: `Idea.coverUrl` (http(s) URL), `coverWidth`, `coverHeight` (positive integers or null). Written on every create and update from the document: the first block that isn't an empty paragraph, when it's an `image` with an http(s) `src` (its `width`/`height` through the same forgiving parse as `mediaSize`); null otherwise. Builder's call whether a YouTube first block gives its video's thumbnail; default no.
- `FeedItem` idea (`IdeaItem`) gains `cover: { url, width, height } | null`.

### The one-time move (migration, after the columns)

For each idea, look at the first block that isn't an empty paragraph:

- If it's a `paragraph` or `heading` whose content is only text nodes with no `link` marks, and its collapsed text is non-empty and at most 120 characters: set `title` to that text, remove that block (and any empty paragraphs before it) from `content`, recompute `text`.
- Otherwise (a list, a mention, a link, an image, a line over 120 characters, an empty idea): leave the content as it is. `title` keeps its current derived value, so the feed shows what it shows today. Such an idea may read its first line twice; acceptable and rare.
- Then backfill `coverUrl`/`coverWidth`/`coverHeight` from the (possibly updated) first block.
- `updatedAt` is not touched (the feed's order and "edited" times stay).

SQL in a Prisma migration (`jsonb`), checked against the local database with seeded ideas of each shape before release. Back up production first.

### Editor page

- A title field (`IdeaTitleField`) above the editor in the same column: an auto-growing `textarea` (one logical line; wraps), `text-2xl font-semibold` in the heading's tracking, `dir="auto"`, placeholder "New idea", `maxLength` 120, `aria-label="Title"`.
  - Enter (and a pasted newline) never adds a line: Enter moves the caret to the start of the text; pasted newlines become spaces.
  - ArrowDown on its last line, or at its end, moves into the text's start.
  - In the text: Backspace with the caret at the very start (empty selection) and ArrowUp on the first line move to the title's end.
- A new idea focuses the title (the keyboard handoff from New idea lands there); an existing idea focuses nothing, as today.
- Autosave sends `title` with the content (the saver, the draft in localStorage, the refresh on return all carry it). An idea with a title and no text is not empty: it gets created.
- The page heading (browser tab, header) is the title, else "New idea".
- The format bar keeps working on the text; Hide keyboard also shows while the title is focused.

### API and MCP

- `POST /api/ideas` and `PATCH /api/ideas/[id]` accept `title` (string or null; trimmed, empty is null, over 120 characters is 400).
- `list_ideas`, `get_idea`, the `purl://ideas/{id}` resource: the title as stored, "New idea" in Markdown when null (was "Untitled idea").
- Search (the feed's `q`, the omnibox Add section) matches the title and the text, as before.

### Feed

- Grid card (`IdeaCard`): with a cover, the image on top (its ratio from the stored size through `cardAspectRatio`'s clamp, `16 / 10` unknown; a failed image falls back to the text preview), then the title (two lines) and "Idea · edited 2h ago". Without one, the text preview on top (the snippet, up to six lines, muted), then the title and the foot. No text and no cover: the title and the foot only. Checkbox, menu, folder badge and selection stay where they are today.
- List row (`IdeaItem`): the cover in the icon slot as a rounded square (as `LinkIcon` `cover` does for image pearls), else the lightbulb; the title, else "New idea".
- "Untitled idea" becomes "New idea" everywhere (`ideaHeading`).

## Calls made after the builder check (correct any)

- **Partial updates.** `PATCH /api/ideas/[id]`: `title` omitted = unchanged, `null` or empty = cleared. `content` omitted = unchanged. So a client sending only `content` (MCP, an old tab) never wipes a title. The saver always sends both.
- **Broadcasts.** An update broadcasts when the title, the folder or the cover changes. A body-only autosave still doesn't.
- **Drafts.** The localStorage draft gains `title`. An old draft (no `title`) keeps its content and takes the server's title: no text is lost, though a migrated idea with an unsaved old draft may show its first line twice. The refresh on return takes the server's title and content only with nothing unsaved, as now.
- **Release window.** While the previous deploy still serves, its saves derive `title` from the content again, so an idea edited in that minute could get its body's first line as its title. Accepted: Ideas is on for test users only. Release when nobody is editing ideas. The migration runs once (Prisma), and only rewrites rows whose first block qualifies.
- **Search.** Matches the title and the body text, as before; a moved first line is found through the title.
- **Cover source.** Any http(s) `src` the document rules already allow, drawn through `safeRemoteImgSrc`. Recomputed on every save, so removing or replacing the first image clears or changes the cover. `IdeaFile` detaching doesn't touch it.
- **Title-only ideas.** A title alone makes an idea non-empty (`isEmptyIdea` checks the title too). It counts toward `MAX_IDEAS`; the create's `clientId` dedupe is unchanged.
- **Markdown (MCP).** Starts with `# <title>` (or `# New idea`), then the body, since the title is no longer in the content.

## Left to the builder

- Exact card spacing and the preview's line count on phones.
- Whether the title field animates anything (default: nothing).
- The migration's SQL shape, as long as it follows the rules above and is verified locally.
- YouTube covers (default: none).
