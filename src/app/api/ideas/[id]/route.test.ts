import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetBrowserSessionUserId = vi.fn();
vi.mock("@/lib/require-browser-session", () => ({
  getBrowserSessionUserId: mockGetBrowserSessionUserId,
}));

const mockIdeasEnabledFor = vi.fn();
vi.mock("@/lib/ideas-access", () => ({ ideasEnabledFor: mockIdeasEnabledFor }));

const mockGetIdea = vi.fn();
const mockUpdateIdea = vi.fn();
const mockDeleteIdea = vi.fn();
const mockResolve = vi.fn();
vi.mock("@/lib/ideas", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ideas")>("@/lib/ideas");
  return {
    ...actual,
    getIdea: mockGetIdea,
    updateIdea: mockUpdateIdea,
    deleteIdea: mockDeleteIdea,
    resolveIdeaMentions: mockResolve,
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
    expect(mockResolve).not.toHaveBeenCalled();
  });
});

describe("GET /api/ideas/[id]", () => {
  it("404 when missing", async () => {
    mockGetIdea.mockResolvedValue(null);
    expect((await GET(req("GET"), ctx)).status).toBe(404);
  });

  it("200 with idea and links picked to MentionLink", async () => {
    const idea = { id: "i1", content };
    mockGetIdea.mockResolvedValue(idea);
    mockResolve.mockResolvedValue({
      links: new Map([
        [
          "l1",
          {
            id: "l1",
            title: "T",
            url: "https://a.test",
            favicon: "f",
            contentType: "WEB",
            upload: false,
            description: "secret extra",
            domain: "a.test",
          },
        ],
      ]),
      folders: new Map(),
    });
    const res = await GET(req("GET"), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      idea,
      links: [
        {
          id: "l1",
          title: "T",
          url: "https://a.test",
          favicon: "f",
          contentType: "WEB",
          upload: false,
        },
      ],
    });
    expect(mockResolve).toHaveBeenCalledWith("u1", content);
  });
});

describe("PATCH /api/ideas/[id]", () => {
  it("400 on bad JSON", async () => {
    const res = await PATCH(req("PATCH", "{nope"), ctx);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("200 updates", async () => {
    const idea = { id: "i1", content };
    mockUpdateIdea.mockResolvedValue(idea);
    const res = await PATCH(req("PATCH", { content }), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ idea });
    expect(mockUpdateIdea).toHaveBeenCalledWith("u1", "i1", content);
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
