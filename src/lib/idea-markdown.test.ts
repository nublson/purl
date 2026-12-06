import { describe, expect, it } from "vitest";
import type { FolderSummary } from "@/lib/folders";
import type { IdeaDetail, IdeaDoc, IdeaNode } from "@/lib/ideas-shared";
import type { ResourceLink } from "@/lib/links";
import type { Link } from "@/utils/links";
import {
  IDEA_URI_TEMPLATE,
  ideaResourceUri,
  renderIdeaMarkdown,
  type ResolvedMentions,
} from "./idea-markdown";

const NONE: ResolvedMentions = { links: new Map(), folders: new Map() };

const t = (text: string, marks?: IdeaNode["marks"]): IdeaNode => ({ type: "text", text, marks });
const p = (...content: IdeaNode[]): IdeaNode => ({ type: "paragraph", content });
const mention = (
  kind: "link" | "folder",
  id: string | null,
  label: string,
  url: string | null = null,
): IdeaNode => ({ type: "purlMention", attrs: { kind, id, label, url } });

function idea(content: IdeaNode[], title: string | null = "Title"): IdeaDetail {
  return {
    id: "i1",
    title,
    snippet: "",
    cover: null,
    updatedAt: Date.UTC(2026, 11, 3, 18, 40),
    createdAt: Date.UTC(2026, 11, 3, 9, 12),
    folderId: null,
    content: { type: "doc", content } as IdeaDoc,
  };
}

const folder: FolderSummary = {
  id: "f1",
  name: "Design engineering",
  slug: "design-engineering",
  emoji: "🛠",
  description: "UI craft",
  isPublic: false,
  position: 1,
  view: null,
  sharedView: null,
  linkCount: 1,
  ideaCount: 0,
};
const folderLink: ResourceLink = {
  url: "https://example.com/a",
  title: "A",
  description: null,
  domain: "example.com",
  contentType: "WEB",
  createdAt: new Date("2026-10-20T10:00:00Z"),
  folder: null,
};
function link(over: Partial<Link> = {}): Link {
  return {
    id: "l1",
    favicon: "",
    title: "nublson.com",
    description: "Portfolio",
    thumbnail: null,
    url: "https://nublson.com",
    domain: "nublson.com",
    contentType: "WEB",
    createdAt: new Date("2026-10-20T10:00:00Z"),
    folderId: null,
    mimeType: null,
    width: null,
    height: null,
    duration: null,
    frameable: null,
    embed: false,
    upload: false,
    ...over,
  };
}

describe("ideaResourceUri", () => {
  it("builds the uri", () => {
    expect(ideaResourceUri("abc")).toBe("purl://ideas/abc");
    expect(IDEA_URI_TEMPLATE).toBe("purl://ideas/{ideaId}");
  });
});

describe("renderIdeaMarkdown", () => {
  it("renders title, dates and body", () => {
    expect(renderIdeaMarkdown(idea([p(t("Hello"))]), NONE)).toBe(
      "# Title\n\n_Created 2026-12-03 09:12 UTC · Last edited 2026-12-03 18:40 UTC_\n\nHello\n",
    );
  });

  it("escapes Markdown in the title", () => {
    expect(renderIdeaMarkdown(idea([p(t("x"))], "Use [this] *now* _x_"), NONE)).toMatch(
      /^# Use \\\[this\\\] \\\*now\\\* \\_x\\_\n/,
    );
  });

  it("renders an untitled idea", () => {
    expect(renderIdeaMarkdown(idea([p(t("x"))], null), NONE)).toMatch(/^# New idea\n/);
  });

  it("shifts headings down one level", () => {
    const md = renderIdeaMarkdown(
      idea([
        { type: "heading", attrs: { level: 1 }, content: [t("A")] },
        { type: "heading", attrs: { level: 2 }, content: [t("B")] },
        { type: "heading", attrs: { level: 3 }, content: [t("C")] },
      ]),
      NONE,
    );
    expect(md).toContain("\n\n## A\n\n### B\n\n#### C\n");
  });

  it("renders marks", () => {
    const md = renderIdeaMarkdown(
      idea([
        p(
          t("a", [{ type: "bold" }]),
          t(" "),
          t("b", [{ type: "italic" }]),
          t(" "),
          t("c", [{ type: "link", attrs: { href: "https://x.com" } }]),
        ),
      ]),
      NONE,
    );
    expect(md).toContain("\n\n**a** _b_ [c](https://x.com)\n");
  });

  it("renders lists and task lists, nested", () => {
    const li = (...c: IdeaNode[]): IdeaNode => ({ type: "listItem", content: c });
    const ti = (checked: boolean, ...c: IdeaNode[]): IdeaNode => ({
      type: "taskItem",
      attrs: { checked },
      content: c,
    });
    const md = renderIdeaMarkdown(
      idea([
        {
          type: "bulletList",
          content: [
            li(p(t("one")), { type: "bulletList", content: [li(p(t("inner")))] }),
            li(p(t("two"))),
          ],
        },
        { type: "orderedList", content: [li(p(t("first"))), li(p(t("second")))] },
        { type: "taskList", content: [ti(true, p(t("done"))), ti(false, p(t("todo")))] },
      ]),
      NONE,
    );
    expect(md).toContain(
      "\n\n- one\n  - inner\n- two\n\n1. first\n2. second\n\n- [x] done\n- [ ] todo\n",
    );
  });

  it("renders hard breaks", () => {
    const md = renderIdeaMarkdown(idea([p(t("a"), { type: "hardBreak" }, t("b"))]), NONE);
    expect(md).toContain("\n\na\\\nb\n");
  });

  it("renders mentions inline and lists each once in References", () => {
    const doc = [
      p(
        t("See "),
        mention("folder", "f1", "stale"),
        t(" and "),
        mention("link", "l1", "stale", "https://nublson.com"),
        t(" and "),
        mention("link", "l1", "stale", "https://nublson.com"),
      ),
    ];
    const resolved: ResolvedMentions = {
      links: new Map([["l1", link()]]),
      folders: new Map([["f1", { folder, links: [folderLink] }]]),
    };
    expect(renderIdeaMarkdown(idea(doc), resolved)).toBe(
      [
        "# Title",
        "",
        "_Created 2026-12-03 09:12 UTC · Last edited 2026-12-03 18:40 UTC_",
        "",
        "See [Design engineering](purl://folders/f1) and [nublson.com](https://nublson.com) and [nublson.com](https://nublson.com)",
        "",
        "## References",
        "",
        "- [Design engineering](purl://folders/f1) · folder · UI craft",
        "  ## 2026-10-20",
        "",
        "  - [A](https://example.com/a) · example.com",
        "- [nublson.com](https://nublson.com) · Web · Portfolio",
        "",
      ].join("\n"),
    );
  });

  it("renders uploads", () => {
    const resolved: ResolvedMentions = {
      links: new Map([
        [
          "l2",
          link({ id: "l2", title: "photo", url: "https://blob.x/p.png", contentType: "IMAGE", upload: true }),
        ],
      ]),
      folders: new Map(),
    };
    const md = renderIdeaMarkdown(
      idea([p(mention("link", "l2", "x", "https://blob.x/p.png"))]),
      resolved,
    );
    expect(md).toContain("\n- [photo](https://blob.x/p.png) · Image · uploaded file\n");
  });

  it("renders removed items", () => {
    const md = renderIdeaMarkdown(
      idea([p(t("x "), mention("link", "gone", "Old link", "https://o.com"))]),
      NONE,
    );
    expect(md).toContain("\n\nx Old link (removed)\n");
    expect(md).toContain("\n- ~~Old link~~ · removed\n");
  });

  it("renders pending mentions as bare urls and omits them from References", () => {
    const md = renderIdeaMarkdown(idea([p(mention("link", null, "a", "https://a.com"))]), NONE);
    expect(md).toContain("\n\n<https://a.com>\n");
    expect(md).not.toContain("## References");
  });

  it("keeps intraword underscores and urls verbatim, escapes emphasis-like underscores", () => {
    const md = renderIdeaMarkdown(
      idea([p(t("snake_case _emph_ see https://x.com/a_b*c and *star* [x]"))]),
      NONE,
    );
    expect(md).toContain(
      "\n\nsnake_case \\_emph\\_ see https://x.com/a_b*c and \\*star\\* \\[x\\]\n",
    );
  });

  it("moves mark whitespace outside the markers and skips whitespace-only marks", () => {
    const md = renderIdeaMarkdown(
      idea([p(t("a"), t(" word ", [{ type: "bold" }]), t("b"), t("  ", [{ type: "italic" }]), t("c"))]),
      NONE,
    );
    expect(md).toContain("\n\na **word** b  c\n");
  });

  it("escapes ] in a mentioned link title and wraps urls with parens", () => {
    const resolved: ResolvedMentions = {
      links: new Map([["l3", link({ id: "l3", title: "a]b", url: "https://x.com/a(1)", description: null })]]),
      folders: new Map(),
    };
    const md = renderIdeaMarkdown(
      idea([p(mention("link", "l3", "x", "https://x.com/a(1)"))]),
      resolved,
    );
    expect(md).toContain("\n\n[a\\]b](<https://x.com/a(1)>)\n");
    expect(md).toContain("\n- [a\\]b](<https://x.com/a(1)>) · Web\n");
  });
});

describe("renderIdeaMarkdown media", () => {
  it("renders images, audio, video and YouTube as their links", () => {
    const B = "https://x.public.blob.vercel-storage.com/u";
    const out = renderIdeaMarkdown(
      idea([
        { type: "image", attrs: { src: `${B}/a.png`, alt: "a [b]" } },
        { type: "audio", attrs: { src: `${B}/a.mp3` } },
        { type: "video", attrs: { src: `${B}/a.mp4` } },
        { type: "youtube", attrs: { src: "https://youtu.be/dQw4w9WgXcQ" } },
      ]),
      NONE,
    );
    expect(out).toContain(`![a \\[b\\]](${B}/a.png)\n\n[Audio](${B}/a.mp3)\n\n[Video](${B}/a.mp4)\n\n[YouTube video](https://youtu.be/dQw4w9WgXcQ)`);
  });
});
