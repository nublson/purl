import { Extension } from "@tiptap/core";
import type { Fragment, Node as PMNode, Slice } from "@tiptap/pm/model";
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
 * then as dragged (that item in its list, so next to a paragraph it lands
 * as a list of its own). Null when nothing fits anywhere.
 */
export function blockDropPos(
  doc: PMNode,
  pos: number,
  contents: Fragment[],
  placeAfter: (start: number, node: PMNode) => boolean,
): number | null {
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
    const fits = (at: number) => contents.some((c) => parent.canReplace(at, at, c));
    if (!fits(index) && !fits(index + 1)) continue;
    const start = $pos.posAtIndex(index, d);
    const after = placeAfter(start, child);
    if (!fits(index + (after ? 1 : 0))) continue;
    return after ? start + child.nodeSize : start;
  }
  return null;
}

/** The dragged blocks, unwrapped then as dragged; null for a text drag. */
function blockContents(slice: Slice | undefined): Fragment[] | null {
  if (!slice) return null;
  let inner = slice.content;
  for (let i = 0; i < slice.openStart && inner.firstChild; i++) {
    inner = inner.firstChild.content;
  }
  if (!inner.firstChild?.isBlock) return null;
  return inner === slice.content ? [inner] : [inner, slice.content];
}

type Target = { pos: number; top: number; left: number; width: number };

/** Where a drop at the pointer lands, and where its line goes. */
function targetAt(view: EditorView, event: DragEvent, contents: Fragment[]): Target | null {
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!hit) return null;
  let line: Omit<Target, "pos"> | null = null;
  const pos = blockDropPos(view.state.doc, hit.pos, contents, (start, node) => {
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
  if (pos === null || !line) return null;
  // Not into the blocks being dragged.
  const { from, to } = view.state.selection;
  if (pos > from && pos < to) return null;
  return { pos, ...(line as Omit<Target, "pos">) };
}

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
    view() {
      document.addEventListener("dragend", clear);
      document.addEventListener("drop", clear);
      return {
        destroy() {
          clear();
          document.removeEventListener("dragend", clear);
          document.removeEventListener("drop", clear);
        },
      };
    },
    props: {
      handleDOMEvents: {
        // Block drags only: a text drag keeps Dropcursor's caret.
        dragover(view, event) {
          const contents = blockContents(view.dragging?.slice);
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
        if (!blockContents(slice) || !view.dragging) return false;
        clear();
        event.preventDefault();
        if (!t) return true;
        const tr = view.state.tr;
        if (moved) tr.deleteSelection();
        const pos = tr.mapping.map(t.pos);
        const before = tr.doc;
        tr.replaceRange(pos, pos, slice);
        if (tr.doc.eq(before)) return true;
        // The caret in the moved block (as after ⌘⇧↑ / ⌘⇧↓); a moved
        // image stays selected.
        let start = pos;
        tr.mapping.maps[tr.mapping.maps.length - 1].forEach((_f, _t, newFrom) => {
          start = newFrom;
        });
        const $start = tr.doc.resolve(start);
        const node = $start.nodeAfter;
        const selection =
          node && node.isAtom && NodeSelection.isSelectable(node)
            ? NodeSelection.create(tr.doc, start)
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
 * the block lands where the line is. Ahead of Dropcursor, which then only
 * draws for text drags.
 */
export const IdeaBlockDrop = Extension.create({
  name: "ideaBlockDrop",
  priority: 1000,
  addProseMirrorPlugins() {
    return [blockDropPlugin()];
  },
});
