import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { MENTION_NODE, parseIdeaDoc } from "@/lib/ideas-shared";

const schema = getSchema(
  ideaExtensions({ suggestion: {}, paste: { userId: "u", uploadsEnabled: false } }),
);

describe("ideaExtensions schema", () => {
  it("round-trips media blocks the server accepts, without upload state", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "image",
          attrs: { src: "https://x.public.blob.vercel-storage.com/a.png", alt: "a.png", title: null, width: 4, height: 3 },
        },
        { type: "audio", attrs: { src: "https://x.public.blob.vercel-storage.com/a.mp3" } },
        { type: "video", attrs: { src: "https://x.public.blob.vercel-storage.com/a.mp4" } },
        { type: "youtube", attrs: { src: "https://youtu.be/dQw4w9WgXcQ" } },
      ],
    };
    const out = schema.nodeFromJSON(json).toJSON();
    expect(out.content.map((n: { type: string }) => n.type)).toEqual([
      "image", "audio", "video", "youtube",
    ]);
    expect(out.content[1].attrs).toEqual({
      src: "https://x.public.blob.vercel-storage.com/a.mp3",
      uploadId: null,
    });
    expect(parseIdeaDoc(out)).not.toBeNull();
  });

  it("has only the allowed nodes and marks", () => {
    expect(Object.keys(schema.nodes).sort()).toEqual(
      [
        "bulletList", "doc", "hardBreak", "heading", "listItem", "orderedList",
        "paragraph", "taskItem", "taskList", "text", MENTION_NODE,
        "image", "audio", "video", "youtube",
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

describe("pasted mention HTML", () => {
  type Rule = { getAttrs?: (el: unknown) => Record<string, unknown> | false | null };
  const rule = (schema.nodes[MENTION_NODE].spec.parseDOM as unknown as Rule[])[0];
  const element = (attrs: Record<string, string>, text = "") => ({
    getAttribute: (name: string) => attrs[name] ?? null,
    textContent: text,
  });
  const parse = (attrs: Record<string, string>, text?: string) =>
    rule.getAttrs?.(element({ "data-type": MENTION_NODE, ...attrs }, text));
  const mentionJson = (attrs: unknown) =>
    docWith(attrs as Record<string, unknown>).content[0].content[0].attrs;
  const docWith = (attrs: Record<string, unknown>) =>
    schema
      .nodeFromJSON({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: MENTION_NODE, attrs }] }],
      })
      .toJSON();

  it("drops a chip with no id and a javascript: url", () => {
    expect(parse({ "data-kind": "link", "data-label": "x", "data-url": "javascript:alert(1)" }))
      .toBe(false);
  });

  it("drops a chip with no id and no url, an unknown kind or no label", () => {
    expect(parse({ "data-kind": "link", "data-label": "x" })).toBe(false);
    expect(parse({ "data-kind": "user", "data-id": "a", "data-label": "x" })).toBe(false);
    expect(parse({ "data-kind": "folder", "data-id": "f" }, "")).toBe(false);
  });

  it("keeps a chip with an id but clears a javascript: url, and the doc validates", () => {
    const attrs = parse({
      "data-kind": "link",
      "data-id": "a",
      "data-label": "A",
      "data-url": "javascript:alert(1)",
    });
    expect(mentionJson(attrs)).toEqual({ kind: "link", id: "a", label: "A", url: null });
    expect(parseIdeaDoc(docWith(attrs as Record<string, unknown>))).not.toBeNull();
  });

  it("reads the label from the text without its @", () => {
    const attrs = parse({ "data-kind": "folder", "data-id": "f" }, "@Reading");
    expect(attrs).toMatchObject({ label: "Reading" });
    expect(parseIdeaDoc(docWith(attrs as Record<string, unknown>))).not.toBeNull();
  });

  it("keeps a pending chip with an http(s) url", () => {
    const attrs = parse({ "data-kind": "link", "data-label": "u", "data-url": "https://a.test/" });
    expect(mentionJson(attrs)).toEqual({
      kind: "link",
      id: null,
      label: "u",
      url: "https://a.test/",
    });
    expect(parseIdeaDoc(docWith(attrs as Record<string, unknown>))).not.toBeNull();
  });
});
