# Idea Editor Drag Handle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the idea editor's block drag handle work like Notion's: single list items and to-dos move on their own, by pointer or ⌘⇧↑/↓, with a grip that reads as one and a clean drag.

**Architecture:** Keep `@tiptap/extension-drag-handle-react` (3.35.1) and turn on its `nested` option, which scores list items and to-dos as drag targets. A pure ProseMirror function moves the block at the caret for the keyboard. The rest is the handle's look, a dimmed source block and the drop line, in `idea-editor.tsx` and StarterKit's Dropcursor options.

**Tech Stack:** Tiptap v3 / ProseMirror, React, Tailwind, Vitest (node, `getSchema` + `EditorState`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-idea-drag-handle-design.md`

## Global Constraints

- Pointers that hover only: the handle stays `pointer-coarse:hidden`; touch gets nothing new.
- Keyboard: `Mod-Shift-ArrowUp` / `Mod-Shift-ArrowDown` (⌘ on Apple, Ctrl elsewhere; Tiptap's `Mod`).
- Every move (drag or keyboard) is one undoable step; content is never lost or duplicated.
- Handle fade ~150ms on `ease-out-strong`; drop line 2px in the accent (`ring`) color; dragged block dimmed.
- Icons: Reicon only (CLAUDE.md); a hand-drawn SVG is fine where Reicon has none (it has no six-dot grip).

## Review Focus

1. A list item moved by keyboard at its list's first or last position: nothing happens (no lift out of the list), and no error. → Task 1 tests.
2. A nested list item moves only among its siblings, carrying its own children. → Task 1 tests.
3. The caret stays in the moved block after a keyboard move, so a second press keeps moving it. → Task 1 tests.
4. A selected image (NodeSelection) moves with the keyboard like a paragraph. → Task 1 tests.
5. Dragging a single list item drops only that item, and undo puts it back. → Task 2 e2e.

---

### Task 1: Keyboard block move

**Files:**
- Create: `src/components/ideas/idea-block-move.ts`
- Create: `src/components/ideas/idea-block-move.test.ts`
- Modify: `src/components/ideas/idea-extensions.ts` (`IdeaShortcuts.addKeyboardShortcuts`, its doc comment)

**Interfaces:**
- Produces: `moveBlock(state: EditorState, dir: "up" | "down"): Transaction | null` — null when there's nothing to move or it's already first/last among its siblings.

The block is the innermost `listItem` or `taskItem` around the selection, else the top-level block holding it (a NodeSelection of a top-level node is that node). It swaps with its previous/next sibling in the same parent; the selection is mapped so it stays inside the moved block (a NodeSelection stays on the node).

- [ ] **Step 1: Write the failing tests** in `idea-block-move.test.ts`, building docs with the real schema (`getSchema(ideaExtensions({ suggestion: {}, paste: { userId: "u1", uploadsEnabled: true } }))`, as `idea-media.test.ts` does):
  - `moves a paragraph down past the next block`: doc `[p "A", p "B", p "C"]`, caret in A → order `B, A, C`; caret still in "A".
  - `moves a paragraph up` and `returns null at the top` / `returns null at the bottom`.
  - `moves a single list item within its list`: bulletList `[A, B, C]`, caret in B, up → `[B, A, C]`; the list is still one list.
  - `doesn't lift a list item out of its list`: caret in first item, up → `null`.
  - `moves a nested item among its siblings, with its children`: `[A [A1, A2 [A2a]], B]`, caret in A2, up → `[A [A2 [A2a], A1], B]`.
  - `moves a to-do keeping its checked state`.
  - `moves a selected image`: NodeSelection on a top-level image between two paragraphs, down → image last, still node-selected.
  - `a second move keeps moving the same block`: apply twice down from first of three → last.
  - `one undo step`: with `history()`, move then `undo` → original doc.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/components/ideas/idea-block-move.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `moveBlock`** in `idea-block-move.ts`: find the target depth from `$from` (walk up for `listItem`/`taskItem`, else depth 1; NodeSelection of a depth-0 parent uses `selection.from`), get the sibling's range, `tr.replaceWith` the two nodes' span with them swapped (or delete + insert), then `TextSelection` / `NodeSelection` at the mapped position (offset of the selection inside the block kept).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm vitest run src/components/ideas/idea-block-move.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire the shortcuts** in `IdeaShortcuts`: `"Mod-Shift-ArrowUp"` / `"Mod-Shift-ArrowDown"` → `const tr = moveBlock(state, dir); if (!tr) return true; view.dispatch(tr.scrollIntoView()); return true;` (returning true even at the edge, so the browser's select-to-start doesn't fire instead). Add them to the comment listing the shortcuts, and to the format bar tooltips only if a "Move" control exists (it doesn't: no new button).

- [ ] **Step 6: Typecheck and commit**

Run: `pnpm typecheck && pnpm vitest run src/components/ideas`
Expected: no errors, PASS.

```bash
git add src/components/ideas/idea-block-move.ts src/components/ideas/idea-block-move.test.ts src/components/ideas/idea-extensions.ts
git commit -m "feat(ideas): move the block at the caret with ⌘⇧↑ / ⌘⇧↓"
```

### Task 2: The drag handle

**Files:**
- Create: `src/components/ideas/block-grip.tsx` (six-dot grip SVG, `currentColor`, 2×3 dots)
- Modify: `src/components/ideas/idea-editor.tsx` (the `<DragHandle>` block, its classes; Dropcursor options come through `ideaExtensions`)
- Modify: `src/components/ideas/idea-extensions.ts` (`StarterKit.configure({ dropcursor: { width: 2, class: "idea-drop-cursor", color: false } })`, color from CSS)
- Modify: `src/app/globals.css` (`.idea-drop-cursor` background `var(--ring)`, rounded) if a utility can't reach it
- Test: `e2e/ideas.spec.ts` ("Writing an idea" describe)

**Interfaces:**
- Consumes: nothing from Task 1 (independent).

- [ ] **Step 1: Write the failing e2e tests** (Chromium + WebKit, desktop):
  - `a single list item drags on its own`: seed an idea with a bullet list `[One, Two, Three]` and a paragraph after; hover "Three", drag `[data-cy="idea-drag-handle"]` (Playwright `dragTo`) onto "One"'s top half; expect the list items to read `Three, One, Two` and the paragraph after it unchanged; ⌘/Ctrl+Z → `One, Two, Three`.
  - `the handle selects its block on click`: hover a paragraph, click the handle → the editor has a node selection on it (`.ProseMirror-selectednode` on that paragraph).
  - `no drop line stays after a drop`: after the drag above, `.idea-drop-cursor` count is 0.
  - `⌘⇧↓ moves a list item`: caret in "One", press `ControlOrMeta+Shift+ArrowDown` → `Two, One, Three`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:e2e e2e/ideas.spec.ts -g "drags on its own|selects its block|drop line|moves a list item"`
Expected: FAIL (the whole list drags; click does nothing; class missing). The keyboard test passes once Task 1 is in.

- [ ] **Step 3: Implement**
  - `<DragHandle nested={{ edgeDetection: "left" }} …>`; tune by hand that hovering a list item targets it and the list's left edge targets the list.
  - Track the hovered node with `onNodeChange` (pos in a ref); the grip's `onClick` runs `editor.chain().focus().setNodeSelection(pos).run()`.
  - Grip: `BlockGrip` at 16px, 20×24 hit box, `rounded-sm`, muted → foreground on hover, `cursor-grab` / `active:cursor-grabbing`; vertically centred on the block's first line (the extension positions at the block's top: offset by the line box, `h-7` for 28px text lines, heading lines taller — use `computePositionConfig` or per-node top padding as needed).
  - Fade: the extension toggles the wrapper's visibility; add an opacity transition (150ms `ease-out-strong`) keyed off it, `motion-reduce` instant.
  - Dim the source: `onElementDragStart` sets `data-dragging` on `editor.view.nodeDOM(pos)`; `onElementDragEnd` (and a `drop` listener) removes it; CSS `[data-dragging]{opacity:.4}` in the editor's class list.
  - Drop line: Dropcursor `width: 2`, `class: "idea-drop-cursor"`, colored by CSS with `--ring`, its width the target block's (Dropcursor draws the full parent width; if it can't be narrowed, keep its width and say so in the ledger).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:e2e e2e/ideas.spec.ts -g "Writing an idea"`
Expected: all PASS in Chromium and WebKit.

- [ ] **Step 5: Check by eye** in the preview (`purl-dev-localdb`): hover paragraphs, a heading, list items, nested items, to-dos and an image; drag each; watch for flicker moving toward the handle.

- [ ] **Step 6: Commit**

```bash
git add src/components/ideas/block-grip.tsx src/components/ideas/idea-editor.tsx src/components/ideas/idea-extensions.ts src/app/globals.css e2e/ideas.spec.ts
git commit -m "feat(ideas): drag single list items, a grip that reads as one"
```

### Task 3: Docs and full check

**Files:**
- Modify: `CLAUDE.md` (Ideas → Writing: the drag handle sentence in "Ideas: media" and the shortcuts list)

- [ ] **Step 1: Update CLAUDE.md**: the drag handle now targets single list items and to-dos (`nested`), the grip selects its block on click, ⌘⇧↑/↓ move the block at the caret (`moveBlock` in `idea-block-move.ts`), the drop line is `.idea-drop-cursor`.

- [ ] **Step 2: Full check**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e e2e/ideas.spec.ts e2e/idea-media.spec.ts`
Expected: all pass.

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: the idea editor's drag handle and block moves"
```
