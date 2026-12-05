import { describe, expect, it } from "vitest";
import { groupLinksByDate, type Link } from "./links";

function link(createdAt: Date, title: string, folderId: string | null = null): Link {
  return {
    id: `id-${title}`,
    favicon: "",
    title,
    url: "https://example.com",
    domain: "example.com",
    contentType: "WEB",
    description: null,
    thumbnail: null,
    createdAt,
    folderId,
    mimeType: null,
    width: null,
    height: null,
    duration: null,
    frameable: null,
    embed: false,
    upload: false,
  };
}

describe("groupLinksByDate", () => {
  const opts = { now: new Date("2026-09-26T12:00:00Z"), timeZone: "UTC" };

  it("groups links under chronological labels", () => {
    const today = new Date("2026-09-26T09:00:00Z");
    const yesterday = new Date("2026-09-25T09:00:00Z");
    const thisWeek = new Date("2026-09-22T09:00:00Z");
    const lastWeek = new Date("2026-09-15T09:00:00Z");
    const august = new Date("2026-08-10T09:00:00Z");
    const december2025 = new Date("2025-12-01T09:00:00Z");
    const links: Link[] = [
      link(august, "august"),
      link(today, "today"),
      link(december2025, "december2025"),
      link(lastWeek, "lastWeek"),
      link(yesterday, "yesterday"),
      link(thisWeek, "thisWeek"),
    ];
    const groups = groupLinksByDate(links, opts);
    expect(groups.map((g) => g.label)).toEqual([
      "Today",
      "Yesterday",
      "This week",
      "Last week",
      "August",
      "December 2025",
    ]);
  });

  it("sorts newest-first within a group", () => {
    const today1 = new Date("2026-09-26T10:00:00Z");
    const today2 = new Date("2026-09-26T12:00:00Z");
    const links: Link[] = [link(today1, "first"), link(today2, "second")];
    const groups = groupLinksByDate(links, opts);
    expect(groups[0].links.map((l) => l.title)).toEqual(["second", "first"]);
  });

  it("returns [] for no links", () => {
    expect(groupLinksByDate([], opts)).toEqual([]);
  });

  it("falls back to UTC and does not throw for an invalid time zone", () => {
    const today = new Date("2026-09-26T09:00:00Z");
    const links: Link[] = [link(today, "today")];
    const groups = groupLinksByDate(links, {
      now: opts.now,
      timeZone: "Mars/Base",
    });
    expect(groups.map((g) => g.label)).toEqual(["Today"]);
  });
});
