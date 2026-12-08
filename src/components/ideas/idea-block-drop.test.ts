import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { blockContents, blockDropPos } from "@/components/ideas/idea-block-drop";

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
const docOf = (...blocks: J[]): PMNode => schema.nodeFromJSON({ type: "doc", content: blocks });

/** The position just inside the first text node reading `text`. */
function inText(doc: PMNode, text: string): number {
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === text) at = pos + 1;
  });
  if (at < 0) throw new Error(`no ${text}`);
  return at;
}

/** The start of the block (or list item) whose first text reads `text`. */
function blockStart(doc: PMNode, text: string, type: string): number {
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.type.name === type && node.firstChild?.textContent === text) at = pos;
    if (at < 0 && node.type.name === type && node.isTextblock && node.textContent === text) {
      at = pos;
    }
  });
  if (at < 0) throw new Error(`no ${type} ${text}`);
  return at;
}

/** Where the drop lands (blockDropPos's position). */
const dropAt = (...args: Parameters<typeof blockDropPos>) => blockDropPos(...args)?.pos ?? null;

/** The slice the drag handle drags for the node at `pos` (whole node, closed). */
const sliceOf = (doc: PMNode, pos: number) => doc.slice(pos, pos + doc.nodeAt(pos)!.nodeSize);

const para = Fragment.from(schema.nodeFromJSON(p("X")));
const item = Fragment.from(schema.nodeFromJSON(li("X")));
const itemInList = Fragment.from(schema.nodeFromJSON(ul(li("X"))));
const before = () => false;
const after = () => true;

describe("blockContents", () => {
  it("offers a dragged list item alone, then in a list of its source list's type", () => {
    const source = docOf({ type: "orderedList", content: [li("One")] });
    const contents = blockContents(sliceOf(source, 1), schema.nodes.orderedList)!;
    expect(contents.map((c) => c.firstChild!.type.name)).toEqual(["listItem", "orderedList"]);
  });

  it("wraps a to-do in a task list", () => {
    const source = docOf({
      type: "taskList",
      content: [{ type: "taskItem", attrs: { checked: false }, content: [p("T")] }],
    });
    const contents = blockContents(sliceOf(source, 1), null)!;
    expect(contents.map((c) => c.firstChild!.type.name)).toEqual(["taskItem", "taskList"]);
  });

  it("offers a dragged list's items first, then the list", () => {
    const source = docOf(ul(li("One"), li("Two")));
    const contents = blockContents(source.slice(0, source.content.size), null)!;
    expect(contents.map((c) => c.firstChild!.type.name)).toEqual(["listItem", "bulletList"]);
  });

  it("is a plain block as it is, and null for text", () => {
    const source = docOf(p("Hello"));
    expect(blockContents(sliceOf(source, 0), null)!.map((c) => c.firstChild!.type.name)).toEqual([
      "paragraph",
    ]);
    expect(blockContents(source.slice(2, 4), null)).toBeNull();
  });
});

describe("blockDropPos", () => {
  const flat = docOf(p("A"), p("B"), p("C"));

  it("drops a block before the block under the pointer's top half", () => {
    expect(dropAt(flat, inText(flat, "B"), [para], before)).toBe(
      blockStart(flat, "B", "paragraph"),
    );
  });

  it("drops a block after the block under the pointer's bottom half", () => {
    const b = blockStart(flat, "B", "paragraph");
    expect(dropAt(flat, inText(flat, "B"), [para], after)).toBe(
      b + flat.nodeAt(b)!.nodeSize,
    );
  });

  it("asks about the hovered block only", () => {
    const asked: string[] = [];
    dropAt(flat, inText(flat, "B"), [para], (_start, node) => {
      asked.push(node.textContent);
      return false;
    });
    expect(asked).toEqual(["B"]);
  });

  it("drops a list item before or after the item under the pointer", () => {
    const doc = docOf(ul(li("One"), li("Two"), li("Three")));
    const two = blockStart(doc, "Two", "listItem");
    expect(dropAt(doc, inText(doc, "Two"), [item, itemInList], before)).toBe(two);
    expect(dropAt(doc, inText(doc, "Two"), [item, itemInList], after)).toBe(
      two + doc.nodeAt(two)!.nodeSize,
    );
  });

  it("drops a list item among nested items when over one", () => {
    const doc = docOf(ul(li("A", li("A1"), li("A2")), li("B")));
    expect(dropAt(doc, inText(doc, "A2"), [item, itemInList], before)).toBe(
      blockStart(doc, "A2", "listItem"),
    );
  });

  it("drops a list item next to a paragraph as a list of its own", () => {
    const source = docOf(ul(li("One"), li("Two")));
    const slice = sliceOf(source, blockStart(source, "Two", "listItem"));
    const contents = blockContents(slice, schema.nodes.bulletList)!;
    const doc = docOf(p("A"), p("B"));
    const drop = blockDropPos(doc, inText(doc, "B"), contents, before)!;
    expect(drop.pos).toBe(blockStart(doc, "B", "paragraph"));
    expect(drop.content.firstChild!.type.name).toBe("bulletList");
    expect(drop.content.firstChild!.textContent).toBe("Two");
  });

  it("drops several items into another list as items, not a list inside it", () => {
    const source = docOf(ul(li("One"), li("Two")));
    const slice = source.slice(0, source.content.size);
    const contents = blockContents(slice, null)!;
    const doc = docOf(ul(li("X"), li("Y")));
    const drop = blockDropPos(doc, inText(doc, "Y"), contents, after)!;
    expect(drop.content.childCount).toBe(2);
    expect(drop.content.firstChild!.type.name).toBe("listItem");
  });

  it("never drops a block inside a list item: it goes before or after the list", () => {
    const doc = docOf(p("A"), ul(li("One"), li("Two")), p("B"));
    const list = doc.child(0).nodeSize;
    expect(dropAt(doc, inText(doc, "Two"), [para], after)).toBe(
      list + doc.child(1).nodeSize,
    );
    expect(dropAt(doc, inText(doc, "One"), [para], before)).toBe(list);
  });

  it("drops after the last block from the document's end", () => {
    expect(dropAt(flat, flat.content.size, [para], after)).toBe(flat.content.size);
  });
});
