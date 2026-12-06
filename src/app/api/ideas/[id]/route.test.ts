import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetBrowserSessionUserId = vi.fn();
vi.mock("@/lib/require-browser-session", () => ({
  getBrowserSessionUserId: mockGetBrowserSessionUserId,
}));

const mockIdeasEnabledFor = vi.fn();
vi.mock("@/lib/ideas-access", () => ({ ideasEnabledFor: mockIdeasEnabledFor }));

const mockBroadcast = vi.fn();
vi.mock("@/lib/realtime-broadcast", () => ({ broadcastLinksChanged: mockBroadcast }));

const mockMoveIdea = vi.fn();
const mockGetIdea = vi.fn();
const mockUpdateIdea = vi.fn();
const mockDeleteIdea = vi.fn();
const mockMentionLinks = vi.fn();
vi.mock("@/lib/ideas", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ideas")>("@/lib/ideas");
  return {
    ...actual,
    getIdea: mockGetIdea,
    moveIdea: mockMoveIdea,
    updateIdea: mockUpdateIdea,
    deleteIdea: mockDeleteIdea,
    ideaMentionLinks: mockMentionLinks,
  };
});

const { GET, PATCH, DELETE } = await import("./route");
const { IdeaContentError, IdeaNotFoundError, IdeaLimitError } = await import(
  "@/lib/ideas"
);

const ctx = { params: Promise.resolve({ id: "i1" }) };
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/ideas/i1", {
    method,
    body:
      body === undefined
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });
const content = { type: "doc", content: [] };

beforeEach(() => {
  vi.resetAllMocks();
  mockGetBrowserSessionUserId.mockResolvedValue("u1");
  mockIdeasEnabledFor.mockReturnValue(true);
});

describe("auth and switch", () => {
  it.each([
    ["GET", () => GET(req("GET"), ctx)],
    ["PATCH", () => PATCH(req("PATCH", { content }), ctx)],
    ["DELETE", () => DELETE(req("DELETE"), ctx)],
  ])("%s: 401 without session", async (_m, call) => {
    mockGetBrowserSessionUserId.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it.each([
    ["GET", () => GET(req("GET"), ctx)],
    ["PATCH", () => PATCH(req("PATCH", { content }), ctx)],
    ["DELETE", () => DELETE(req("DELETE"), ctx)],
  ])("%s: 404 and no ideas call when switch off", async (_m, call) => {
    mockIdeasEnabledFor.mockReturnValue(false);
    const res = await call();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
    expect(mockGetIdea).not.toHaveBeenCalled();
    expect(mockUpdateIdea).not.toHaveBeenCalled();
    expect(mockDeleteIdea).not.toHaveBeenCalled();
    expect(mockMentionLinks).not.toHaveBeenCalled();
  });
});

describe("GET /api/ideas/[id]", () => {
  it("404 when missing", async () => {
    mockGetIdea.mockResolvedValue(null);
    expect((await GET(req("GET"), ctx)).status).toBe(404);
  });

  it("200 with idea and its mention links", async () => {
    const idea = { id: "i1", content };
    const links = [
      {
        id: "l1",
        title: "T",
        url: "https://a.test",
        favicon: "f",
        contentType: "WEB",
        upload: false,
      },
    ];
    mockGetIdea.mockResolvedValue(idea);
    mockMentionLinks.mockResolvedValue(links);
    const res = await GET(req("GET"), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ idea, links });
    expect(mockMentionLinks).toHaveBeenCalledWith("u1", content);
  });
});

describe("PATCH /api/ideas/[id]", () => {
  it("400 on bad JSON", async () => {
    const res = await PATCH(req("PATCH", "{nope"), ctx);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("400 on JSON that isn't an object", async () => {
    for (const body of ['"x"', "3", "true", "[]", "null"]) {
      const res = await PATCH(req("PATCH", body), ctx);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid JSON body" });
    }
  });

  it("200 updates", async () => {
    const idea = { id: "i1", content };
    mockUpdateIdea.mockResolvedValue({ idea, listChanged: false });
    const res = await PATCH(req("PATCH", { content }), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ idea });
    expect(mockUpdateIdea).toHaveBeenCalledWith("u1", "i1", { content });
  });

  it("404 when not found", async () => {
    mockUpdateIdea.mockRejectedValue(new IdeaNotFoundError());
    const res = await PATCH(req("PATCH", { content }), ctx);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("400 with code on IdeaContentError", async () => {
    mockUpdateIdea.mockRejectedValue(new IdeaContentError("TOO_LARGE", "Big"));
    const res = await PATCH(req("PATCH", { content }), ctx);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Big", code: "TOO_LARGE" });
  });

  it("403 on IdeaLimitError", async () => {
    mockUpdateIdea.mockRejectedValue(new IdeaLimitError("Full"));
    const res = await PATCH(req("PATCH", { content }), ctx);
    expect(res.status).toBe(403);
  });
});

describe("PATCH /api/ideas/[id] title", () => {
  it("a title alone updates only the title, normalized", async () => {
    mockUpdateIdea.mockResolvedValue({ idea: { id: "i1" }, listChanged: true });
    await PATCH(req("PATCH", { title: "  Trip \n plan " }), ctx);
    expect(mockUpdateIdea).toHaveBeenCalledWith("u1", "i1", { title: "Trip plan" });
    expect(mockBroadcast).toHaveBeenCalled();
  });

  it("an empty title clears it; content with an omitted title leaves it out", async () => {
    mockUpdateIdea.mockResolvedValue({ idea: { id: "i1" }, listChanged: false });
    await PATCH(req("PATCH", { content, title: "  " }), ctx);
    expect(mockUpdateIdea).toHaveBeenLastCalledWith("u1", "i1", { content, title: null });
    await PATCH(req("PATCH", { content }), ctx);
    expect(mockUpdateIdea).toHaveBeenLastCalledWith("u1", "i1", { content });
  });

  it.each([["a".repeat(121)], [42]])("400 INVALID_TITLE for %s, writes nothing", async (title) => {
    const res = await PATCH(req("PATCH", { title, folderId: "f1" }), ctx);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_TITLE");
    expect(mockUpdateIdea).not.toHaveBeenCalled();
    expect(mockMoveIdea).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/ideas/[id]", () => {
  it("204 deletes", async () => {
    mockDeleteIdea.mockResolvedValue(undefined);
    const res = await DELETE(req("DELETE"), ctx);
    expect(res.status).toBe(204);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(mockDeleteIdea).toHaveBeenCalledWith("u1", "i1");
  });

  it("404 when not found", async () => {
    mockDeleteIdea.mockRejectedValue(new IdeaNotFoundError());
    expect((await DELETE(req("DELETE"), ctx)).status).toBe(404);
  });
});

describe("PATCH /api/ideas/[id] folderId and broadcast", () => {
  it("{ folderId: null } unfiles the idea", async () => {
    const idea = { id: "i1", folderId: null, content };
    mockMoveIdea.mockResolvedValue({ previousFolderId: "f0" });
    mockGetIdea.mockResolvedValue(idea);
    const res = await PATCH(req("PATCH", { folderId: null }), ctx);
    expect(res.status).toBe(200);
    expect(mockMoveIdea).toHaveBeenCalledWith("u1", "i1", null);
    expect(mockUpdateIdea).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ idea });
  });

  it("content with folderId moves then updates", async () => {
    const idea = { id: "i1", folderId: "f1", content };
    mockMoveIdea.mockResolvedValue({ previousFolderId: null });
    mockUpdateIdea.mockResolvedValue({ idea, listChanged: false });
    const res = await PATCH(req("PATCH", { content, folderId: "f1" }), ctx);
    expect(res.status).toBe(200);
    expect(mockMoveIdea).toHaveBeenCalledWith("u1", "i1", "f1");
    expect(mockUpdateIdea).toHaveBeenCalledWith("u1", "i1", { content });
  });

  it("invalid content with folderId is 400 and writes nothing", async () => {
    const res = await PATCH(
      req("PATCH", { content: { type: "nope" }, folderId: "f1" }),
      ctx,
    );
    expect(res.status).toBe(400);
    expect(mockMoveIdea).not.toHaveBeenCalled();
    expect(mockUpdateIdea).not.toHaveBeenCalled();
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it("another user's folder is 404 Folder not found", async () => {
    const { FolderNotFoundError } = await import("@/lib/folders");
    mockMoveIdea.mockRejectedValue(new FolderNotFoundError());
    const res = await PATCH(req("PATCH", { folderId: "other" }), ctx);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Folder not found" });
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it("a PATCH that changes what the list shows broadcasts", async () => {
    mockUpdateIdea.mockResolvedValue({ idea: { id: "i1" }, listChanged: true });
    await PATCH(req("PATCH", { content }), ctx);
    expect(mockBroadcast).toHaveBeenCalledWith("u1", null);
  });

  it("a content-only PATCH (same title, same folder) doesn't broadcast", async () => {
    mockUpdateIdea.mockResolvedValue({ idea: { id: "i1" }, listChanged: false });
    const res = await PATCH(req("PATCH", { content }), ctx);
    expect(res.status).toBe(200);
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it("a move broadcasts; a move to the folder it's already in doesn't", async () => {
    mockGetIdea.mockResolvedValue({ id: "i1" });
    mockMoveIdea.mockResolvedValue({ previousFolderId: null });
    await PATCH(req("PATCH", { folderId: "f1" }), ctx);
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    mockBroadcast.mockClear();
    mockMoveIdea.mockResolvedValue({ previousFolderId: "f1" });
    await PATCH(req("PATCH", { folderId: "f1" }), ctx);
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it("DELETE broadcasts links changed", async () => {
    mockDeleteIdea.mockResolvedValue(undefined);
    await DELETE(req("DELETE"), ctx);
    expect(mockBroadcast).toHaveBeenCalledWith("u1", null);
  });
});
