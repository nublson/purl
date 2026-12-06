import { describe, expect, it } from "vitest";
import {
  countFeedItems,
  feedItemNoun,
  feedLinks,
  groupFeedByDate,
  mergeFeedGroups,
  parseJsonFeedGroups,
  type FeedItem,
  type IdeaItem,
} from "./feed";
import type { Link } from "./links";

const NOW = new Date("2026-12-04T12:00:00Z");

function link(id: string, createdAt: Date): Link {
  return {
    id,
    favicon: "",
    title: id,
    description: null,
    thumbnail: null,
    url: `https://example.com/${id}`,
    domain: "example.com",
    contentType: "WEB",
    createdAt,
    folderId: null,
    mimeType: null,
    width: null,
    height: null,
    duration: null,
    frameable: null,
    embed: false,
    upload: false,
  };
}

function idea(id: string, updatedAt: Date): IdeaItem {
  return { id, title: id, snippet: "s", cover: null, folderId: null, updatedAt };
}

const L = (id: string, d: Date): FeedItem => ({ kind: "link", link: link(id, d) });
const I = (id: string, d: Date): FeedItem => ({ kind: "idea", idea: idea(id, d) });

describe("feed", () => {
  it("groupFeedByDate buckets ideas by updatedAt and links by createdAt", () => {
    const groups = groupFeedByDate(
      [
        L("l1", new Date("2026-12-04T09:00:00Z")),
        I("i1", new Date("2026-12-04T10:00:00Z")),
      ],
      { now: NOW, timeZone: "UTC" },
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("Today");
    expect(groups[0].items).toHaveLength(2);
  });

  it("groupFeedByDate puts an idea edited today in Today though created long ago", () => {
    const groups = groupFeedByDate(
      [I("i1", new Date("2026-12-04T08:00:00Z")), L("old", new Date("2026-11-01T08:00:00Z"))],
      { now: NOW, timeZone: "UTC" },
    );
    expect(groups[0].label).toBe("Today");
    expect(groups[0].items.map((i) => (i.kind === "idea" ? i.idea.id : i.link.id))).toEqual(["i1"]);
    expect(groups).toHaveLength(2);
  });

  it("groupFeedByDate orders by sortAt desc then id desc", () => {
    const t = new Date("2026-12-04T10:00:00Z");
    const groups = groupFeedByDate(
      [
        L("a", new Date("2026-12-04T09:00:00Z")),
        L("b", t),
        I("c", t),
        I("z", new Date("2026-12-04T11:00:00Z")),
      ],
      { now: NOW, timeZone: "UTC" },
    );
    const ids = groups[0].items.map((i) => (i.kind === "idea" ? i.idea.id : i.link.id));
    expect(ids).toEqual(["z", "c", "b", "a"]);
  });

  it("mergeFeedGroups keeps the first copy of a kind:id", () => {
    const d = new Date("2026-12-04T10:00:00Z");
    const first = { label: "Today", items: [L("x", d), I("x", d)] };
    const second = {
      label: "Today",
      items: [{ kind: "link" as const, link: { ...link("x", d), title: "dup" } }, L("y", d)],
    };
    const merged = mergeFeedGroups([first], [second]);
    expect(countFeedItems(merged)).toBe(3);
    const first0 = merged[0].items[0];
    expect(first0.kind === "link" && first0.link.title).toBe("x");
    expect(feedLinks(merged).map((l) => l.id)).toEqual(["x", "y"]);
  });

  it("parseJsonFeedGroups revives createdAt and updatedAt", () => {
    const parsed = parseJsonFeedGroups([
      {
        label: "Today",
        items: [
          { kind: "link", link: { ...link("l", NOW), createdAt: NOW.toISOString() } },
          { kind: "idea", idea: { ...idea("i", NOW), updatedAt: NOW.toISOString() } },
        ],
      },
    ]);
    const [a, b] = parsed[0].items;
    expect(a.kind === "link" && a.link.createdAt).toEqual(NOW);
    expect(b.kind === "idea" && b.idea.updatedAt).toEqual(NOW);
  });
});

describe("feedItemNoun", () => {
  it("names a link a link and an idea an idea (the move toast's noun)", () => {
    const idea: IdeaItem = {
      id: "i1",
      title: null,
      snippet: "",
      cover: null,
      folderId: null,
      updatedAt: new Date(0),
    };
    expect(feedItemNoun({ kind: "idea", idea })).toBe("idea");
    expect(feedItemNoun({ kind: "link", link: { id: "l1" } as Link })).toBe("link");
  });
});
