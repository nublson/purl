import { describe, expect, it } from "vitest";
import {
  mentionAttrsFor,
  mentionHref,
  rankMentionResults,
  toMentionLink,
  type MentionFolder,
} from "@/lib/idea-mentions";
import type { MentionLink } from "@/lib/ideas-shared";

const folder = (id: string, name: string): MentionFolder => ({
  id,
  name,
  emoji: "🦪",
  slug: name.toLowerCase().replace(/\s+/g, "-"),
});

const link = (id: string, extra: Partial<MentionLink> = {}): MentionLink => ({
  id,
  title: `Link ${id}`,
  url: `https://example.com/${id}`,
  favicon: "https://example.com/favicon.ico",
  thumbnail: null,
  contentType: "WEB",
  upload: false,
  ...extra,
});

describe("rankMentionResults", () => {
  const folders = [
    folder("f1", "Reading"),
    folder("f2", "Recipes"),
    folder("f3", "Travel"),
    folder("f4", "Read later"),
    folder("f5", "Music"),
    folder("f6", "Movies"),
  ];

  it("lists matching folders first, in menu order, then links", () => {
    const rows = rankMentionResults("rea", folders, [link("a"), link("b")]);
    expect(rows.map((r) => (r.kind === "folder" ? r.folder.id : r.link.id)))
      .toEqual(["f1", "f4", "a", "b"]);
  });

  it("matches folder names case-insensitively and ignores surrounding space", () => {
    const rows = rankMentionResults("  TRAV ", folders, []);
    expect(rows).toEqual([{ kind: "folder", folder: folders[2] }]);
  });

  it("caps at 5 folders and 8 links for a query", () => {
    const many = Array.from({ length: 10 }, (_, i) => folder(`x${i}`, `M ${i}`));
    const links = Array.from({ length: 12 }, (_, i) => link(`l${i}`));
    const rows = rankMentionResults("m", many, links);
    expect(rows.filter((r) => r.kind === "folder")).toHaveLength(5);
    expect(rows.filter((r) => r.kind === "link")).toHaveLength(8);
  });

  it("shows the first 5 folders and 5 recent links for an empty query", () => {
    const links = Array.from({ length: 8 }, (_, i) => link(`l${i}`));
    const rows = rankMentionResults("", folders, links);
    expect(rows.slice(0, 5).map((r) => r.kind === "folder" && r.folder.id))
      .toEqual(["f1", "f2", "f3", "f4", "f5"]);
    expect(rows.slice(5).map((r) => r.kind === "link" && r.link.id))
      .toEqual(["l0", "l1", "l2", "l3", "l4"]);
  });

  it("lists a link repeated in the answer once", () => {
    const rows = rankMentionResults("x", [], [link("a"), link("a")]);
    expect(rows).toHaveLength(1);
  });
});

describe("mentionAttrsFor", () => {
  it("builds folder attrs without a url", () => {
    expect(mentionAttrsFor({ kind: "folder", folder: folder("f1", "Reading") }))
      .toEqual({ kind: "folder", id: "f1", label: "Reading", url: null });
  });

  it("builds link attrs, labelled by the URL when the title is empty", () => {
    expect(mentionAttrsFor({ kind: "link", link: link("a", { title: "" }) }))
      .toEqual({
        kind: "link",
        id: "a",
        label: "https://example.com/a",
        url: "https://example.com/a",
      });
  });
});

describe("mentionHref", () => {
  const folders = [folder("f1", "Reading list")];

  it("is pending for a chip without an id", () => {
    expect(
      mentionHref(
        { kind: "link", id: null, label: "x", url: "https://a.test/" },
        folders,
        [],
      ),
    ).toEqual({ state: "pending", url: "https://a.test/" });
  });

  it("goes to the folder page by its current slug", () => {
    const target = mentionHref(
      { kind: "folder", id: "f1", label: "Old name", url: null },
      folders,
      [],
    );
    expect(target).toMatchObject({
      state: "folder",
      href: "/folders/reading-list",
    });
  });

  it("opens a link in a new tab", () => {
    expect(
      mentionHref(
        { kind: "link", id: "a", label: "A", url: null },
        [],
        [link("a")],
      ),
    ).toMatchObject({ state: "link", href: "https://example.com/a", newTab: true });
  });

  it("opens an uploaded image or video in the viewer", () => {
    for (const contentType of ["IMAGE", "VIDEO"] as const) {
      expect(
        mentionHref(
          { kind: "link", id: "a", label: "A", url: null },
          [],
          [link("a", { upload: true, contentType })],
        ),
      ).toMatchObject({ href: "/home?pearl=a", newTab: false });
    }
  });

  it("opens an uploaded audio file and a saved image link by URL", () => {
    expect(
      mentionHref(
        { kind: "link", id: "a", label: "A", url: null },
        [],
        [link("a", { upload: true, contentType: "AUDIO" })],
      ),
    ).toMatchObject({ newTab: true });
    expect(
      mentionHref(
        { kind: "link", id: "a", label: "A", url: null },
        [],
        [link("a", { contentType: "IMAGE" })],
      ),
    ).toMatchObject({ newTab: true });
  });

  it("is unknown when the id matches nothing", () => {
    expect(
      mentionHref({ kind: "folder", id: "gone", label: "G", url: null }, folders, []),
    ).toEqual({ state: "unknown" });
    expect(
      mentionHref({ kind: "link", id: "gone", label: "G", url: null }, [], [link("a")]),
    ).toEqual({ state: "unknown" });
  });
});

describe("toMentionLink", () => {
  it("keeps only the mention fields of a serialized link", () => {
    expect(
      toMentionLink({
        id: "a",
        url: "https://a.test/",
        title: "A",
        favicon: "https://a.test/f.png",
        thumbnail: "https://a.test/t.webp",
        contentType: "VIDEO",
        upload: true,
        description: "ignored",
      }),
    ).toEqual({
      id: "a",
      url: "https://a.test/",
      title: "A",
      favicon: "https://a.test/f.png",
      thumbnail: "https://a.test/t.webp",
      contentType: "VIDEO",
      upload: true,
    });
  });

  it("rejects a body without an id or url", () => {
    expect(toMentionLink({ error: "Not found" })).toBeNull();
    expect(toMentionLink(null)).toBeNull();
  });
});
