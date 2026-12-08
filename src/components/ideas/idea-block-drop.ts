import { Extension } from "@tiptap/core";
import { Fragment, type Node as PMNode, type NodeType, type Slice } from "@tiptap/pm/model";
import { NodeSelection, Plugin, Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** List entries: a block dropped over one never goes inside it. */
const ITEMS = new Set(["listItem", "taskItem"]);

/**
 * Where blocks dragged by their handle land, Notion's way: next to the
 * block under the pointer, before it when the pointer is in its top half
 * and after it in its bottom half (`placeAfter` decides, from the block's
 * box). ProseMirror's own drop goes by the pointer's place in the text
 * instead, so a drop to the right of a short line always landed after it.
 *
 * It looks from the deepest block around `pos` outwards and takes the
 * first level where one of `contents` fits as a sibling: a list item
 * reorders within the (nested) list it's over; a paragraph or a whole list
 * over a list item goes before or after that list, never inside the item.
 * `contents` are the dragged nodes, unwrapped first (a single list item),
 * then wrapped (that item in a list, so next to a paragraph it lands as a
 * list of its own; see `blockContents`). Returns the place and the content
 * that fits there; null when nothing fits anywhere.
 */
export function blockDropPos(
  doc: PMNode,
  pos: number,
  contents: Fragment[],
  placeAfter: (start: number, node: PMNode) => boolean,
): { pos: number; content: Fragment } | null {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d >= 0; d--) {
    const parent = $pos.node(d);
    if (parent.isTextblock || ITEMS.has(parent.type.name)) continue;
    let index = $pos.index(d);
    if (index >= parent.childCount) {
      if (index === 0) continue;
      index -= 1;
    }
    const child = parent.child(index);
    const fitting = (at: number) => contents.find((c) => parent.canReplace(at, at, c));
    if (!fitting(index) && !fitting(index + 1)) continue;
    const start = $pos.posAtIndex(index, d);
    const after = placeAfter(start, child);
    const content = fitting(index + (after ? 1 : 0));
    if (!content) continue;
    return { pos: after ? start + child.nodeSize : start, content };
  }
  return null;
}

/**
 * What a handle drag can drop, in order of preference: list items alone
 * first (they join the list they're dropped in), then wrapped in a list
 * (`sourceList`, the list they came from, else a bullet or task list), so
 * next to a paragraph they land as a list of their own. A dragged list
 * offers its items first, then itself; any other block is as it is. Null
 * when the slice isn't whole blocks (text).
 */
export function blockContents(slice: Slice, sourceList: NodeType | null): Fragment[] | null {
  let inner = slice.content;
  for (let i = 0; i < slice.openStart && inner.firstChild; i++) {
    inner = inner.firstChild.content;
  }
  const first = inner.firstChild;
  if (!first?.isBlock) return null;
  if (ITEMS.has(first.type.name)) {
    const { schema } = first.type;
    const list =
      sourceList && sourceList.validContent(inner)
        ? sourceList
        : first.type.name === "taskItem"
          ? schema.nodes.taskList
          : schema.nodes.bulletList;
    return list?.validContent(inner) ? [inner, Fragment.from(list.create(null, inner))] : [inner];
  }
  if (inner.childCount === 1 && first.firstChild && ITEMS.has(first.firstChild.type.name)) {
    return [first.content, inner];
  }
  return [inner];
}

type Target = { pos: number; content: Fragment; top: number; left: number; width: number };

/** Where a drop at the pointer lands, and where its line goes. */
function targetAt(view: EditorView, event: DragEvent, contents: Fragment[]): Target | null {
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!hit) return null;
  let line: Omit<Target, "pos" | "content"> | null = null;
  const drop = blockDropPos(view.state.doc, hit.pos, contents, (start, node) => {
    const dom = view.nodeDOM(start);
    if (!(dom instanceof HTMLElement)) return false;
    const rect = dom.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    // A list item's line starts at its bullet or number, which sits
    // outside its box: at its list's edge.
    const edge =
      node.type.name === "listItem" && dom.parentElement
        ? dom.parentElement.getBoundingClientRect().left
        : rect.left;
    line = {
      top: (after ? rect.bottom : rect.top) + window.scrollY,
      left: edge + window.scrollX,
      width: rect.right - edge,
    };
    return after;
  });
  if (!drop || !line) return null;
  // Not into the blocks being dragged.
  const { from, to } = view.state.selection;
  if (drop.pos > from && drop.pos < to) return null;
  return { ...drop, ...(line as Omit<Target, "pos" | "content">) };
}

/**
 * Handle drags in progress, by editor: `startBlockDrag` marks one when the
 * drag handle's drag starts (the handle sits outside the editor's DOM, so
 * the editor never sees its dragend). Only these drops are ours: an image
 * dragged by itself, text, and files keep ProseMirror's and the other
 * extensions' handling. `source` is the list the dragged items came from,
 * read once the handle has selected them.
 */
const handleDrags = new WeakMap<EditorView, { source?: NodeType | null }>();

/** Call when the drag handle starts dragging (`onElementDragStart`). */
export function startBlockDrag(view: EditorView) {
  handleDrags.set(view, {});
}

/** The dragged blocks of the handle drag in progress, or null. */
function handleContents(view: EditorView, slice: Slice | undefined): Fragment[] | null {
  const drag = handleDrags.get(view);
  if (!drag || !slice) return null;
  if (drag.source === undefined) {
    const parent = view.state.selection.$from.parent;
    drag.source = parent.type.spec.content?.match(/^(listItem|taskItem)/) ? parent.type : null;
  }
  return blockContents(slice, drag.source);
}

const hasFiles = (event: DragEvent) => (event.dataTransfer?.files.length ?? 0) > 0;

function blockDropPlugin(): Plugin {
  let line: HTMLElement | null = null;
  let target: Target | null = null;
  const clear = () => {
    line?.remove();
    line = null;
    target = null;
  };
  const show = (t: Target) => {
    target = t;
    if (!line) {
      line = document.createElement("div");
      line.className = "idea-drop-cursor";
      line.dataset.blockDrop = "";
      Object.assign(line.style, {
        position: "absolute",
        height: "2px",
        pointerEvents: "none",
        zIndex: "50",
      });
      document.body.append(line);
    }
    Object.assign(line.style, {
      top: `${t.top - 1}px`,
      left: `${t.left}px`,
      width: `${t.width}px`,
    });
  };

  return new Plugin({
    view(view) {
      // The drag is over (dropped anywhere, or cancelled): forget it, and
      // the slice the handle left on the view, so a later drop from
      // outside (a file) isn't taken for it.
      const end = () => {
        clear();
        if (!handleDrags.has(view)) return;
        handleDrags.delete(view);
        view.dragging = null;
      };
      document.addEventListener("dragend", end);
      document.addEventListener("drop", end);
      return {
        destroy() {
          clear();
          document.removeEventListener("dragend", end);
          document.removeEventListener("drop", end);
        },
      };
    },
    props: {
      handleDOMEvents: {
        // Handle drags only: a text drag keeps Dropcursor's caret.
        dragover(view, event) {
          if (hasFiles(event)) return false;
          const contents = handleContents(view, view.dragging?.slice);
          if (!contents) return false;
          event.preventDefault();
          const t = targetAt(view, event, contents);
          if (t) show(t);
          else clear();
          return true;
        },
        dragleave(view, event) {
          const to = event.relatedTarget as Node | null;
          if (!to || !view.dom.contains(to)) clear();
          return false;
        },
      },
      handleDrop(view, event, slice, moved) {
        const t = target;
        if (hasFiles(event) || !handleContents(view, slice)) return false;
        clear();
        event.preventDefault();
        if (!t) return true;
        const tr = view.state.tr;
        // The handle selected what it drags: that's what moves.
        if (moved) tr.deleteSelection();
        const pos = tr.mapping.map(t.pos);
        tr.insert(pos, t.content);
        if (tr.doc.eq(view.state.doc)) return true;
        // The caret in the moved block (as after ⌘⇧↑ / ⌘⇧↓); a moved
        // image stays selected.
        const $start = tr.doc.resolve(pos);
        const node = $start.nodeAfter;
        const selection =
          node && node.isAtom && NodeSelection.isSelectable(node)
            ? NodeSelection.create(tr.doc, pos)
            : (Selection.findFrom($start, 1, true) ?? Selection.near($start));
        tr.setSelection(selection);
        view.focus();
        view.dispatch(tr.scrollIntoView().setMeta("uiEvent", "drop"));
        return true;
      },
    },
  });
}

/**
 * Notion-style block drops for the drag handle: the drop line spans the
 * block it's next to (`.idea-drop-cursor`, colored in globals.css) and
 * the block lands where the line is. Ahead of Dropcursor, which still
 * draws for every other drag (text, an image dragged by itself).
 */
export const IdeaBlockDrop = Extension.create({
  name: "ideaBlockDrop",
  priority: 1000,
  addProseMirrorPlugins() {
    return [blockDropPlugin()];
  },
});
