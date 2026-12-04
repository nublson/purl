import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetSessionUser = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: mockGetSessionUser }));

const mockSearch = vi.fn();
vi.mock("@/lib/links", () => ({ searchLinksForUser: mockSearch }));

const mockSearchFeed = vi.fn();
vi.mock("@/lib/feed", () => ({ searchFeedNotInFolder: mockSearchFeed }));

class MockFolderNotFoundError extends Error {}
vi.mock("@/lib/folders", () => ({ FolderNotFoundError: MockFolderNotFoundError }));

vi.mock("@/lib/serialize-link", () => ({ serializeLink: (link: unknown) => link }));

const { GET } = await import("./route");

const get = (query: string) =>
  GET(new NextRequest(`http://localhost/api/links/search${query}`));

describe("GET /api/links/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionUser.mockResolvedValue({ id: "user-1" });
    mockSearch.mockResolvedValue({ links: [{ id: "l1" }], hasMore: true });
  });

  it("searches links only, with the query and limit, without notInFolderId", async () => {
    const res = await get("?q=react&limit=20");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ links: [{ id: "l1" }], hasMore: true });
    expect(mockSearch).toHaveBeenCalledWith("user-1", {
      query: "react",
      notInFolderId: undefined,
      limit: 20,
    });
    expect(mockSearchFeed).not.toHaveBeenCalled();
  });

  it("with notInFolderId and include=ideas returns links and ideas outside the folder as items", async () => {
    const idea = { id: "i1", title: "T", snippet: "", folderId: null, updatedAt: "2026-12-01T00:00:00.000Z" };
    mockSearchFeed.mockResolvedValue({
      items: [{ kind: "link", link: { id: "l1" } }, { kind: "idea", idea }],
      hasMore: false,
    });
    const res = await get("?q=react&notInFolderId=f1&limit=20&include=ideas");
    expect(await res.json()).toEqual({
      items: [{ kind: "link", link: { id: "l1" } }, { kind: "idea", idea }],
      hasMore: false,
    });
    expect(mockSearchFeed).toHaveBeenCalledWith("user-1", {
      query: "react",
      notInFolderId: "f1",
      limit: 20,
      includeIdeas: false,
    });
  });

  it("with notInFolderId alone stays links-only (the Add links popover)", async () => {
    const res = await get("?q=react&notInFolderId=f1&limit=10");
    expect(await res.json()).toEqual({ links: [{ id: "l1" }], hasMore: true });
    expect(mockSearch).toHaveBeenCalledWith("user-1", {
      query: "react",
      notInFolderId: "f1",
      limit: 10,
    });
    expect(mockSearchFeed).not.toHaveBeenCalled();
  });

  it("defaults to everything, 50 at a time, and ignores a bad limit", async () => {
    await get("?limit=abc");
    expect(mockSearch).toHaveBeenCalledWith("user-1", {
      query: "",
      notInFolderId: undefined,
      limit: 50,
    });
  });

  it("returns 401 without a session and 404 for someone else's folder", async () => {
    mockGetSessionUser.mockResolvedValueOnce(null);
    expect((await get("")).status).toBe(401);

    mockSearchFeed.mockRejectedValueOnce(new MockFolderNotFoundError());
    expect((await get("?notInFolderId=nope&include=ideas")).status).toBe(404);

    mockSearch.mockRejectedValueOnce(new MockFolderNotFoundError());
    expect((await get("?notInFolderId=nope")).status).toBe(404);
  });
});
