import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: { idea: { findMany: vi.fn() } },
}));
vi.mock("@/lib/links", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/links")>()),
  listLinksForUser: vi.fn(),
}));

import { getFeedPage } from "@/lib/feed";
import {
  listLinksForUser,
  MAX_LINK_SEARCH_QUERY_LENGTH,
  parseLinksCursor,
} from "@/lib/links";
import prisma from "@/lib/prisma";

const T = (n: number) => new Date(Date.UTC(2026, 11, 1, 12, 0, n));

type LinkRow = Awaited<ReturnType<typeof listLinksForUser>>["links"][number];

function link(id: string, createdAt: Date): LinkRow {
  return { id, createdAt } as unknown as LinkRow;
}

function ideaRow(id: string, updatedAt: Date, text = "Title\nbody") {
  return { id, userId: "u", title: "Title", text, folderId: null, updatedAt };
}

/** Fakes that honour the cursor and limit like the real queries. */
function seed(
  links: LinkRow[],
  ideas: ReturnType<typeof ideaRow>[],
) {
  const past = (at: Date, id: string, cursor: string | null) => {
    const p = parseLinksCursor(cursor ?? null);
    if (!p) return true;
    return (
      at < p.createdAt || (at.getTime() === p.createdAt.getTime() && id < (p.id ?? ""))
    );
  };
  vi.mocked(listLinksForUser).mockImplementation(async (_u, o) => ({
    links: links
      .filter((l) => past(l.createdAt, l.id, o.cursor))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, o.limit),
    nextCursor: null,
  }));
  // The ideas query is Prisma's: evaluate the `where` listIdeasPage builds
  // (cursor included) against the rows, like the links fake does.
  vi.mocked(prisma.idea.findMany).mockImplementation((async (args: {
    where: Where;
    take: number;
  }) =>
    ideas
      .filter((row) => matches(row, args.where))
      .sort(
        (a, b) =>
          b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? 1 : -1),
      )
      .slice(0, args.take)) as never);
}

type Where = Record<string, unknown>;

/** Just enough of Prisma's filter semantics for listIdeasPage's `where`. */
function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "AND") return (cond as Where[]).every((w) => matches(row, w));
    if (key === "OR") return (cond as Where[]).some((w) => matches(row, w));
    const value = row[key];
    if (cond instanceof Date) {
      return value instanceof Date && value.getTime() === cond.getTime();
    }
    if (cond && typeof cond === "object") {
      const c = cond as { lt?: unknown; contains?: string; not?: unknown };
      if ("lt" in c) return (value as Date | string) < (c.lt as Date | string);
      if ("contains" in c) {
        return String(value ?? "").toLowerCase().includes(c.contains!.toLowerCase());
      }
      if ("not" in c) return value !== c.not;
      return true;
    }
    return value === cond;
  });
}

const feedId = (i: { kind: string; link?: { id: string }; idea?: { id: string } }) =>
  i.kind === "link" ? i.link!.id : i.idea!.id;

beforeEach(() => {
  vi.mocked(listLinksForUser).mockReset();
  vi.mocked(prisma.idea.findMany).mockReset();
});

describe("getFeedPage", () => {
  it("merges links and ideas by sortAt", async () => {
    seed(
      [link("l1", T(40)), link("l2", T(10))],
      [ideaRow("i1", T(30)), ideaRow("i2", T(20))],
    );
    const { items } = await getFeedPage("u", { includeIdeas: true, limit: 10 });
    expect(items.map((i) => (i.kind === "link" ? i.link.id : i.idea.id))).toEqual([
      "l1",
      "i1",
      "i2",
      "l2",
    ]);
  });

  it("asks each source for limit + 1 and returns limit with nextCursor = last item key", async () => {
    seed(
      [link("l1", T(40)), link("l2", T(10))],
      [ideaRow("i1", T(30)), ideaRow("i2", T(20))],
    );
    const { items, nextCursor } = await getFeedPage("u", { includeIdeas: true, limit: 2 });
    expect(vi.mocked(listLinksForUser).mock.calls[0][1].limit).toBe(3);
    expect(vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.take).toBe(3);
    expect(items).toHaveLength(2);
    expect(nextCursor).toBe(`${T(30).toISOString()}_i1`);
  });

  it("nextCursor is null when both sources are exhausted", async () => {
    seed([link("l1", T(40))], [ideaRow("i1", T(30))]);
    const { items, nextCursor } = await getFeedPage("u", { includeIdeas: true, limit: 2 });
    expect(items).toHaveLength(2);
    expect(nextCursor).toBeNull();
  });

  it("pages across a sortAt tie between a link and an idea", async () => {
    seed([link("b", T(10))], [ideaRow("a", T(10))]);
    const first = await getFeedPage("u", { includeIdeas: true, limit: 1 });
    expect(first.items.map((i) => (i.kind === "link" ? i.link.id : i.idea.id))).toEqual(["b"]);
    expect(first.nextCursor).toBe(`${T(10).toISOString()}_b`);

    const second = await getFeedPage("u", { includeIdeas: true, limit: 1, cursor: first.nextCursor });
    expect(second.items.map((i) => (i.kind === "link" ? i.link.id : i.idea.id))).toEqual(["a"]);
    expect(second.nextCursor).toBeNull();
    const where = vi.mocked(prisma.idea.findMany).mock.calls[1][0]?.where as {
      AND: { OR: unknown[] }[];
    };
    expect(where.AND[0].OR).toEqual([
      { updatedAt: { lt: T(10) } },
      { updatedAt: T(10), id: { lt: "b" } },
    ]);
  });

  it("with query matches idea text", async () => {
    seed([], []);
    await getFeedPage("u", { includeIdeas: true, limit: 5, query: "milk" });
    const where = vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.where as {
      AND: { OR: unknown[] }[];
    };
    expect(where.AND[0].OR).toEqual([
      { title: { contains: "milk", mode: "insensitive" } },
      { text: { contains: "milk", mode: "insensitive" } },
    ]);
  });

  it("with folderId filters both sources", async () => {
    seed([], []);
    await getFeedPage("u", { includeIdeas: true, limit: 5, folderId: "f1" });
    expect(vi.mocked(listLinksForUser).mock.calls[0][1].folderId).toBe("f1");
    expect(vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.where).toMatchObject({
      userId: "u",
      folderId: "f1",
    });
  });

  it("walks interleaved links and ideas two at a time with no gaps or repeats", async () => {
    const links = [link("l5", T(50)), link("l4", T(40)), link("m", T(30)), link("l1", T(10))];
    // "m" (a link) and "n" (an idea) share T(30): ties break by id desc.
    const ideas = [ideaRow("i6", T(60)), ideaRow("n", T(30)), ideaRow("i2", T(20))];
    seed(links, ideas);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await getFeedPage("u", { includeIdeas: true, limit: 2, cursor });
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map(feedId));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);

    expect(seen).toEqual(["i6", "l5", "l4", "n", "m", "i2", "l1"]);
    expect(new Set(seen).size).toBe(7);
    expect(pages).toBe(4);
  });

  it("skips the ideas query entirely when Ideas is off", async () => {
    seed([link("l1", T(40))], [ideaRow("i1", T(50))]);
    const { items } = await getFeedPage("u", { includeIdeas: false, limit: 10 });
    expect(items.map(feedId)).toEqual(["l1"]);
    expect(prisma.idea.findMany).not.toHaveBeenCalled();
  });

  it("cuts an idea search query like the links search", async () => {
    seed([], []);
    await getFeedPage("u", { includeIdeas: true, limit: 5, query: "x".repeat(500) });
    const where = vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.where as {
      AND: { OR: { title?: { contains: string } }[] }[];
    };
    expect(where.AND[0].OR[0].title?.contains).toHaveLength(MAX_LINK_SEARCH_QUERY_LENGTH);
  });
});
