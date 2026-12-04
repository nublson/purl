import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: { idea: { findMany: vi.fn() } },
}));
vi.mock("@/lib/links", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/links")>()),
  listLinksForUser: vi.fn(),
}));

import { getFeedPage } from "@/lib/feed";
import { listLinksForUser, parseLinksCursor } from "@/lib/links";
import prisma from "@/lib/prisma";

const T = (n: number) => new Date(Date.UTC(2026, 11, 1, 12, 0, n));

type LinkRow = Awaited<ReturnType<typeof listLinksForUser>>["links"][number];

function link(id: string, createdAt: Date): LinkRow {
  return { id, createdAt } as unknown as LinkRow;
}

function ideaRow(id: string, updatedAt: Date, text = "Title\nbody") {
  return { id, title: "Title", text, folderId: null, updatedAt };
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
  vi.mocked(prisma.idea.findMany).mockImplementation((async (args: {
    where: { AND?: { OR?: unknown }[] };
    take: number;
  }) => {
    void args.where;
    return ideas.slice(0, args.take);
  }) as never);
}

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
    const { items } = await getFeedPage("u", { limit: 10 });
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
    const { items, nextCursor } = await getFeedPage("u", { limit: 2 });
    expect(vi.mocked(listLinksForUser).mock.calls[0][1].limit).toBe(3);
    expect(vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.take).toBe(3);
    expect(items).toHaveLength(2);
    expect(nextCursor).toBe(`${T(30).toISOString()}_i1`);
  });

  it("nextCursor is null when both sources are exhausted", async () => {
    seed([link("l1", T(40))], [ideaRow("i1", T(30))]);
    const { items, nextCursor } = await getFeedPage("u", { limit: 2 });
    expect(items).toHaveLength(2);
    expect(nextCursor).toBeNull();
  });

  it("pages across a sortAt tie between a link and an idea", async () => {
    seed([link("b", T(10))], [ideaRow("a", T(10))]);
    const first = await getFeedPage("u", { limit: 1 });
    expect(first.items.map((i) => (i.kind === "link" ? i.link.id : i.idea.id))).toEqual(["b"]);
    expect(first.nextCursor).toBe(`${T(10).toISOString()}_b`);

    const second = await getFeedPage("u", { limit: 1, cursor: first.nextCursor });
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
    await getFeedPage("u", { limit: 5, query: "milk" });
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
    await getFeedPage("u", { limit: 5, folderId: "f1" });
    expect(vi.mocked(listLinksForUser).mock.calls[0][1].folderId).toBe("f1");
    expect(vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.where).toMatchObject({
      userId: "u",
      folderId: "f1",
    });
  });
});
