import type { EditorState, Transaction } from "@tiptap/pm/state";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

/** List entries that move on their own, inside their list. */
const ITEMS = new Set(["listItem", "taskItem"]);

/**
 * Moves the block at the selection one place up or down among its
 * siblings (⌘⇧↑ / ⌘⇧↓): the innermost list item or to-do around the
 * selection, else the top-level block holding it (a selected image is
 * that block). A list item stays in its list, so at its list's first or
 * last place nothing moves (null). The selection stays where it was inside
 * the moved block, so pressing again keeps moving it; one undo step.
 */
export function moveBlock(state: EditorState, dir: "up" | "down"): Transaction | null {
  const { selection, doc } = state;
  let start: number;
  let node;
  // A selected node (an image, or a block its grip selected) is the block.
  if (selection instanceof NodeSelection) {
    start = selection.from;
    node = selection.node;
  } else {
    const $from = selection.$from;
    let depth = 0;
    for (let d = $from.depth; d > 0; d--) {
      if (ITEMS.has($from.node(d).type.name)) {
        depth = d;
        break;
      }
    }
    if (depth === 0) depth = Math.min(1, $from.depth);
    if (depth === 0) return null;
    start = $from.before(depth);
    node = $from.node(depth);
  }

  // A selection reaching past the block (across two blocks) isn't one block.
  if (selection.from < start || selection.to > start + node.nodeSize) return null;

  const $start = doc.resolve(start);
  const parent = $start.parent;
  const index = $start.index();
  const other = dir === "up" ? index - 1 : index + 1;
  if (other < 0 || other >= parent.childCount) return null;

  const end = start + node.nodeSize;
  const sibling = parent.child(other);
  const tr = state.tr;
  let movedStart: number;
  if (dir === "up") {
    const siblingStart = start - sibling.nodeSize;
    tr.replaceWith(siblingStart, end, [node, sibling]);
    movedStart = siblingStart;
  } else {
    const siblingEnd = end + sibling.nodeSize;
    tr.replaceWith(start, siblingEnd, [sibling, node]);
    movedStart = start + sibling.nodeSize;
  }

  const shift = movedStart - start;
  if (selection instanceof NodeSelection) {
    tr.setSelection(NodeSelection.create(tr.doc, selection.from + shift));
  } else {
    tr.setSelection(
      TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift),
    );
  }
  return tr;
}
