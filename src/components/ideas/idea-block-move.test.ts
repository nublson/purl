import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { moveBlock } from "@/components/ideas/idea-block-move";

const schema = getSchema(
  ideaExtensions({ suggestion: {}, paste: { userId: "u1", uploadsEnabled: true } }),
);

type J = Record<string, unknown>;
const p = (text: string): J => ({ type: "paragraph", content: [{ type: "text", text }] });
const li = (text: string, ...nested: J[]): J => ({
  type: "listItem",
  content: [p(text), ...(nested.length ? [{ type: "bulletList", content: nested }] : [])],
});
const ul = (...items: J[]): J => ({ type: "bulletList", content: items });
const task = (text: string, checked: boolean): J => ({
  type: "taskItem",
  attrs: { checked },
  content: [p(text)],
});
const image: J = {
  type: "image",
  attrs: { src: "https://example.test/a.png", alt: "pic", width: 10, height: 10 },
};

function docOf(...blocks: J[]): PMNode {
  return schema.nodeFromJSON({ type: "doc", content: blocks });
}

/** A state with the caret just after the first occurrence of `text`'s first letter. */
function caretIn(doc: PMNode, text: string, plugins = [] as ReturnType<typeof history>[]) {
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === text) at = pos + 1;
  });
  if (at < 0) throw new Error(`no ${text}`);
  return EditorState.create({ doc, selection: TextSelection.create(doc, at), plugins });
}

/** The doc's text blocks in order, nested list items indented by depth. */
function outline(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((node, _pos, parent) => {
    if (node.isTextblock) {
      let depth = 0;
      const $pos = doc.resolve(_pos);
      for (let d = 0; d <= $pos.depth; d++) {
        if (["listItem", "taskItem"].includes($pos.node(d).type.name)) depth++;
      }
      out.push(`${"  ".repeat(Math.max(0, depth - 1))}${node.textContent}`);
    } else if (node.type.name === "image" && parent) out.push("[image]");
    return true;
  });
  return out;
}

function move(state: EditorState, dir: "up" | "down") {
  const tr = moveBlock(state, dir);
  if (!tr) return null;
  return state.apply(tr);
}

describe("moveBlock", () => {
  it("moves a paragraph down past the next block", () => {
    const next = move(caretIn(docOf(p("A"), p("B"), p("C")), "A"), "down")!;
    expect(outline(next.doc)).toEqual(["B", "A", "C"]);
    expect(next.selection.$from.parent.textContent).toBe("A");
  });

  it("moves a paragraph up", () => {
    const next = move(caretIn(docOf(p("A"), p("B"), p("C")), "C"), "up")!;
    expect(outline(next.doc)).toEqual(["A", "C", "B"]);
  });

  it("returns null at the top and at the bottom", () => {
    expect(moveBlock(caretIn(docOf(p("A"), p("B")), "A"), "up")).toBeNull();
    expect(moveBlock(caretIn(docOf(p("A"), p("B")), "B"), "down")).toBeNull();
  });

  it("moves a single list item within its list", () => {
    const next = move(caretIn(docOf(ul(li("A"), li("B"), li("C"))), "B"), "up")!;
    expect(outline(next.doc)).toEqual(["B", "A", "C"]);
    expect(next.doc.childCount).toBe(1);
    expect(next.selection.$from.parent.textContent).toBe("B");
  });

  it("doesn't lift a list item out of its list", () => {
    expect(moveBlock(caretIn(docOf(p("x"), ul(li("A"), li("B"))), "A"), "up")).toBeNull();
    expect(moveBlock(caretIn(docOf(ul(li("A"), li("B")), p("x")), "B"), "down")).toBeNull();
  });

  it("moves a nested item among its siblings, with its children", () => {
    const doc = docOf(ul(li("A", li("A1"), li("A2", li("A2a"))), li("B")));
    const next = move(caretIn(doc, "A2"), "up")!;
    expect(outline(next.doc)).toEqual(["A", "  A2", "    A2a", "  A1", "B"]);
  });

  it("moves a to-do keeping its checked state", () => {
    const doc = docOf({ type: "taskList", content: [task("T1", false), task("T2", true)] });
    const next = move(caretIn(doc, "T2"), "up")!;
    const list = next.doc.firstChild!;
    expect(list.child(0).textContent).toBe("T2");
    expect(list.child(0).attrs.checked).toBe(true);
    expect(list.child(1).attrs.checked).toBe(false);
  });

  it("moves a selected image, keeping it selected", () => {
    const doc = docOf(p("A"), image, p("B"));
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, 3) });
    const next = move(state, "down")!;
    expect(outline(next.doc)).toEqual(["A", "B", "[image]"]);
    expect(next.selection).toBeInstanceOf(NodeSelection);
    expect((next.selection as NodeSelection).node.type.name).toBe("image");
  });

  it("moves a list item selected by its grip, not its list", () => {
    const doc = docOf(ul(li("A"), li("B"), li("C")));
    let at = -1;
    doc.descendants((n, pos) => {
      if (at < 0 && n.type.name === "listItem" && n.textContent === "B") at = pos;
    });
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, at) });
    const next = move(state, "up")!;
    expect(outline(next.doc)).toEqual(["B", "A", "C"]);
    expect((next.selection as NodeSelection).node.textContent).toBe("B");
  });

  it("moves a nested item selected by its grip among its siblings", () => {
    const doc = docOf(ul(li("A", li("A1"), li("A2")), li("B")));
    let at = -1;
    doc.descendants((n, pos) => {
      if (at < 0 && n.type.name === "listItem" && n.textContent === "A2") at = pos;
    });
    const state = EditorState.create({ doc, selection: NodeSelection.create(doc, at) });
    expect(outline(move(state, "up")!.doc)).toEqual(["A", "  A2", "  A1", "B"]);
  });

  it("a second move keeps moving the same block", () => {
    const once = move(caretIn(docOf(p("A"), p("B"), p("C")), "A"), "down")!;
    const twice = move(once, "down")!;
    expect(outline(twice.doc)).toEqual(["B", "C", "A"]);
  });

  it("returns null for a selection across two blocks", () => {
    const doc = docOf(p("A"), p("B"), p("C"));
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 5) });
    expect(moveBlock(state, "down")).toBeNull();
  });

  it("is one undo step", () => {
    const start = caretIn(docOf(p("A"), p("B")), "A", [history()]);
    const moved = move(start, "down")!;
    let after = moved;
    undo(moved, (tr) => (after = moved.apply(tr)));
    expect(outline(after.doc)).toEqual(["A", "B"]);
  });
});
