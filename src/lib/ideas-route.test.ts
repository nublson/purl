import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetBrowserSessionUserId = vi.fn();
vi.mock("@/lib/require-browser-session", () => ({
  getBrowserSessionUserId: mockGetBrowserSessionUserId,
}));

const mockIdeasEnabledFor = vi.fn();
vi.mock("@/lib/ideas-access", () => ({
  ideasEnabledFor: mockIdeasEnabledFor,
}));

const {
  readIdeaContent,
  parseIdeaTitle,
  parseIdeaClientId,
  parseIdeaFolderId,
  mapIdeaError,
  requireIdeasUser,
} = await import("./ideas-route");
const { IdeaContentError, IdeaLimitError, IdeaNotFoundError } = await import(
  "./ideas"
);

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/ideas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("readIdeaContent", () => {
  it("returns fields from an object body", async () => {
    const out = await readIdeaContent(
      jsonRequest({ content: { type: "doc" }, title: "Hi", clientId: "c1", folderId: "f1" }),
    );
    expect(out).toEqual({
      content: { type: "doc" },
      title: "Hi",
      clientId: "c1",
      folderId: "f1",
    });
  });

  it("omits title when the key is missing", async () => {
    const out = await readIdeaContent(jsonRequest({ content: { type: "doc" } }));
    expect(out).toEqual({ content: { type: "doc" }, clientId: undefined, folderId: undefined });
    expect(out).not.toHaveProperty("title");
  });

  it("keeps title: null as present", async () => {
    const out = await readIdeaContent(jsonRequest({ content: {}, title: null }));
    expect(out).toMatchObject({ title: null });
  });

  it.each([["{nope"], ['"x"'], ["3"], ["true"], ["[]"], ["null"]])(
    "400 for invalid JSON body (%s)",
    async (raw) => {
      const res = await readIdeaContent(
        new Request("http://localhost/api/ideas", { method: "POST", body: raw }),
      );
      expect(res).toMatchObject({ status: 400 });
      expect(await (res as Response).json()).toEqual({ error: "Invalid JSON body" });
    },
  );
});

describe("parseIdeaTitle", () => {
  it("is undefined when the title key was omitted", () => {
    expect(parseIdeaTitle("anything", false)).toBeUndefined();
  });

  it("clears null and blank titles", () => {
    expect(parseIdeaTitle(null, true)).toBeNull();
    expect(parseIdeaTitle("   \n", true)).toBeNull();
  });

  it("normalizes a string title", () => {
    expect(parseIdeaTitle("  Trip \n plan ", true)).toBe("Trip plan");
  });

  it("accepts exactly 120 UTF-16 code units", () => {
    const title = "😀".repeat(60);
    expect(title).toHaveLength(120);
    expect(parseIdeaTitle(title, true)).toBe(title);
  });

  it("400 INVALID_TITLE for 121 UTF-16 code units or a non-string", async () => {
    const long = `${"😀".repeat(60)}a`;
    expect(long).toHaveLength(121);
    const res = parseIdeaTitle(long, true);
    expect(res).toMatchObject({ status: 400 });
    expect(await (res as Response).json()).toMatchObject({ code: "INVALID_TITLE" });

    const bad = parseIdeaTitle(42, true);
    expect(bad).toMatchObject({ status: 400 });
  });

  it("400 when title is explicitly undefined", async () => {
    const res = parseIdeaTitle(undefined, true);
    expect(res).toMatchObject({ status: 400 });
    expect(await (res as Response).json()).toMatchObject({ code: "INVALID_TITLE" });
  });
});

describe("parseIdeaClientId", () => {
  it("is null when absent or null", () => {
    expect(parseIdeaClientId(undefined)).toBeNull();
    expect(parseIdeaClientId(null)).toBeNull();
  });

  it("accepts a 1–64 character string", () => {
    expect(parseIdeaClientId("abc")).toBe("abc");
    expect(parseIdeaClientId("x".repeat(64))).toBe("x".repeat(64));
  });

  it("400 INVALID_CLIENT_ID for empty, too long or non-string", async () => {
    for (const value of ["", "x".repeat(65), 1, {}]) {
      const res = parseIdeaClientId(value);
      expect(res).toMatchObject({ status: 400 });
      expect(await (res as Response).json()).toMatchObject({ code: "INVALID_CLIENT_ID" });
    }
  });
});

describe("parseIdeaFolderId", () => {
  it("passes through undefined and null", () => {
    expect(parseIdeaFolderId(undefined)).toBeUndefined();
    expect(parseIdeaFolderId(null)).toBeNull();
  });

  it("accepts a non-empty folder id string", () => {
    expect(parseIdeaFolderId("f1")).toBe("f1");
  });

  it("400 for empty or non-string folder ids", async () => {
    const res = parseIdeaFolderId("");
    expect(res).toMatchObject({ status: 400 });
    expect(await (res as Response).json()).toEqual({ error: "Invalid folder" });
  });
});

describe("mapIdeaError", () => {
  it("maps idea errors to HTTP responses", async () => {
    const content = mapIdeaError(new IdeaContentError("INVALID_TITLE", "bad"));
    expect(content).toMatchObject({ status: 400 });
    expect(await (content as Response).json()).toEqual({ error: "bad", code: "INVALID_TITLE" });

    const limit = mapIdeaError(new IdeaLimitError("too many"));
    expect(limit).toMatchObject({ status: 403 });
    expect(await (limit as Response).json()).toMatchObject({
      code: "LIMIT_REACHED",
      feature: "IDEAS_LIMIT",
    });

    const missing = mapIdeaError(new IdeaNotFoundError());
    expect(missing).toMatchObject({ status: 404 });
  });

  it("returns null for unknown errors", () => {
    expect(mapIdeaError(new Error("nope"))).toBeNull();
  });
});

describe("requireIdeasUser", () => {
  beforeEach(() => {
    mockGetBrowserSessionUserId.mockReset();
    mockIdeasEnabledFor.mockReset();
  });

  it("401 without a session", async () => {
    mockGetBrowserSessionUserId.mockResolvedValue(null);
    const res = await requireIdeasUser();
    expect(res).toMatchObject({ status: 401 });
  });

  it("404 when Ideas is off for the user", async () => {
    mockGetBrowserSessionUserId.mockResolvedValue("u1");
    mockIdeasEnabledFor.mockReturnValue(false);
    const res = await requireIdeasUser();
    expect(res).toMatchObject({ status: 404 });
  });

  it("returns the user id when signed in and Ideas is on", async () => {
    mockGetBrowserSessionUserId.mockResolvedValue("u1");
    mockIdeasEnabledFor.mockReturnValue(true);
    await expect(requireIdeasUser()).resolves.toBe("u1");
  });
});