# Idea editor: block drag handle, like Notion

## Intent

The idea editor's drag handle feels bad. It moves only top-level blocks, so a
list item or a to-do can't be moved on its own: grabbing one drags the whole
list. The handle itself is a small hamburger icon that pops in and out, and
the drag looks unfinished (browser ghost, the original block not dimmed, a
thin full-width drop line that can stay on screen after the drop). The goal is
Notion's feel: every block, list items included, can be grabbed and moved,
by pointer or keyboard.

## Goals

- Each list item and to-do (nested ones too) has its own handle and moves on
  its own. Near a list's left edge the handle takes the whole list instead.
- The handle reads as a grip (six dots), fades in and out (~150ms), lines up
  with the block's first line (headings included), and a click on it selects
  the block.
- While dragging, the block being moved is dimmed; the drop line is a 2px
  accent line the width of the target block, and it's always gone after the
  drop or a cancelled drag.
- ⌘⇧↑ / ⌘⇧↓ (Ctrl⇧ off Apple) move the block at the caret, list items within
  their list, with undo.

## Non-goals

- A pointer-driven drag with blocks sliding apart (approach B).
- A block menu on the handle, a "+" button, or touch dragging (touch keeps no
  handle, as now).

## Anti-goals

- Losing or duplicating content on a drop, or a drop the undo can't revert.
- A handle that flickers between blocks while the pointer moves toward it.

## Approaches

- **A. Tiptap's drag handle with `nested` on, plus polish (picked).** The
  installed `@tiptap/extension-drag-handle` 3.35.1 has a `nested` option
  that scores list items and to-dos as drag targets, with edge detection for
  the parent list. Drag stays native HTML drag and drop, so the ghost under
  the pointer is the browser's picture of the block.
- **B. Our own pointer-driven drag.** Smoother (blocks slide apart, like the
  folder menu's reorder) but several times the work and fights ProseMirror's
  own drag handling.

Picked A: it fixes the real problem (single list items) with the library we
already ship, at a fraction of B's cost.

## Left to the builder

- The exact `nested` settings (edge threshold, containers) and which blocks
  count, tuned by trying them.
- How the drop line is drawn (StarterKit's Dropcursor options and CSS, or a
  small plugin) and how a stale line is cleared.
- The keyboard move: a small command over ProseMirror transactions, unit
  tested; e2e covers dragging a single list item and the keyboard move.
