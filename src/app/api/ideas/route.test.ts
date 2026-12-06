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

const mockListIdeas = vi.fn();
const mockCreateIdea = vi.fn();
vi.mock("@/lib/ideas", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ideas")>("@/lib/ideas");
  return { ...actual, listIdeas: mockListIdeas, createIdea: mockCreateIdea };
});

const { GET, POST } = await import("./route");
const { IdeaContentError, IdeaLimitError } = await import("@/lib/ideas");

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/ideas", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const getRequest = () => new NextRequest("http://localhost/api/ideas");

beforeEach(() => {
  vi.resetAllMocks();
  mockGetBrowserSessionUserId.mockResolvedValue("u1");
  mockIdeasEnabledFor.mockReturnValue(true);
});

describe("GET /api/ideas", () => {
  it("401 without session", async () => {
    mockGetBrowserSessionUserId.mockResolvedValue(null);
    const res = await GET(getRequest());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("404 and no ideas call when switch off", async () => {
    mockIdeasEnabledFor.mockReturnValue(false);
    const res = await GET(getRequest());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
    expect(mockListIdeas).not.toHaveBeenCalled();
  });

  it("200 lists ideas, no-store", async () => {
    const ideas = [{ id: "a", title: "T", snippet: "s", updatedAt: 1 }];
    mockListIdeas.mockResolvedValue(ideas);
    const res = await GET(getRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ ideas });
    expect(mockListIdeas).toHaveBeenCalledWith("u1");
  });
});

describe("POST /api/ideas", () => {
  const content = { type: "doc", content: [] };

  it("401 without session", async () => {
    mockGetBrowserSessionUserId.mockResolvedValue(null);
    expect((await POST(postRequest({ content }))).status).toBe(401);
  });

  it("404 and no create when switch off", async () => {
    mockIdeasEnabledFor.mockReturnValue(false);
    expect((await POST(postRequest({ content }))).status).toBe(404);
    expect(mockCreateIdea).not.toHaveBeenCalled();
  });

  it("400 on bad JSON", async () => {
    const res = await POST(postRequest("{nope"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("201 creates", async () => {
    const idea = { id: "a", content };
    mockCreateIdea.mockResolvedValue(idea);
    const res = await POST(postRequest({ content }));
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ idea });
    expect(mockCreateIdea).toHaveBeenCalledWith("u1", { content: content, title: null }, null, null);
  });

  it("passes a valid clientId to createIdea", async () => {
    mockCreateIdea.mockResolvedValue({ id: "a", content });
    const res = await POST(postRequest({ content, clientId: "c-1" }));
    expect(res.status).toBe(201);
    expect(mockCreateIdea).toHaveBeenCalledWith("u1", { content: content, title: null }, "c-1", null);
  });

  it("accepts a 64-character clientId", async () => {
    mockCreateIdea.mockResolvedValue({ id: "a", content });
    const clientId = "x".repeat(64);
    expect((await POST(postRequest({ content, clientId }))).status).toBe(201);
    expect(mockCreateIdea).toHaveBeenCalledWith("u1", { content: content, title: null }, clientId, null);
  });

  it.each([
    ["a number", 42],
    ["an empty string", ""],
    ["65 characters", "x".repeat(65)],
    ["an object", { id: "x" }],
  ])("400 and no create when clientId is %s", async (_, clientId) => {
    const res = await POST(postRequest({ content, clientId }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "INVALID_CLIENT_ID" });
    expect(mockCreateIdea).not.toHaveBeenCalled();
  });

  it("400 with code on IdeaContentError", async () => {
    mockCreateIdea.mockRejectedValue(new IdeaContentError("EMPTY_IDEA", "Empty"));
    const res = await POST(postRequest({ content }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Empty", code: "EMPTY_IDEA" });
  });

  it("403 on IdeaLimitError", async () => {
    mockCreateIdea.mockRejectedValue(new IdeaLimitError("Full"));
    const res = await POST(postRequest({ content }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Full",
      code: "LIMIT_REACHED",
      feature: "IDEAS_LIMIT",
    });
  });
});

describe("POST /api/ideas folders and broadcast", () => {
  const doc = { type: "doc", content: [] };

  it("files the idea in folderId", async () => {
    mockCreateIdea.mockResolvedValue({ id: "i1", folderId: "f1" });
    const res = await POST(postRequest({ content: doc, folderId: "f1" }));
    expect(res.status).toBe(201);
    expect(mockCreateIdea).toHaveBeenCalledWith("u1", { content: doc, title: null }, null, "f1");
  });

  it("another user's folder is 404 Folder not found", async () => {
    const { FolderNotFoundError } = await import("@/lib/folders");
    mockCreateIdea.mockRejectedValue(new FolderNotFoundError());
    const res = await POST(postRequest({ content: doc, folderId: "other" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Folder not found" });
    expect(mockBroadcast).not.toHaveBeenCalled();
  });

  it("400 on a non-string folderId", async () => {
    const res = await POST(postRequest({ content: doc, folderId: 5 }));
    expect(res.status).toBe(400);
    expect(mockCreateIdea).not.toHaveBeenCalled();
  });

  it("broadcasts links changed", async () => {
    mockCreateIdea.mockResolvedValue({ id: "i1" });
    await POST(postRequest({ content: doc }));
    expect(mockBroadcast).toHaveBeenCalledWith("u1", null);
  });
});

describe("POST /api/ideas title", () => {
  const content = { type: "doc", content: [{ type: "paragraph" }] };
  it("passes the trimmed title to createIdea", async () => {
    mockCreateIdea.mockResolvedValue({ id: "a" });
    await POST(postRequest({ content, title: "  Big  idea " }));
    expect(mockCreateIdea).toHaveBeenCalledWith("u1", { content, title: "Big idea" }, null, null);
  });

  it("400 INVALID_TITLE over 120 characters, nothing created", async () => {
    const res = await POST(postRequest({ content, title: "a".repeat(121) }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_TITLE");
    expect(mockCreateIdea).not.toHaveBeenCalled();
  });
});
