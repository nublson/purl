import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";

vi.mock("server-only", () => ({}));

const mockVerifyToken = vi.fn();
vi.mock("@/lib/mcp", () => ({
  verifyToken: mockVerifyToken,
  registerPurlTools: (server: { registerTool: (...a: unknown[]) => void }) => {
    server.registerTool(
      "save_link",
      { description: "save", inputSchema: z.object({}) },
      async () => ({ content: [] }),
    );
  },
  registerPurlResources: (server: { registerResource: (...a: unknown[]) => void }) => {
    server.registerResource(
      "folder",
      new ResourceTemplate("purl://folders/{folderId}", { list: async () => ({ resources: [] }) }),
      {},
      async () => ({ contents: [] }),
    );
  },
  getUserId: (ctx: { http?: { authInfo?: { extra?: { userId?: string } } } }) => {
    const id = ctx.http?.authInfo?.extra?.userId;
    if (!id) throw new Error("Unauthorized");
    return id;
  },
  jsonContent: (data: unknown) => ({
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  }),
  toolLabel: (title: string, hints: object) => ({ title, annotations: { title, ...hints } }),
  errorContent: (message: string) => ({
    content: [{ type: "text", text: message }],
    isError: true,
  }),
}));

const mockListIdeas = vi.fn();
const mockGetIdea = vi.fn();
const mockFindIdeas = vi.fn();
const mockResolve = vi.fn();
vi.mock("@/lib/ideas", () => ({
  listIdeas: mockListIdeas,
  getIdea: mockGetIdea,
  findIdeas: mockFindIdeas,
  resolveIdeaMentions: mockResolve,
}));
vi.mock("@/lib/links", () => ({ listLinksForResource: vi.fn(async () => []) }));

const { POST } = await import("../app/api/[transport]/route");
const { getIdeaTool, listIdeasTool } = await import("@/lib/mcp-ideas");

const summary = (id: string, title: string | null, updatedAt = 1_700_000_000_000) => ({
  id,
  title,
  snippet: `snip ${id}`,
  updatedAt,
});
const detail = (id: string, title: string) => ({
  ...summary(id, title),
  createdAt: 1_700_000_000_000,
  content: {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: title }] },
    ],
  },
});

async function rpc(userId: string, method: string, params: unknown = {}) {
  mockVerifyToken.mockResolvedValue({
    token: "t",
    clientId: "c",
    scopes: [],
    extra: { userId },
  });
  const res = await POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer t",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const text = await res.text();
  const dataLine = text.split("\n").find((l) => l.startsWith("data:"));
  return JSON.parse(dataLine ? dataLine.slice(5) : text);
}

beforeEach(() => {
  vi.stubEnv("IDEAS_USER_IDS", "allowed");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("MCP route gating", () => {
  it("lists idea tools only for allow-listed users", async () => {
    const yes = await rpc("allowed", "tools/list");
    const names = yes.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(["save_link", "list_ideas", "get_idea"]));
    const no = await rpc("other", "tools/list");
    const other = no.result.tools.map((t: { name: string }) => t.name);
    expect(other).toContain("save_link");
    expect(other).not.toContain("list_ideas");
    expect(other).not.toContain("get_idea");
  });

  it("lists the idea tools as titled and read-only", async () => {
    const { result } = await rpc("allowed", "tools/list");
    const tools = result.tools as {
      name: string;
      title?: string;
      annotations?: { title?: string; readOnlyHint?: boolean };
    }[];
    for (const [name, title] of [
      ["list_ideas", "List ideas"],
      ["get_idea", "Get idea"],
    ]) {
      const tool = tools.find((t) => t.name === name);
      expect(tool?.title).toBe(title);
      expect(tool?.annotations).toMatchObject({ title, readOnlyHint: true });
    }
  });

  it("lists the idea resource template only for allow-listed users", async () => {
    const yes = await rpc("allowed", "resources/templates/list");
    expect(
      yes.result.resourceTemplates.map((t: { uriTemplate: string }) => t.uriTemplate),
    ).toContain("purl://ideas/{ideaId}");
    const no = await rpc("other", "resources/templates/list");
    expect(
      no.result.resourceTemplates.map((t: { uriTemplate: string }) => t.uriTemplate),
    ).not.toContain("purl://ideas/{ideaId}");
  });
});

describe("getIdeaTool", () => {
  it("returns candidates on a tie", async () => {
    mockFindIdeas.mockResolvedValue([
      { idea: summary("a", "Alpha"), score: 2 },
      { idea: summary("b", "Beta"), score: 2 },
    ]);
    const r = await getIdeaTool("u", { query: "x" });
    expect(r.isError).toBeUndefined();
    const body = r.content.map((c) => c.text).join("\n");
    expect(body).toContain("Several ideas match; ask the user which one, then call get_idea with its id.");
    expect(body).toContain('"candidates"');
    expect(body).toContain('"id": "b"');
  });

  it("returns Markdown for a clear winner", async () => {
    mockFindIdeas.mockResolvedValue([
      { idea: summary("a", "Alpha"), score: 3 },
      { idea: summary("b", "Beta"), score: 1 },
    ]);
    mockGetIdea.mockResolvedValue(detail("a", "Alpha"));
    mockResolve.mockResolvedValue({ links: new Map(), folders: new Map() });
    const r = await getIdeaTool("u", { query: "alpha" });
    expect(r.content[0].text.startsWith("# ")).toBe(true);
  });

  it("returns Markdown for a single match", async () => {
    mockFindIdeas.mockResolvedValue([{ idea: summary("a", "Alpha"), score: 1 }]);
    mockGetIdea.mockResolvedValue(detail("a", "Alpha"));
    mockResolve.mockResolvedValue({ links: new Map(), folders: new Map() });
    expect((await getIdeaTool("u", { query: "alpha" })).content[0].text).toMatch(/^# /);
  });

  it("errors on no match", async () => {
    mockFindIdeas.mockResolvedValue([]);
    const r = await getIdeaTool("u", { query: "zzz" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe(
      'No idea matches "zzz". Use list_ideas to see them all.',
    );
  });

  it("errors on missing id", async () => {
    mockGetIdea.mockResolvedValue(null);
    const r = await getIdeaTool("u", { id: "nope" });
    expect(r).toMatchObject({ isError: true });
    expect(r.content[0].text).toBe("Idea not found");
  });

  it("errors with no argument", async () => {
    const r = await getIdeaTool("u", {});
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe("Pass id or query.");
  });
});

describe("listIdeasTool", () => {
  it("outputs ISO dates", async () => {
    mockListIdeas.mockResolvedValue([summary("a", "Alpha", 0)]);
    const r = await listIdeasTool("u");
    expect(JSON.parse(r.content[0].text)).toEqual({
      ideas: [
        { id: "a", title: "Alpha", updatedAt: "1970-01-01T00:00:00.000Z", snippet: "snip a" },
      ],
    });
  });
});

describe("MCP idea access per request", () => {
  it("refuses a non-allowed user's get_idea call and resource read without touching data", async () => {
    const call = await rpc("other", "tools/call", { name: "get_idea", arguments: { id: "x" } });
    expect(call.error ?? call.result?.isError).toBeTruthy();
    const read = await rpc("other", "resources/read", { uri: "purl://ideas/x" });
    expect(read.error).toBeTruthy();
    for (const m of [mockListIdeas, mockGetIdea, mockFindIdeas, mockResolve]) {
      expect(m).not.toHaveBeenCalled();
    }
  });

  it("passes each request's own userId to the data layer", async () => {
    vi.stubEnv("IDEAS_USER_IDS", "u1,u2");
    mockListIdeas.mockResolvedValue([]);
    mockGetIdea.mockResolvedValue(null);
    await rpc("u1", "tools/call", { name: "list_ideas", arguments: {} });
    await rpc("u2", "tools/call", { name: "list_ideas", arguments: {} });
    expect(mockListIdeas.mock.calls.map((c) => c[0])).toEqual(["u1", "u2"]);
    await rpc("u1", "tools/call", { name: "get_idea", arguments: { id: "i" } });
    await rpc("u2", "tools/call", { name: "get_idea", arguments: { id: "i" } });
    expect(mockGetIdea.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["u1", "i"],
      ["u2", "i"],
    ]);
  });
});
