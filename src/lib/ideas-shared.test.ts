import { describe, expect, it } from "vitest";
import {
  ideaMentions,
  ideaSnippet,
  ideaSnippetFromText,
  ideaCover,
  normalizeIdeaTitle,
  pasteIntoTitle,
  isEmptyIdea,
  parseIdeaDoc,
  ideaContentBytes,
  ideaDocForSave,
  ideaPlainText,
  ideaFileUrls,
  type IdeaDoc,
} from "./ideas-shared";

const mention = (over: Record<string, unknown> = {}) => ({
  type: "purlMention",
  attrs: { kind: "folder", id: "f1", label: "Reading", url: null, ...over },
});
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const t = (text: string, marks?: unknown[]) => ({ type: "text", text, marks });
const doc = (...content: unknown[]) => ({ type: "doc", content }) as IdeaDoc;

describe("parseIdeaDoc", () => {
  it("accepts every allowed node and mark", () => {
    const value = doc(
      { type: "heading", attrs: { level: 2 }, content: [t("Hi")] },
      p(
        t("a", [{ type: "bold" }, { type: "italic" }]),
        t("b", [{ type: "link", attrs: { href: "https://a.com", target: "_blank", rel: "x", class: null } }]),
        { type: "hardBreak" },
        mention(),
      ),
      { type: "bulletList", content: [{ type: "listItem", content: [p(t("x"))] }] },
      { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [p(t("x"))] }] },
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(t("x"))] }] },
    );
    expect(parseIdeaDoc(value)).not.toBeNull();
  });
  it("rejects unknown nodes", () => {
    expect(parseIdeaDoc(doc({ type: "codeBlock" }))).toBeNull();
    expect(parseIdeaDoc(doc({ type: "blockquote", content: [p()] }))).toBeNull();
  });
  it("rejects bad marks, heading levels and hrefs", () => {
    expect(parseIdeaDoc(doc(p(t("a", [{ type: "strike" }]))))).toBeNull();
    expect(parseIdeaDoc(doc({ type: "heading", attrs: { level: 4 }, content: [t("a")] }))).toBeNull();
    expect(
      parseIdeaDoc(doc(p(t("a", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])))),
    ).toBeNull();
  });
  it("validates mentions", () => {
    const ok = mention({ kind: "link", id: null, label: "https://a.com", url: "https://a.com" });
    expect(parseIdeaDoc(doc(p(ok)))).not.toBeNull();
    expect(parseIdeaDoc(doc(p(mention({ kind: "link", id: null, label: "x", url: null }))))).toBeNull();
    expect(parseIdeaDoc(doc(p(mention({ kind: "note" }))))).toBeNull();
  });
  it("rejects mention urls that are not null or http(s)", () => {
    expect(
      parseIdeaDoc(doc(p(mention({ kind: "link", id: "x", label: "a", url: "javascript:alert(1)" })))),
    ).toBeNull();
    expect(
      parseIdeaDoc(doc(p(mention({ kind: "link", id: "x", label: "a", url: {} })))),
    ).toBeNull();
  });
  it("accepts exactly 20 levels and rejects 21", () => {
    const nest = (n: number): unknown => {
      let node: unknown = { type: "bulletList" };
      for (let i = 1; i < n; i++) node = { type: "bulletList", content: [node] };
      return node;
    };
    expect(parseIdeaDoc(doc(nest(19)))).not.toBeNull();
    expect(parseIdeaDoc(doc(nest(20)))).not.toBeNull();
    expect(parseIdeaDoc(doc(nest(21)))).toBeNull();
  });
  it("rejects non-docs and deep nesting", () => {
    expect(parseIdeaDoc(null)).toBeNull();
    expect(parseIdeaDoc({ type: "paragraph" })).toBeNull();
    let node: unknown = p(t("x"));
    for (let i = 0; i < 25; i++) node = { type: "bulletList", content: [{ type: "listItem", content: [node] }] };
    expect(parseIdeaDoc(doc(node))).toBeNull();
  });
});

describe("text helpers", () => {
  it("hardBreak splits lines in the snippet", () => {
    const d = doc(p(t("Line one"), { type: "hardBreak" }, t("Line two")));
    expect(ideaSnippet(d)).toBe("Line one Line two");
  });
  it("the snippet starts at the body's first line", () => {
    const d = doc(p(), p(t("First")), p(t("second  line")), p(t("third")));
    expect(ideaSnippet(d)).toBe("First second line third");
    expect(ideaPlainText(d)).toBe("\nFirst\nsecond  line\nthird");
  });
  it("snippet empty for an empty idea", () => {
    expect(ideaSnippet(doc(p()))).toBe("");
  });
  it("ideaSnippetFromText matches ideaSnippet over the stored plain text", () => {
    const docs = [
      doc(p(t("Title")), p(t("second  line")), p(t("third"))),
      doc(p(), p(t("  Title ")), p(t("a"), { type: "hardBreak" }, t("b"))),
      doc(p(t("only"))),
      doc(p()),
      doc(p(t("T")), p(t("x".repeat(300)))),
    ];
    for (const d of docs) {
      expect(ideaSnippetFromText(ideaPlainText(d))).toBe(ideaSnippet(d));
    }
  });
  it("isEmptyIdea", () => {
    expect(isEmptyIdea({ type: "doc", content: [{ type: "paragraph" }] })).toBe(true);
    expect(isEmptyIdea(doc(p(mention())))).toBe(false);
  });
  it("ideaMentions dedupes and skips pending", () => {
    const d = doc(
      p(mention({ id: "f1" }), mention({ kind: "link", id: "l1", label: "L" }), mention({ id: "f1" })),
      p(mention({ kind: "link", id: null, url: "https://a.com", label: "u" })),
    );
    expect(ideaMentions(d).map((m) => `${m.kind}:${m.id}`)).toEqual(["folder:f1", "link:l1"]);
  });
  it("ideaContentBytes counts utf8", () => {
    expect(ideaContentBytes(doc(p(t("é"))))).toBe(
      new TextEncoder().encode(JSON.stringify(doc(p(t("é"))))).length,
    );
  });
});

describe("ideaDocForSave", () => {
  const file = mention({ kind: "link", id: null, label: "photo.png", url: null });
  const pending = mention({ kind: "link", id: null, label: "https://a.test/x", url: "https://a.test/x" });
  const saved = mention({ kind: "link", id: "l1", label: "A", url: "https://a.test/x" });
  const linked = t("https://a.test/x", [{ type: "link", attrs: { href: "https://a.test/x" } }]);

  it("removes a pending upload (no id, no url)", () => {
    const out = ideaDocForSave(doc(p(t("a "), file, t(" b"))));
    expect(out).toEqual(doc(p(t("a "), t(" b"))));
    expect(parseIdeaDoc(out)).not.toBeNull();
  });

  it("keeps a pending link's url as linked text", () => {
    const out = ideaDocForSave(doc(p(t("see "), pending)));
    expect(out).toEqual(doc(p(t("see "), linked)));
    expect(parseIdeaDoc(out)).not.toBeNull();
  });

  it("keeps mentions with an id as they are", () => {
    const folder = mention();
    const input = doc(p(saved, t(" "), folder));
    expect(ideaDocForSave(input)).toEqual(input);
  });

  it("does the same inside list and task items", () => {
    const input = doc(
      { type: "bulletList", content: [{ type: "listItem", content: [p(file, pending)] }] },
      {
        type: "taskList",
        content: [{ type: "taskItem", attrs: { checked: false }, content: [p(saved, file)] }],
      },
    );
    const out = ideaDocForSave(input);
    expect(out).toEqual(
      doc(
        { type: "bulletList", content: [{ type: "listItem", content: [p(linked)] }] },
        {
          type: "taskList",
          content: [{ type: "taskItem", attrs: { checked: false }, content: [p(saved)] }],
        },
      ),
    );
    expect(parseIdeaDoc(out)).not.toBeNull();
    // The input is left as it was.
    expect(parseIdeaDoc(input)).toBeNull();
  });

  it("makes a doc that holds only an upload empty", () => {
    expect(isEmptyIdea(ideaDocForSave(doc(p(file))))).toBe(true);
  });
});

describe("media blocks", () => {
  const B = "https://x.public.blob.vercel-storage.com/users/u1/c1";
  const media = (type: string, attrs: Record<string, unknown>) =>
    ({ type: "doc", content: [{ type, attrs }] }) as IdeaDoc;

  it("accepts image, audio and video with an http(s) src, and YouTube's hosts", () => {
    expect(parseIdeaDoc(media("image", { src: `${B}/a.png`, alt: "a", title: null }))).not.toBeNull();
    expect(parseIdeaDoc(media("audio", { src: `${B}/a.mp3`, uploadId: null }))).not.toBeNull();
    expect(parseIdeaDoc(media("video", { src: `${B}/a.mp4` }))).not.toBeNull();
    expect(parseIdeaDoc(media("youtube", { src: "https://youtu.be/dQw4w9WgXcQ" }))).not.toBeNull();
  });

  it("refuses a missing, local or script src, a YouTube node elsewhere, and content inside", () => {
    expect(parseIdeaDoc(media("image", {}))).toBeNull();
    expect(parseIdeaDoc(media("image", { src: "blob:https://purl.live/x" }))).toBeNull();
    expect(parseIdeaDoc(media("video", { src: "javascript:alert(1)" }))).toBeNull();
    expect(parseIdeaDoc(media("youtube", { src: "https://evil.test/watch?v=x" }))).toBeNull();
    expect(parseIdeaDoc(media("youtube", { src: "http://youtu.be/x" }))).toBeNull();
    expect(parseIdeaDoc(media("image", { src: `${B}/a.png`, alt: 3 }))).toBeNull();
    expect(
      parseIdeaDoc({
        type: "doc",
        content: [{ type: "audio", attrs: { src: `${B}/a.mp3` }, content: [{ type: "text", text: "x" }] }],
      } as IdeaDoc),
    ).toBeNull();
  });

  it("lists the files a doc shows, once each, YouTube aside", () => {
    const d = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: `${B}/a.png` } },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "video", attrs: { src: `${B}/b.mp4` } }] }] },
        { type: "image", attrs: { src: `${B}/a.png` } },
        { type: "youtube", attrs: { src: "https://youtu.be/dQw4w9WgXcQ" } },
      ],
    } as IdeaDoc;
    expect(ideaFileUrls(d)).toEqual([`${B}/a.png`, `${B}/b.mp4`]);
  });

  it("drops a file still uploading on save, and counts media as content", () => {
    const d = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: "blob:https://purl.live/1", uploadId: "k1" } },
        { type: "audio", attrs: { src: `${B}/a.mp3`, uploadId: null } },
      ],
    } as IdeaDoc;
    const saved = ideaDocForSave(d);
    expect(saved.content?.map((n) => n.type)).toEqual(["audio"]);
    expect(parseIdeaDoc(saved)).not.toBeNull();
    expect(isEmptyIdea(saved)).toBe(false);
    expect(isEmptyIdea(ideaDocForSave(media("image", { src: "blob:x", uploadId: "k" })))).toBe(true);
  });
});

describe("pasteIntoTitle", () => {
  it("puts the paste at the caret on one line, the caret after it", () => {
    expect(pasteIntoTitle("Hello world", 6, 6, "big\nwide ")).toEqual({
      value: "Hello big wide world",
      caret: 15,
    });
  });
  it("replaces the selection", () => {
    expect(pasteIntoTitle("Hello world", 6, 11, "there")).toEqual({
      value: "Hello there",
      caret: 11,
    });
  });
  it("cuts only the paste to the room left, never the text around it", () => {
    const before = "a".repeat(50);
    const after = "z".repeat(60);
    const out = pasteIntoTitle(before + after, 50, 50, "x".repeat(100));
    expect(out.value).toBe(before + "x".repeat(10) + after);
    expect(out.value).toHaveLength(120);
    expect(out.caret).toBe(60);
  });
  it("adds nothing when the title is already full", () => {
    const full = "a".repeat(120);
    expect(pasteIntoTitle(full, 120, 120, "more")).toEqual({ value: full, caret: 120 });
  });

  it("counts UTF-16 code units the way the server does when pasting", () => {
    const prefix = "😀".repeat(59);
    expect(prefix).toHaveLength(118);
    const out = pasteIntoTitle(prefix, 118, 118, "😀😀");
    expect(out.value).toHaveLength(120);
    expect(out.value).toBe(`${prefix}😀`);
    expect(out.caret).toBe(120);
  });
});

describe("normalizeIdeaTitle", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeIdeaTitle("  Big \n idea  ")).toBe("Big idea");
  });
  it("is null for only spaces", () => {
    expect(normalizeIdeaTitle("   ")).toBeNull();
    expect(normalizeIdeaTitle("")).toBeNull();
  });
});

describe("isEmptyIdea with a title", () => {
  it("a title alone makes an idea non-empty", () => {
    expect(isEmptyIdea(doc(p()), "Hi")).toBe(false);
  });
  it("no title and no text is empty", () => {
    expect(isEmptyIdea(doc(p()), null)).toBe(true);
    expect(isEmptyIdea(doc(p()))).toBe(true);
  });
});

describe("ideaCover", () => {
  const img = (attrs: Record<string, unknown>) => ({ type: "image", attrs });
  it("takes the first image after empty paragraphs", () => {
    expect(
      ideaCover(doc(p(), img({ src: "https://x.test/a.png", width: 800, height: "600" }), p(t("x")))),
    ).toEqual({ url: "https://x.test/a.png", width: 800, height: 600 });
  });
  it("treats a size too large to store as unknown", () => {
    expect(
      ideaCover(doc(img({ src: "https://x.test/a.png", width: 3_000_000_000, height: 600 }))),
    ).toEqual({ url: "https://x.test/a.png", width: null, height: 600 });
    expect(
      ideaCover(doc(img({ src: "https://x.test/a.png", width: 2_147_483_647.4, height: 1 }))),
    ).toMatchObject({ width: 2_147_483_647.4 });
  });
  it("is null when the first block isn't an image", () => {
    expect(ideaCover(doc(p(t("Hi")), img({ src: "https://x.test/a.png" })))).toBeNull();
    expect(ideaCover(doc({ type: "youtube", attrs: { src: "https://www.youtube.com/watch?v=abc" } }))).toBeNull();
    expect(ideaCover(doc({ type: "video", attrs: { src: "https://x.test/v.mp4" } }))).toBeNull();
    expect(ideaCover(doc(img({ src: "blob:https://x.test/1" })))).toBeNull();
    expect(ideaCover(doc(p()))).toBeNull();
  });
  it("drops sizes that aren't positive numbers", () => {
    expect(ideaCover(doc(img({ src: "https://x.test/a.png", width: 0, height: "abc" })))).toEqual({
      url: "https://x.test/a.png",
      width: null,
      height: null,
    });
    expect(ideaCover(doc(img({ src: "https://x.test/a.png", width: -1, height: 5 })))).toEqual({
      url: "https://x.test/a.png",
      width: null,
      height: 5,
    });
  });
});
