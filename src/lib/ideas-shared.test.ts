import { describe, expect, it } from "vitest";
import {
  ideaMentions,
  ideaSnippet,
  ideaSnippetFromText,
  ideaTitle,
  isEmptyIdea,
  parseIdeaDoc,
  ideaContentBytes,
  ideaDocForSave,
  ideaPlainText,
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
  it("titles with mention labels", () => {
    const d = doc(p(t("Let's look at "), mention({ label: "Design engineering" })));
    expect(ideaTitle(d)).toBe("Let's look at Design engineering");
  });
  it("hardBreak ends the title line", () => {
    const d = doc(p(t("Line one"), { type: "hardBreak" }, t("Line two")));
    expect(ideaTitle(d)).toBe("Line one");
    expect(ideaSnippet(d)).toBe("Line two");
  });
  it("title from a task item", () => {
    const d = doc({
      type: "taskList",
      content: [{ type: "taskItem", attrs: { checked: false }, content: [p(t("Buy pearls"))] }],
    });
    expect(ideaTitle(d)).toBe("Buy pearls");
  });
  it("title null when empty", () => {
    expect(ideaTitle(doc(p()))).toBeNull();
  });
  it("cuts long titles", () => {
    const title = ideaTitle(doc(p(t("a".repeat(200)))));
    expect(title).toHaveLength(120);
    expect(title!.endsWith("…")).toBe(true);
  });
  it("snippet skips title line", () => {
    const d = doc(p(t("Title")), p(t("second  line")), p(t("third")));
    expect(ideaSnippet(d)).toBe("second line third");
    expect(ideaPlainText(d)).toBe("Title\nsecond  line\nthird");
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
