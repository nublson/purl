import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { MENTION_NODE, parseIdeaDoc } from "@/lib/ideas-shared";

const schema = getSchema(
  ideaExtensions({ suggestion: {}, paste: { userId: "u", uploadsEnabled: false } }),
);

describe("ideaExtensions schema", () => {
  it("has only the allowed nodes and marks", () => {
    expect(Object.keys(schema.nodes).sort()).toEqual(
      [
        "bulletList", "doc", "hardBreak", "heading", "listItem", "orderedList",
        "paragraph", "taskItem", "taskList", "text", MENTION_NODE,
      ].sort(),
    );
    expect(Object.keys(schema.marks).sort()).toEqual(["bold", "italic", "link"]);
  });

  it("round-trips a mention with exactly kind, id, label and url", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "See " },
            {
              type: MENTION_NODE,
              attrs: { kind: "link", id: null, label: "x", url: "https://a.test/" },
            },
            { type: "text", text: " " },
            { type: MENTION_NODE, attrs: { kind: "folder", id: "f1", label: "Reading", url: null } },
          ],
        },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "H" }] },
        {
          type: "taskList",
          content: [
            { type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph" }] },
          ],
        },
      ],
    };
    const out = schema.nodeFromJSON(json).toJSON();
    const mention = out.content[0].content[1];
    expect(mention.attrs).toEqual({ kind: "link", id: null, label: "x", url: "https://a.test/" });
    expect(parseIdeaDoc(out)).not.toBeNull();
  });
});
