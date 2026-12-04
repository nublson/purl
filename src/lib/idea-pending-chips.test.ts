import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { StepMap } from "@tiptap/pm/transform";
import { ideaExtensions } from "@/components/ideas/idea-extensions";
import {
  insertPendingChips,
  mapPendingChips,
  pendingChipPos,
  pendingChipsPlugin,
  settlePendingChip,
  type PendingChip,
} from "@/lib/idea-pending-chips";
import { MENTION_NODE, parseIdeaDoc, ideaDocForSave } from "@/lib/ideas-shared";

const schema = getSchema(
  ideaExtensions({ suggestion: {}, paste: { userId: "u", uploadsEnabled: true } }),
);

function stateWith(json: unknown, cursor?: number) {
  const doc = schema.nodeFromJSON(json);
  let state = EditorState.create({ schema, doc, plugins: [pendingChipsPlugin()] });
  if (cursor !== undefined) {
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, cursor)));
  }
  return state;
}

const para = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }],
});

const link = (key: string, url: string): PendingChip => ({
  key,
  attrs: { kind: "link", id: null, label: url, url },
});
const file = (key: string, name: string): PendingChip => ({
  key,
  attrs: { kind: "link", id: null, label: name, url: null },
});

function apply(state: EditorState, tr: ReturnType<typeof insertPendingChips>) {
  expect(tr).not.toBeNull();
  return state.apply(tr!);
}

/** The paragraph's inline content as JSON. */
const inline = (state: EditorState) => state.doc.toJSON().content[0].content;

describe("pending chips", () => {
  it("inserts chips at the cursor, separated by spaces, each tracked", () => {
    // "ab|" : cursor at 3 (after "ab").
    let state = stateWith(para("ab"), 3);
    state = apply(
      state,
      insertPendingChips(state, [link("k1", "https://a.test/"), file("k2", "a.png")]),
    );
    expect(inline(state).map((n: { type: string }) => n.type)).toEqual([
      "text",
      MENTION_NODE,
      "text",
      MENTION_NODE,
    ]);
    expect(inline(state)[2].text).toBe(" ");
    expect(pendingChipPos(state, "k1")).toBe(3);
    expect(pendingChipPos(state, "k2")).toBe(5);
  });

  it("inserts at a given position (a drop)", () => {
    let state = stateWith(para("abcd"), 5);
    state = apply(state, insertPendingChips(state, [file("k", "a.png")], 2));
    expect(pendingChipPos(state, "k")).toBe(2);
    expect(state.doc.nodeAt(2)?.attrs.label).toBe("a.png");
  });

  it("follows its chip through edits and resolves only that one, even with one URL twice", () => {
    let state = stateWith(para(""), 1);
    const url = "https://a.test/";
    state = apply(state, insertPendingChips(state, [link("k1", url), link("k2", url)]));
    // Typing before both chips moves them.
    state = state.apply(state.tr.insertText("hello ", 1));
    expect(pendingChipPos(state, "k1")).toBe(7);
    expect(pendingChipPos(state, "k2")).toBe(9);
    const tr = settlePendingChip(state, "k2", { id: "l2", label: "A" });
    expect(tr?.getMeta("addToHistory")).toBe(false);
    state = state.apply(tr!);
    const chips = inline(state).filter((n: { type: string }) => n.type === MENTION_NODE);
    expect(chips.map((c: { attrs: { id: string | null } }) => c.attrs.id)).toEqual([null, "l2"]);
    expect(chips[1].attrs).toEqual({ kind: "link", id: "l2", label: "A", url });
    expect(pendingChipPos(state, "k2")).toBeUndefined();
    expect(pendingChipPos(state, "k1")).toBe(7);
  });

  it("forgets a deleted chip and leaves the document alone when it lands", () => {
    let state = stateWith(para("x"), 2);
    state = apply(state, insertPendingChips(state, [link("k", "https://a.test/")]));
    const pos = pendingChipPos(state, "k")!;
    state = state.apply(state.tr.delete(pos, pos + 1));
    expect(pendingChipPos(state, "k")).toBeUndefined();
    expect(settlePendingChip(state, "k", { id: "l1" })).toBeNull();
  });

  it("keeps a chip when the text right before it is deleted", () => {
    let state = stateWith(para("abc"), 4);
    state = apply(state, insertPendingChips(state, [file("k", "a.png")]));
    state = state.apply(state.tr.delete(1, 4));
    expect(pendingChipPos(state, "k")).toBe(1);
  });

  it("falls back to linked text, or removes the chip", () => {
    let state = stateWith(para(""), 1);
    const url = "https://a.test/x";
    state = apply(state, insertPendingChips(state, [link("k1", url), file("k2", "a.png")]));
    const text = schema.text(url, [schema.marks.link.create({ href: url })]);
    state = state.apply(settlePendingChip(state, "k1", text)!);
    state = state.apply(settlePendingChip(state, "k2", null)!);
    const out = state.doc.toJSON();
    expect(out.content[0].content.some((n: { type: string }) => n.type === MENTION_NODE)).toBe(false);
    expect(out.content[0].content[0]).toMatchObject({
      type: "text",
      text: url,
      marks: [{ type: "link", attrs: { href: url } }],
    });
    expect(parseIdeaDoc(out)).not.toBeNull();
  });

  it("works inside a task item, and the saved copy is valid", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [{ type: "paragraph", content: [{ type: "text", text: "do" }] }],
            },
          ],
        },
      ],
    };
    // taskList(0) > taskItem(1) > paragraph(2) > "do" at 3..5.
    let state = stateWith(json, 5);
    state = apply(
      state,
      insertPendingChips(state, [file("f", "a.png"), link("l", "https://a.test/")]),
    );
    expect(parseIdeaDoc(state.doc.toJSON())).toBeNull(); // the upload chip is transient
    expect(parseIdeaDoc(ideaDocForSave(state.doc.toJSON()))).not.toBeNull();
    state = state.apply(settlePendingChip(state, "l", { id: "l1", label: "A" })!);
    const p = state.doc.toJSON().content[0].content[0].content[0].content;
    expect(p[3].attrs).toMatchObject({ id: "l1", label: "A" });
    expect(pendingChipPos(state, "f")).toBe(5);
  });
});

describe("mapPendingChips", () => {
  it("maps positions and drops a chip whose node was deleted", () => {
    const chips = new Map([
      ["before", 2],
      ["gone", 5],
      ["after", 9],
    ]);
    // Insert 3 at 1, then delete [8, 9) in the new coordinates (old 5).
    const mapping = {
      mapResult: (pos: number, assoc?: number) => {
        const inserted = new StepMap([1, 0, 3]).mapResult(pos, assoc);
        const deleted = new StepMap([8, 1, 0]).mapResult(inserted.pos, assoc);
        return { ...deleted, deletedAfter: inserted.deletedAfter || deleted.deletedAfter };
      },
      map: (pos: number) => pos,
    };
    const next = mapPendingChips(chips, mapping as never, () => true);
    expect([...next]).toEqual([
      ["before", 5],
      ["after", 11],
    ]);
  });

  it("drops a chip that is no longer pending where it maps", () => {
    const next = mapPendingChips(new Map([["k", 3]]), new StepMap([]), (pos) => pos !== 3);
    expect(next.size).toBe(0);
  });
});
