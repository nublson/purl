import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { blockDropPos } from "@/components/ideas/idea-block-drop";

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

const para = Fragment.from(schema.nodeFromJSON(p("X")));
const item = Fragment.from(schema.nodeFromJSON(li("X")));
const itemInList = Fragment.from(schema.nodeFromJSON(ul(li("X"))));
const before = () => false;
const after = () => true;

describe("blockDropPos", () => {
  const flat = docOf(p("A"), p("B"), p("C"));

  it("drops a block before the block under the pointer's top half", () => {
    expect(blockDropPos(flat, inText(flat, "B"), [para], before)).toBe(
      blockStart(flat, "B", "paragraph"),
    );
  });

  it("drops a block after the block under the pointer's bottom half", () => {
    const b = blockStart(flat, "B", "paragraph");
    expect(blockDropPos(flat, inText(flat, "B"), [para], after)).toBe(
      b + flat.nodeAt(b)!.nodeSize,
    );
  });

  it("asks about the hovered block only", () => {
    const asked: string[] = [];
    blockDropPos(flat, inText(flat, "B"), [para], (_start, node) => {
      asked.push(node.textContent);
      return false;
    });
    expect(asked).toEqual(["B"]);
  });

  it("drops a list item before or after the item under the pointer", () => {
    const doc = docOf(ul(li("One"), li("Two"), li("Three")));
    const two = blockStart(doc, "Two", "listItem");
    expect(blockDropPos(doc, inText(doc, "Two"), [item, itemInList], before)).toBe(two);
    expect(blockDropPos(doc, inText(doc, "Two"), [item, itemInList], after)).toBe(
      two + doc.nodeAt(two)!.nodeSize,
    );
  });

  it("drops a list item among nested items when over one", () => {
    const doc = docOf(ul(li("A", li("A1"), li("A2")), li("B")));
    expect(blockDropPos(doc, inText(doc, "A2"), [item, itemInList], before)).toBe(
      blockStart(doc, "A2", "listItem"),
    );
  });

  it("drops a list item next to a paragraph as its own list", () => {
    const doc = docOf(p("A"), p("B"));
    expect(blockDropPos(doc, inText(doc, "B"), [item, itemInList], before)).toBe(
      blockStart(doc, "B", "paragraph"),
    );
  });

  it("never drops a block inside a list item: it goes before or after the list", () => {
    const doc = docOf(p("A"), ul(li("One"), li("Two")), p("B"));
    const list = doc.child(0).nodeSize;
    expect(blockDropPos(doc, inText(doc, "Two"), [para], after)).toBe(
      list + doc.child(1).nodeSize,
    );
    expect(blockDropPos(doc, inText(doc, "One"), [para], before)).toBe(list);
  });

  it("drops after the last block from the document's end", () => {
    expect(blockDropPos(flat, flat.content.size, [para], after)).toBe(flat.content.size);
  });
});
