import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = { $queryRaw: vi.fn(), $executeRaw: vi.fn() };
vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    idea: { updateMany: vi.fn(), deleteMany: vi.fn() },
    link: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/links", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/links")>()),
  moveLinksToFolder: vi.fn(),
  deleteLinksForUser: vi.fn(),
}));

import { deleteFeedItemsForUser, moveFeedItemsToFolder } from "@/lib/feed";
import { moveIdeasToFolder } from "@/lib/ideas";
import { deleteLinksForUser, moveLinksToFolder } from "@/lib/links";
import prisma from "@/lib/prisma";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("moveIdeasToFolder", () => {
  it("reads previous folders, writes with raw SQL that leaves updatedAt alone", async () => {
    tx.$queryRaw.mockResolvedValue([
      { id: "i2", folderId: "f0" },
      { id: "i1", folderId: null },
    ]);
    const moved = await moveIdeasToFolder("u1", ["i1", "i2", "gone"], "f1");
    expect(moved).toEqual([
      { id: "i1", previousFolderId: null },
      { id: "i2", previousFolderId: "f0" },
    ]);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    const sql = (tx.$executeRaw.mock.calls[0][0] as string[]).join("?");
    expect(sql).toContain('UPDATE "ideas"');
    expect(sql).not.toContain("updatedAt");
    // Prisma's updateMany would bump @updatedAt.
    expect(prisma.idea.updateMany).not.toHaveBeenCalled();
  });
});

describe("moveFeedItemsToFolder", () => {
  it("tries only the ids not found as links as ideas, in request order", async () => {
    vi.mocked(moveLinksToFolder).mockResolvedValue({
      moved: [{ id: "l1", previousFolderId: null }],
      notFound: ["i1", "foreign"],
    });
    tx.$queryRaw.mockResolvedValue([{ id: "i1", folderId: "f0" }]);
    const result = await moveFeedItemsToFolder("u1", ["i1", "l1", "foreign"], "f1", {
      includeIdeas: true,
    });
    expect(result).toEqual({
      moved: [
        { id: "i1", previousFolderId: "f0" },
        { id: "l1", previousFolderId: null },
      ],
      notFound: ["foreign"],
    });
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([["i1", "foreign"], "u1"]);
  });

  it("skips ideas when every id was a link", async () => {
    vi.mocked(moveLinksToFolder).mockResolvedValue({
      moved: [{ id: "l1", previousFolderId: null }],
      notFound: [],
    });
    await moveFeedItemsToFolder("u1", ["l1"], null, { includeIdeas: true });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("tries ids as links only when Ideas is off", async () => {
    vi.mocked(moveLinksToFolder).mockResolvedValue({
      moved: [{ id: "l1", previousFolderId: null }],
      notFound: ["i1"],
    });
    const result = await moveFeedItemsToFolder("u1", ["l1", "i1"], "f1", {
      includeIdeas: false,
    });
    expect(result).toEqual({
      moved: [{ id: "l1", previousFolderId: null }],
      notFound: ["i1"],
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("deleteFeedItemsForUser", () => {
  it("deletes links and ideas, skipping foreign ids", async () => {
    vi.mocked(prisma.link.findMany).mockResolvedValue([{ id: "l1" }] as never);
    vi.mocked(deleteLinksForUser).mockResolvedValue(1);
    vi.mocked(prisma.idea.deleteMany).mockResolvedValue({ count: 1 } as never);
    const n = await deleteFeedItemsForUser("u1", ["l1", "i1", "foreign"], {
      includeIdeas: true,
    });
    expect(n).toBe(2);
    expect(deleteLinksForUser).toHaveBeenCalledWith("u1", ["l1"]);
    expect(prisma.idea.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["i1", "foreign"] }, userId: "u1" },
    });
  });

  it("deletes links only when Ideas is off", async () => {
    vi.mocked(deleteLinksForUser).mockResolvedValue(1);
    const n = await deleteFeedItemsForUser("u1", ["l1", "i1"], {
      includeIdeas: false,
    });
    expect(n).toBe(1);
    expect(deleteLinksForUser).toHaveBeenCalledWith("u1", ["l1", "i1"]);
    expect(prisma.link.findMany).not.toHaveBeenCalled();
    expect(prisma.idea.deleteMany).not.toHaveBeenCalled();
  });
});
