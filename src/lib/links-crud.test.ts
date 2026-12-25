import * as safeOutbound from "@/lib/safe-outbound-fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const realSafeFetch = safeOutbound.safeFetch;

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));

vi.mock("@/lib/prisma", () => {
  const client = {
    link: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      count: vi.fn(),
    },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  // insertWithinSaveLimit runs its callback against the same mocked client.
  client.$transaction.mockImplementation(
    async (cb: (tx: typeof client) => unknown) => cb(client),
  );
  return { default: client };
});

vi.mock("open-graph-scraper", () => ({
  default: vi.fn(),
}));

vi.mock("@/lib/uploads", () => ({
  deleteBlobsFor: vi.fn().mockResolvedValue(undefined),
  InvalidUploadError: class InvalidUploadError extends Error {
    readonly name = "InvalidUploadError";
    readonly code = "INVALID_UPLOAD";
  },
}));

vi.mock("@/lib/folders", () => ({
  assertFolderOwned: vi.fn(),
  FolderNotFoundError: class FolderNotFoundError extends Error {
    readonly name = "FolderNotFoundError";
  },
}));

const { auth } = await import("@/lib/auth");
const prisma = (await import("@/lib/prisma")).default;
const ogs = (await import("open-graph-scraper")).default;
const { assertFolderOwned, FolderNotFoundError } = await import("@/lib/folders");
const { SaveLimitError } = await import("@/lib/entitlements");
const { deleteBlobsFor, InvalidUploadError } = await import("@/lib/uploads");
const { MAX_SAVED_LINKS } = await import("@/lib/limits");
const {
  createLink,
  createLinkForUser,
  readLink,
  updateLink,
  updateLinkForUser,
  deleteLink,
  moveLinkToFolder,
  moveLinksToFolder,
  deleteLinksForUser,
  searchLinksForUser,
  listLinksForUser,
  listLinksForResource,
  countLinksForUser,
  isUrlSavedForUser,
  scrapeLinkMetadata,
  UnauthorizedError,
  LinkChangedError,
} = await import("./links");

const MOCK_SESSION = { user: { id: "user-123", username: "user-123" }, session: {} };
const CREATED_AT = new Date("2025-06-15T10:00:00Z");

function mockUnderSaveLimit() {
  vi.mocked(prisma.link.count).mockResolvedValue(0);
}

function makeRow(
  overrides: Partial<{
    id: string;
    url: string;
    title: string;
    description: string | null;
    favicon: string;
    thumbnail: string | null;
    domain: string;
    contentType: "WEB" | "YOUTUBE" | "PDF" | "AUDIO";
    createdAt: Date;
    userId: string;
    folderId: string | null;
  }> = {},
) {
  return {
    id: overrides.id ?? "link-1",
    url: overrides.url ?? "https://example.com",
    title: overrides.title ?? "Example",
    favicon: "https://www.google.com/s2/favicons?domain=example.com&sz=64",
    domain: overrides.domain ?? "example.com",
    description: overrides.description ?? null,
    thumbnail: overrides.thumbnail ?? null,
    contentType: overrides.contentType ?? "WEB",
    createdAt: overrides.createdAt ?? CREATED_AT,
    userId: overrides.userId ?? "user-123",
    folderId: overrides.folderId ?? null,
  };
}

function mockOgsSuccess(
  overrides: {
    ogTitle?: string;
    ogDescription?: string;
    ogImage?: Array<{ url: string }>;
    twitterTitle?: string;
    twitterDescription?: string;
    twitterImage?: Array<{ url: string }>;
    favicon?: string;
    ogUrl?: string;
  } = {},
) {
  vi.mocked(ogs).mockResolvedValue({
    error: false,
    result: {
      ogTitle: "Example Domain",
      ogDescription: undefined,
      ogImage: undefined,
      twitterTitle: undefined,
      twitterDescription: undefined,
      twitterImage: undefined,
      favicon: undefined,
      ogUrl: undefined,
      ...overrides,
    },
    html: "",
    response: {} as Response,
  } as Awaited<ReturnType<typeof ogs>>);
}

// ─── scrapeLinkMetadata ───────────────────────────────────────────────────────

describe("scrapeLinkMetadata – PDF branch", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("returns size in bytes when content-length is below 1 KB", async () => {
    fetchSpy.mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "content-length": "500" },
      }),
    );
    const result = await scrapeLinkMetadata("https://example.com/doc.pdf");
    expect(result.description).toBe("PDF Document - 500 B");
    expect(ogs).not.toHaveBeenCalled();
  });

  it("returns size in KB (rounded) for files between 1 KB and 1 MB", async () => {
    fetchSpy.mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "content-length": String(2 * 1024) },
      }),
    );
    const result = await scrapeLinkMetadata("https://example.com/report.pdf");
    expect(result.description).toBe("PDF Document - 2 KB");
  });

  it("returns size in MB (one decimal) for files ≥ 1 MB", async () => {
    fetchSpy.mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "content-length": String(1.5 * 1024 * 1024) },
      }),
    );
    const result = await scrapeLinkMetadata("https://example.com/book.pdf");
    expect(result.description).toBe("PDF Document - 1.5 MB");
  });

  it("omits size and returns 'PDF Document' when content-length header is absent", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    const result = await scrapeLinkMetadata("https://example.com/nodoc.pdf");
    expect(result.description).toBe("PDF Document");
  });

  it("omits size when content-length is zero or negative", async () => {
    fetchSpy.mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: { "content-length": "0" },
      }),
    );
    const result = await scrapeLinkMetadata("https://example.com/empty.pdf");
    expect(result.description).toBe("PDF Document");
  });

  it("derives title from URL filename, stripping .pdf and normalising hyphens", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    const result = await scrapeLinkMetadata(
      "https://example.com/my-annual-report.pdf",
    );
    expect(result.title).toBe("my annual report");
  });

  it("decodes percent-encoded characters in PDF filename", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    const result = await scrapeLinkMetadata(
      "https://example.com/my%20document.pdf",
    );
    expect(result.title).toBe("my document");
  });

  it("falls back to domain as title when URL path has no meaningful filename", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    // Pathname ends with ".pdf" but after stripping .pdf and normalising, title would be empty
    const result = await scrapeLinkMetadata("https://example.com/.pdf");
    expect(result.title).toBe("example.com");
  });

  it("prefers content-disposition filename over URL-derived title and strips .pdf", async () => {
    fetchSpy.mockResolvedValue(
      new Response(null, {
        status: 200,
        headers: {
          "content-disposition":
            'attachment; filename="Annual-Report-2024.pdf"',
        },
      }),
    );
    const result = await scrapeLinkMetadata("https://example.com/download.pdf");
    expect(result.title).toBe("Annual-Report-2024");
  });

  it("always sets thumbnail to null and favicon to the Google favicon URL", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 200 }));
    const result = await scrapeLinkMetadata("https://example.com/file.pdf");
    expect(result.thumbnail).toBeNull();
    expect(result.favicon).toContain("google.com/s2/favicons");
    expect(result.favicon).toContain("example.com");
  });

  it("still returns metadata even when the HEAD fetch throws", async () => {
    fetchSpy.mockRejectedValue(new Error("Network timeout"));
    const result = await scrapeLinkMetadata("https://example.com/crash.pdf");
    expect(result.title).toBe("crash");
    expect(result.description).toBe("PDF Document");
  });
});

function hrefFromSafeFetchInput(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe("scrapeLinkMetadata – YouTube branch", () => {
  let safeFetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    safeFetchSpy = vi.spyOn(safeOutbound, "safeFetch");
  });

  afterEach(() => {
    safeFetchSpy.mockRestore();
    vi.mocked(ogs).mockReset();
  });

  it.each([
    ["a channel", "https://www.youtube.com/@channel", true],
    ["a playlist", "https://www.youtube.com/playlist?list=PLabc123", true],
    ["another site", "https://example.com/post", false],
  ])("reads past </head> only on YouTube: %s", async (_, url, readsPast) => {
    safeFetchSpy.mockResolvedValue(
      new Response(
        '<html><head></head><body><meta property="og:title" content="Channel">',
      ),
    );
    vi.mocked(ogs).mockResolvedValue({
      error: false,
      result: { ogTitle: "Channel" },
    } as never);
    await scrapeLinkMetadata(url);
    expect(safeFetchSpy).toHaveBeenCalledTimes(1);
    const { html } = vi.mocked(ogs).mock.calls[0]![0] as { html: string };
    expect(html.includes("og:title")).toBe(readsPast);
  });

  it("returns oEmbed title, author as description, and thumbnail for YouTube URLs", async () => {
    safeFetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({
          title: "My Video",
          author_name: "Some Channel",
          thumbnail_url: "https://img.youtube.com/vi/abc/hqdefault.jpg",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const result = await scrapeLinkMetadata(
      "https://www.youtube.com/watch?v=abc123",
    );
    expect(result.title).toBe("My Video");
    expect(result.description).toBe("Some Channel");
    expect(result.thumbnail).toBe(
      "https://img.youtube.com/vi/abc/hqdefault.jpg",
    );
    expect(ogs).not.toHaveBeenCalled();
  });

  it("falls back to OGS when the oEmbed response is not ok", async () => {
    safeFetchSpy.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const href = hrefFromSafeFetchInput(input);
        if (href.includes("youtube.com/oembed")) {
          return new Response(null, { status: 404 });
        }
        if (href.includes("youtube.com/watch")) {
          return new Response("<html><head><title>OG</title></head></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return realSafeFetch(input as string | URL, init!);
      },
    );
    mockOgsSuccess({ ogTitle: "OGS Fallback Title" });
    const result = await scrapeLinkMetadata(
      "https://www.youtube.com/watch?v=abc123",
    );
    expect(result.title).toBe("OGS Fallback Title");
    expect(ogs).toHaveBeenCalled();
  });

  it("falls back to OGS when the oEmbed title is empty", async () => {
    safeFetchSpy.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const href = hrefFromSafeFetchInput(input);
        if (href.includes("youtube.com/oembed")) {
          return new Response(JSON.stringify({ title: "" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (href.includes("youtube.com/watch")) {
          return new Response("<html><head><title>OG</title></head></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return realSafeFetch(input as string | URL, init!);
      },
    );
    mockOgsSuccess({ ogTitle: "OGS Title" });
    const result = await scrapeLinkMetadata(
      "https://www.youtube.com/watch?v=abc123",
    );
    expect(ogs).toHaveBeenCalled();
    expect(result.title).toBe("OGS Title");
  });
});

describe("scrapeLinkMetadata – X posts", () => {
  const POST = "https://x.com/jh3yy/status/2133321581694980197?s=46";
  let safeFetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    safeFetchSpy = vi.spyOn(safeOutbound, "safeFetch");
  });

  afterEach(() => {
    safeFetchSpy.mockRestore();
    vi.mocked(ogs).mockReset();
  });

  it("reads the author and text from X's oEmbed, never the page", async () => {
    safeFetchSpy.mockResolvedValue(
      Response.json({
        author_name: "jhey",
        author_url: "https://x.com/jh3yy",
        html: '<blockquote><p lang="en">layout adapts<br>for you</p>&mdash; jhey</blockquote>',
      }),
    );

    expect(await scrapeLinkMetadata(POST)).toEqual({
      title: "jhey (@jh3yy) on X",
      description: "layout adapts\nfor you",
      favicon: "https://www.google.com/s2/favicons?domain=x.com&sz=64",
      thumbnail: null,
    });
    expect(safeFetchSpy).toHaveBeenCalledTimes(1);
    const asked = new URL(hrefFromSafeFetchInput(safeFetchSpy.mock.calls[0][0]));
    expect(asked.origin + asked.pathname).toBe("https://publish.x.com/oembed");
    // The post's address alone: no tracking parameters.
    expect(asked.searchParams.get("url")).toBe(
      "https://x.com/i/status/2133321581694980197",
    );
    expect(ogs).not.toHaveBeenCalled();
  });

  it.each([
    ["is refused", () => new Response("<html></html>", { status: 404 })],
    ["names no author", () => Response.json({ html: "<p>hi</p>" })],
    ["isn't JSON", () => new Response("<html></html>", { status: 200 })],
  ])(
    "falls back to the domain, not the page's empty \"X\", when oEmbed %s",
    async (_label, answer) => {
      safeFetchSpy.mockImplementation(async () => answer());
      const result = await scrapeLinkMetadata(POST);
      expect(result.title).toBe("x.com");
      expect(result.description).toBeNull();
      expect(ogs).not.toHaveBeenCalled();
    },
  );
});

describe("scrapeLinkMetadata – web/OGS branch", () => {
  let safeFetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    safeFetchSpy = vi.spyOn(safeOutbound, "safeFetch");
    safeFetchSpy.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const href = hrefFromSafeFetchInput(input);
        const method = init?.method ?? "GET";

        if (method === "HEAD") {
          if (href === "https://example.com/img.jpg") {
            return new Response(null, {
              status: 200,
              headers: { "content-type": "image/jpeg" },
            });
          }
          if (href === "https://example.com/bogus.jpg") {
            return new Response(null, {
              status: 200,
              headers: { "content-type": "text/html; charset=utf-8" },
            });
          }
          if (href === "https://example.com/sniff.jpg") {
            return new Response(null, { status: 405 });
          }
          return new Response(null, { status: 404 });
        }

        if (method === "GET" && href === "https://example.com/sniff.jpg") {
          const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
          return new Response(jpeg, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          });
        }

        return new Response("<html><head></head><body></body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
    );
  });

  afterEach(() => {
    safeFetchSpy.mockRestore();
    vi.mocked(ogs).mockReset();
  });

  it("resolves relative favicon URLs to absolute", async () => {
    mockOgsSuccess({ favicon: "/favicon.ico" });
    vi.mocked(prisma.link.create).mockResolvedValue(makeRow() as never);
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.favicon).toBe("https://example.com/favicon.ico");
  });

  it("falls back to Google favicon URL when ogs returns no favicon", async () => {
    mockOgsSuccess({ favicon: undefined });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.favicon).toContain("google.com/s2/favicons");
  });

  it("returns ogDescription as description", async () => {
    mockOgsSuccess({ ogDescription: "A great page" });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.description).toBe("A great page");
  });

  it("returns null description when ogDescription is absent", async () => {
    mockOgsSuccess();
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.description).toBeNull();
  });

  it("returns first ogImage URL as thumbnail", async () => {
    mockOgsSuccess({
      ogImage: [{ url: "https://example.com/img.jpg" }],
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBe("https://example.com/img.jpg");
  });

  it("returns null thumbnail when HEAD reports a non-image Content-Type", async () => {
    mockOgsSuccess({
      ogImage: [{ url: "https://example.com/bogus.jpg" }],
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBeNull();
  });

  it("accepts thumbnail when HEAD is not allowed but GET body looks like JPEG", async () => {
    mockOgsSuccess({
      ogImage: [{ url: "https://example.com/sniff.jpg" }],
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBe("https://example.com/sniff.jpg");
  });

  it("returns null thumbnail when og:image is the page URL (not a real image)", async () => {
    mockOgsSuccess({
      ogImage: [{ url: "https://example.com/page" }],
      ogUrl: "https://example.com/page",
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBeNull();
  });

  it("returns null thumbnail when og:image matches page after trailing-slash normalization", async () => {
    mockOgsSuccess({
      ogImage: [{ url: "https://example.com/page/" }],
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBeNull();
  });

  it("returns null when relative og:image resolves to the same document URL", async () => {
    mockOgsSuccess({
      ogImage: [{ url: "/page" }],
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBeNull();
  });

  it("returns null thumbnail when no ogImage is present", async () => {
    mockOgsSuccess({ ogImage: undefined });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.thumbnail).toBeNull();
  });

  it("falls back to domain as title when ogs errors", async () => {
    vi.mocked(ogs).mockRejectedValue(new Error("Network error"));
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.title).toBe("example.com");
    expect(result.description).toBeNull();
    expect(result.thumbnail).toBeNull();
  });

  it("logs why a scrape fell back without naming the site", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    safeFetchSpy.mockRejectedValueOnce(
      new TypeError("fetch failed", {
        cause: Object.assign(
          new Error("getaddrinfo ENOTFOUND www.secret-site.example"),
          { code: "ENOTFOUND" },
        ),
      }),
    );
    const result = await scrapeLinkMetadata(
      "https://www.secret-site.example/private",
    );
    expect(result.title).toBe("secret-site.example");
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("ENOTFOUND <host>");
    expect(logged).not.toContain("secret-site");
    warn.mockRestore();
  });

  it("uses twitter:title / description / image when og:* tags are absent", async () => {
    mockOgsSuccess({
      ogTitle: undefined,
      ogDescription: undefined,
      ogImage: undefined,
      twitterTitle: "Twitter Card Title",
      twitterDescription: "Twitter card blurb",
      twitterImage: [{ url: "https://example.com/img.jpg" }],
    });
    const result = await scrapeLinkMetadata("https://example.com/page");
    expect(result.title).toBe("Twitter Card Title");
    expect(result.description).toBe("Twitter card blurb");
    expect(result.thumbnail).toBe("https://example.com/img.jpg");
  });

  it("passes only the HTML head to ogs for large documents", async () => {
    const body = "X".repeat(80_000);
    const html = `<html><head><meta property="og:title" content="Head Title"/></head><body>${body}</body></html>`;
    safeFetchSpy.mockResolvedValueOnce(
      new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );
    mockOgsSuccess({ ogTitle: "Head Title" });

    const result = await scrapeLinkMetadata("https://example.com/huge");
    expect(result.title).toBe("Head Title");
    expect(ogs).toHaveBeenCalledWith(
      expect.objectContaining({
        html: expect.stringContaining("</head>"),
      }),
    );
    const passedHtml = vi.mocked(ogs).mock.calls[0]?.[0]?.html as string;
    expect(passedHtml).not.toContain("XXXXX");
    expect(passedHtml.length).toBeLessThan(html.length);
  });
});

// ─── createLink ──────────────────────────────────────────────────────────────

describe("createLink", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(auth.api.getSession).mockReset();
    vi.mocked(prisma.link.create).mockReset();
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.update).mockReset();
    vi.mocked(ogs).mockReset();
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
    mockOgsSuccess();
    mockUnderSaveLimit();
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("throws UnauthorizedError when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(createLink("https://example.com")).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it("throws UnauthorizedError when session has no user id", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: {},
      session: {},
    } as never);
    await expect(createLink("https://example.com")).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it("refreshes all scraped fields and returns existing link when URL already exists for user", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const existing = makeRow({
      url: "https://youtu.be/dQw4w9WgXcQ",
      title: "Old title",
      description: "Old description",
      thumbnail: null,
      contentType: "WEB",
    });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    const refreshed = makeRow({
      url: "https://youtu.be/dQw4w9WgXcQ",
      title: "Rick Roll",
      description: "Rick Astley",
      thumbnail: "https://img.youtube.com/vi/abc/hqdefault.jpg",
      contentType: "YOUTUBE",
      createdAt: new Date(),
    });
    vi.mocked(prisma.link.update).mockResolvedValue(refreshed as never);
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({
          title: "Rick Roll",
          author_name: "Rick Astley",
          thumbnail_url: "https://img.youtube.com/vi/abc/hqdefault.jpg",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await createLink("https://youtu.be/dQw4w9WgXcQ");

    expect(prisma.link.create).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: {
        title: "Rick Roll",
        description: "Rick Astley",
        favicon: expect.stringContaining("google.com/s2/favicons"),
        thumbnail: "https://img.youtube.com/vi/abc/hqdefault.jpg",
        domain: "youtu.be",
        contentType: "YOUTUBE",
        mimeType: null,
        createdAt: expect.any(Date),
        },
    });
    expect(result).toEqual({ ...refreshed, moved: false });
  });

  it("creates a new link with correct userId and WEB contentType for a regular URL", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.link.create).mockResolvedValue(makeRow() as never);

    await createLink("https://example.com");

    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-123",
          contentType: "WEB",
          url: "https://example.com",
        }),
      }),
    );
  });

  it("stores a YouTube URL with contentType YOUTUBE", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    const ytRow = makeRow({
      url: "https://youtu.be/dQw4w9WgXcQ",
      contentType: "YOUTUBE",
    });
    vi.mocked(prisma.link.create).mockResolvedValue(ytRow as never);
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({ title: "Rick Roll", author_name: "Rick Astley" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await createLink("https://youtu.be/dQw4w9WgXcQ");

    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ contentType: "YOUTUBE" }),
      }),
    );
  });

  it("stores a PDF URL with contentType PDF", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    const pdfRow = makeRow({
      url: "https://example.com/doc.pdf",
      contentType: "PDF",
    });
    vi.mocked(prisma.link.create).mockResolvedValue(pdfRow as never);

    await createLink("https://example.com/doc.pdf");

    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ contentType: "PDF" }),
      }),
    );
  });

  it("stores a Spotify URL with contentType WEB", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    const audioRow = makeRow({
      url: "https://open.spotify.com/track/abc",
      contentType: "WEB",
    });
    vi.mocked(prisma.link.create).mockResolvedValue(audioRow as never);

    await createLink("https://open.spotify.com/track/abc");

    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ contentType: "WEB" }),
      }),
    );
  });

  it("only queries links for the authenticated user when checking duplicates", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.link.create).mockResolvedValue(makeRow() as never);

    await createLink("https://example.com");

    expect(vi.mocked(prisma.link.findFirst)).toHaveBeenCalledWith({
      where: { userId: "user-123", url: "https://example.com" },
    });
  });

  it("throws SaveLimitError on the fast pre-check when already at the cap", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.count).mockResolvedValue(MAX_SAVED_LINKS);

    const err = await createLink("https://example.com").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SaveLimitError);
    expect(prisma.link.create).not.toHaveBeenCalled();
    expect(ogs).not.toHaveBeenCalled();
  });

  it("throws SaveLimitError without inserting when the cap fills during metadata work", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.link.count)
      .mockClear()
      .mockResolvedValueOnce(MAX_SAVED_LINKS - 1) // fast pre-check passes
      .mockResolvedValueOnce(MAX_SAVED_LINKS); // re-check inside the transaction fails

    const err = await createLink("https://example.com").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SaveLimitError);
    expect(prisma.link.create).not.toHaveBeenCalled();
    expect(prisma.link.count).toHaveBeenCalledTimes(2);
  });

});

// ─── createLinkForUser – folder behavior ──────────────────────────────────────

describe("createLinkForUser – folders", () => {
  beforeEach(() => {
    vi.mocked(prisma.link.create).mockReset();
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.update).mockReset();
    vi.mocked(prisma.link.count).mockReset();
    vi.mocked(ogs).mockReset();
    vi.mocked(assertFolderOwned).mockReset().mockResolvedValue(undefined);
    // No session is mocked in this describe block on purpose: the
    // existing-URL branch of createLinkForUser now resolves and writes
    // everything (metadata + folderId) scoped by the `existing` row it
    // already looked up via `{ userId, url }`, with no session lookup in
    // the path at all — this is what makes it safe for session-less
    // callers such as MCP.
    vi.mocked(auth.api.getSession).mockReset();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 200 }),
    );
    mockOgsSuccess();
    mockUnderSaveLimit();
  });

  it("creates a new URL with the given folderId and moved: false", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    const created = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.create).mockResolvedValue(created as never);

    const result = await createLinkForUser("user-123", "https://example.com", {
      folderId: "folder-1",
    });

    expect(vi.mocked(assertFolderOwned)).toHaveBeenCalledWith(
      "user-123",
      "folder-1",
    );
    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ folderId: "folder-1" }),
      }),
    );
    expect(result.moved).toBe(false);
  });

  it("throws FolderNotFoundError for a foreign folderId and does not create the link", async () => {
    vi.mocked(assertFolderOwned).mockRejectedValue(new FolderNotFoundError());

    await expect(
      createLinkForUser("user-123", "https://example.com", {
        folderId: "foreign-folder",
      }),
    ).rejects.toThrow(FolderNotFoundError);
    expect(vi.mocked(prisma.link.create)).not.toHaveBeenCalled();
  });

  it("maps a Prisma P2003 (foreign key) error on a new-URL create to FolderNotFoundError", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    // assertFolderOwned passed, but the folder was deleted before the insert.
    vi.mocked(prisma.link.create).mockRejectedValue(
      Object.assign(new Error("Foreign key constraint failed"), {
        code: "P2003",
      }),
    );

    await expect(
      createLinkForUser("user-123", "https://example.com", {
        folderId: "folder-1",
      }),
    ).rejects.toThrow(FolderNotFoundError);
  });

  it("rethrows non-FK errors from a new-URL create unchanged", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    const boom = Object.assign(new Error("boom"), { code: "P1001" });
    vi.mocked(prisma.link.create).mockRejectedValue(boom);

    await expect(
      createLinkForUser("user-123", "https://example.com", {
        folderId: "folder-1",
      }),
    ).rejects.toBe(boom);
  });

  it("moves an existing URL to a different folderId in a single update and returns moved: true", async () => {
    const existing = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    const moved = makeRow({ folderId: "folder-2", title: "Refreshed" });
    vi.mocked(prisma.link.update).mockResolvedValue(moved as never);

    const result = await createLinkForUser("user-123", "https://example.com", {
      folderId: "folder-2",
    });

    expect(vi.mocked(assertFolderOwned)).toHaveBeenCalledWith(
      "user-123",
      "folder-2",
    );
    // Single write: the metadata bump and the folderId change land in one
    // prisma.link.update call, not two — a failure can't leave the row
    // refreshed in its old folder while the caller sees an error.
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: {
        title: expect.any(String),
        description: null,
        favicon: expect.any(String),
        thumbnail: null,
        domain: expect.any(String),
        contentType: "WEB",
        mimeType: null,
        createdAt: expect.any(Date),
        folderId: "folder-2",
      },
    });
    expect(result.moved).toBe(true);
    expect(result.folderId).toBe("folder-2");
    // Risk (a): re-saving an existing (already-owned) link must never
    // re-check the save-limit cap — that only applies to brand-new links.
    expect(vi.mocked(prisma.link.count)).not.toHaveBeenCalled();
  });

  it("does not require a session to move an existing URL to a different folder (MCP path)", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    const existing = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(prisma.link.update).mockResolvedValue(
      makeRow({ folderId: "folder-2" }) as never,
    );

    const result = await createLinkForUser("user-123", "https://example.com", {
      folderId: "folder-2",
    });

    expect(result.moved).toBe(true);
  });

  it("maps a Prisma P2003 (foreign key) error on the combined write to FolderNotFoundError", async () => {
    const existing = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    // assertFolderOwned passed, but the folder was deleted before the write.
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("Foreign key constraint failed"), {
        code: "P2003",
      }),
    );

    await expect(
      createLinkForUser("user-123", "https://example.com", {
        folderId: "folder-2",
      }),
    ).rejects.toThrow(FolderNotFoundError);
  });

  // The app sends a link's DELETE a few seconds after the row leaves the list
  // (the Undo window), so re-saving a URL right after deleting it can find the
  // row, scrape, and then update a row that is gone (Prisma P2025).
  it("saves the URL fresh when the existing link was deleted during the scrape", async () => {
    const existing = makeRow({ folderId: "folder-1" });
    // Found before the scrape; gone again when looked up under the save lock.
    vi.mocked(prisma.link.findFirst)
      .mockResolvedValueOnce(existing as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("No record was found for an update."), {
        code: "P2025",
      }),
    );
    const created = makeRow({ id: "link-2", folderId: "folder-2" });
    vi.mocked(prisma.link.create).mockResolvedValue(created as never);

    const result = await createLinkForUser("user-123", "https://example.com", {
      folderId: "folder-2",
    });

    expect(result).toEqual({ ...created, moved: false });
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith({
      data: expect.objectContaining({
        url: "https://example.com",
        userId: "user-123",
        folderId: "folder-2",
        title: "Example Domain",
      }),
    });
    // The metadata already resolved is reused: one scrape, not two.
    expect(vi.mocked(ogs)).toHaveBeenCalledTimes(1);
    // The fresh insert still goes through the atomic save-cap check.
    expect(vi.mocked(prisma.link.count)).toHaveBeenCalled();
  });

  it("saves the URL fresh, unfiled, when a folder-less re-save hits a deleted link", async () => {
    vi.mocked(prisma.link.findFirst)
      .mockResolvedValueOnce(makeRow() as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("No record was found for an update."), {
        code: "P2025",
      }),
    );
    const created = makeRow({ id: "link-2" });
    vi.mocked(prisma.link.create).mockResolvedValue(created as never);

    const result = await createLinkForUser("user-123", "https://example.com");

    expect(result).toEqual({ ...created, moved: false });
    expect(vi.mocked(prisma.link.create)).toHaveBeenCalledWith({
      data: expect.not.objectContaining({ folderId: expect.anything() }),
    });
  });

  it("reuses the row a concurrent save restored instead of inserting a duplicate", async () => {
    const existing = makeRow({ id: "link-1" });
    // Another save of the same URL inserted "link-3" between this request's
    // failed refresh and its turn under the save lock.
    const restored = makeRow({ id: "link-3", folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst)
      .mockResolvedValueOnce(existing as never)
      .mockResolvedValueOnce(restored as never);
    const refreshed = makeRow({ id: "link-3", folderId: "folder-2", title: "Example Domain" });
    vi.mocked(prisma.link.update)
      .mockRejectedValueOnce(
        Object.assign(new Error("No record was found for an update."), {
          code: "P2025",
        }),
      )
      .mockResolvedValueOnce(refreshed as never);

    const result = await createLinkForUser("user-123", "https://example.com", {
      folderId: "folder-2",
    });

    expect(result).toEqual({ ...refreshed, moved: true });
    expect(vi.mocked(prisma.link.create)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.link.update)).toHaveBeenLastCalledWith({
      where: { id: "link-3" },
      data: expect.objectContaining({ title: "Example Domain", folderId: "folder-2" }),
    });
    // An existing row isn't a new save: no cap check for it.
    expect(vi.mocked(prisma.link.count)).not.toHaveBeenCalled();
  });

  it("a new URL saved twice at once ends as one row: the second save refreshes the first's", async () => {
    // Nothing found before the scrape; the other request's row is there
    // once this one holds the save lock.
    const other = makeRow({ id: "link-9" });
    vi.mocked(prisma.link.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(other as never);
    const refreshed = makeRow({ id: "link-9", title: "Example Domain" });
    vi.mocked(prisma.link.update).mockResolvedValue(refreshed as never);

    const result = await createLinkForUser("user-123", "https://example.com");

    expect(result).toEqual({ ...refreshed, moved: false });
    expect(vi.mocked(prisma.link.create)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
  });

  it("still rejects when the fresh save after a deleted link is over the cap", async () => {
    vi.mocked(prisma.link.findFirst)
      .mockResolvedValueOnce(makeRow() as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("No record was found for an update."), {
        code: "P2025",
      }),
    );
    vi.mocked(prisma.link.count).mockResolvedValue(MAX_SAVED_LINKS);

    await expect(
      createLinkForUser("user-123", "https://example.com"),
    ).rejects.toThrow(SaveLimitError);
    expect(vi.mocked(prisma.link.create)).not.toHaveBeenCalled();
  });

  it("re-saving an existing URL with no folderId keeps its folder and returns moved: false", async () => {
    const existing = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    const refreshed = makeRow({ folderId: "folder-1", title: "Refreshed" });
    vi.mocked(prisma.link.update).mockResolvedValue(refreshed as never);

    const result = await createLinkForUser("user-123", "https://example.com");

    expect(vi.mocked(assertFolderOwned)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({ folderId: expect.anything() }),
      }),
    );
    expect(result.moved).toBe(false);
    expect(result.folderId).toBe("folder-1");
  });

  it("re-saving an existing URL with the same folderId returns moved: false", async () => {
    const existing = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    const refreshed = makeRow({ folderId: "folder-1", title: "Refreshed" });
    vi.mocked(prisma.link.update).mockResolvedValue(refreshed as never);

    const result = await createLinkForUser("user-123", "https://example.com", {
      folderId: "folder-1",
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(result.moved).toBe(false);
  });

  // An upload's own URL (Copy link → paste, the folder page's "saved
  // elsewhere" row, v1, MCP) must never be re-resolved as a media link: that
  // would rename it after the suffixed blob, put the store's host in its
  // domain and drop a video's preview (which the sweep then deletes).
  // No extension on purpose: re-resolving it would have to fetch, so a
  // fetch or scrape spy proves resolveLinkFromUrl never ran.
  const UPLOAD_URL =
    "https://abc.public.blob.vercel-storage.com/users/user-123/c1/clip-Xy12";
  function makeUploadRow(folderId: string | null) {
    return {
      ...makeRow({
        url: UPLOAD_URL,
        title: "clip",
        domain: "purl.live",
        thumbnail:
          "https://abc.public.blob.vercel-storage.com/users/user-123/c1/preview-Ab34.webp",
        contentType: "VIDEO" as never,
        folderId,
      }),
      favicon: "/icon.png",
      fileKey: "users/user-123/c1/clip-Xy12",
      fileSize: 1234,
      mimeType: "video/mp4",
      width: 1920,
      height: 1080,
      duration: 12,
    };
  }

  it("re-saving an upload's URL into another folder only moves it", async () => {
    const existing = makeUploadRow("folder-1");
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(prisma.link.update).mockImplementation(
      (async ({ data }: { data: object }) => ({ ...existing, ...data })) as never,
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockClear();

    const result = await createLinkForUser("user-123", UPLOAD_URL, {
      folderId: "folder-2",
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: existing.id },
      data: { folderId: "folder-2" },
    });
    expect(result).toEqual({ ...existing, folderId: "folder-2", moved: true });
    expect(result.createdAt).toBe(existing.createdAt);
    expect(vi.mocked(ogs)).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("re-saving an upload's URL with no folder leaves it untouched", async () => {
    const existing = makeUploadRow("folder-1");
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockClear();

    const result = await createLinkForUser("user-123", UPLOAD_URL);

    expect(result).toEqual({ ...existing, moved: false });
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.link.create)).not.toHaveBeenCalled();
    // resolveLinkFromUrl never ran: no HEAD/sniff, no scrape.
    expect(vi.mocked(ogs)).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("re-saving an upload's URL into its own folder leaves it untouched", async () => {
    const existing = makeUploadRow("folder-1");
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);

    const result = await createLinkForUser("user-123", UPLOAD_URL, {
      folderId: "folder-1",
    });

    expect(result).toEqual({ ...existing, moved: false });
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
  });

  it("an upload row a concurrent save finds under the lock is only moved, never refreshed", async () => {
    // Nothing found before the scrape; the upload row is there under the lock.
    const upload = makeUploadRow(null);
    vi.mocked(prisma.link.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(upload as never);
    vi.mocked(prisma.link.update).mockImplementation(
      (async ({ data }: { data: object }) => ({ ...upload, ...data })) as never,
    );

    const result = await createLinkForUser("user-123", UPLOAD_URL, {
      folderId: "folder-2",
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: upload.id },
      data: { folderId: "folder-2" },
    });
    expect(result).toEqual({ ...upload, folderId: "folder-2", moved: true });
    expect(vi.mocked(prisma.link.create)).not.toHaveBeenCalled();
  });
});

describe("createLinkForUser – a re-save that finds less", () => {
  const POST = "https://x.com/thedankoe/status/2132159151375876178";
  const stored = makeRow({
    url: POST,
    domain: "x.com",
    title: "DAN KOE on X: \"I'm 30\" / X",
    description: "I'm 30",
    thumbnail: "https://pbs.twimg.com/media/HZb.jpg",
  });
  let safeFetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.update).mockReset();
    vi.mocked(prisma.link.update).mockResolvedValue(stored as never);
    safeFetchSpy = vi.spyOn(safeOutbound, "safeFetch");
  });

  afterEach(() => {
    safeFetchSpy.mockRestore();
  });

  function answerOembed(text: string | null) {
    safeFetchSpy.mockImplementation(async () =>
      text === null
        ? new Response(null, { status: 404 })
        : Response.json({
            author_name: "DAN KOE",
            author_url: "https://x.com/thedankoe",
            html: `<blockquote><p>${text}</p></blockquote>`,
          }),
    );
  }

  async function written() {
    await createLinkForUser("user-123", POST);
    return vi.mocked(prisma.link.update).mock.calls[0][0].data;
  }

  it("keeps the stored details when the lookup fails, still bumping the date", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(stored as never);
    answerOembed(null);
    expect(await written()).toMatchObject({
      title: stored.title,
      description: stored.description,
      thumbnail: stored.thumbnail,
      createdAt: expect.any(Date),
    });
  });

  it("keeps the stored title and text when the lookup finds no text", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(stored as never);
    answerOembed('<a href="https://t.co/a1">https://t.co/a1</a>');
    expect(await written()).toMatchObject({
      title: stored.title,
      description: stored.description,
      thumbnail: stored.thumbnail,
    });
  });

  it("takes new details but keeps the image when the lookup has none", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(stored as never);
    answerOembed("new text");
    expect(await written()).toMatchObject({
      title: "DAN KOE (@thedankoe) on X",
      description: "new text",
      thumbnail: stored.thumbnail,
    });
  });

  it("takes a page's new title even when it no longer has a description", async () => {
    const page = makeRow({ title: "Old title", description: "Old text" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(page as never);
    safeFetchSpy.mockImplementation(async () => new Response("<html></html>"));
    mockOgsSuccess({ ogTitle: "New title" });
    await createLinkForUser("user-123", page.url);
    expect(vi.mocked(prisma.link.update).mock.calls[0][0].data).toMatchObject({
      title: "New title",
      description: "Old text",
    });
  });

  it("repairs a post saved as a bare X", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue({
      ...stored,
      title: "X",
      description: null,
      thumbnail: null,
    } as never);
    answerOembed("real text");
    expect(await written()).toMatchObject({
      title: "DAN KOE (@thedankoe) on X",
      description: "real text",
    });
  });
});

// ─── moveLinkToFolder ──────────────────────────────────────────────────────────

describe("moveLinkToFolder", () => {
  beforeEach(() => {
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.update).mockReset();
    vi.mocked(assertFolderOwned).mockReset().mockResolvedValue(undefined);
  });

  it("returns null when the link is not found or not owned by the user", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    const result = await moveLinkToFolder("user-123", "link-1", "folder-1");

    expect(result).toBeNull();
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
  });

  it("moves a link to a folder owned by the user", async () => {
    const existing = makeRow({ id: "link-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(prisma.link.update).mockResolvedValue(
      makeRow({ id: "link-1", folderId: "folder-1" }) as never,
    );

    const result = await moveLinkToFolder("user-123", "link-1", "folder-1");

    expect(vi.mocked(assertFolderOwned)).toHaveBeenCalledWith(
      "user-123",
      "folder-1",
    );
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { folderId: "folder-1" },
    });
    expect(result).not.toBeNull();
    // Regression: mapRowToLink previously dropped folderId, so the caller
    // (e.g. the PATCH route) could never see the moved-to folder.
    expect(result?.folderId).toBe("folder-1");
  });

  it("moves a link to null (un-foldering it)", async () => {
    const existing = makeRow({ id: "link-1", folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(prisma.link.update).mockResolvedValue(
      makeRow({ id: "link-1", folderId: null }) as never,
    );

    const result = await moveLinkToFolder("user-123", "link-1", null);

    expect(vi.mocked(assertFolderOwned)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { folderId: null },
    });
    expect(result).not.toBeNull();
    expect(result?.folderId).toBeNull();
  });

  it("rejects a foreign folderId with FolderNotFoundError and does not update", async () => {
    const existing = makeRow({ id: "link-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(assertFolderOwned).mockRejectedValue(new FolderNotFoundError());

    await expect(
      moveLinkToFolder("user-123", "link-1", "foreign-folder"),
    ).rejects.toThrow(FolderNotFoundError);
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
  });

  it("maps a Prisma P2003 (foreign key) error on the write to FolderNotFoundError", async () => {
    const existing = makeRow({ id: "link-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    // assertFolderOwned passed, but the folder was deleted before the write.
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("Foreign key constraint failed"), {
        code: "P2003",
      }),
    );

    await expect(
      moveLinkToFolder("user-123", "link-1", "folder-1"),
    ).rejects.toThrow(FolderNotFoundError);
  });
});


// ─── readLink ─────────────────────────────────────────────────────────────────

describe("moveLinksToFolder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertFolderOwned).mockResolvedValue(undefined);
    vi.mocked(prisma.link.updateMany).mockResolvedValue({ count: 0 } as never);
  });

  /** The SQL text of the row-locking read (tagged template strings). */
  function lockQuerySql(): string {
    const [strings] = vi.mocked(prisma.$queryRaw).mock.calls[0] as unknown as [
      TemplateStringsArray,
    ];
    return strings.join("?");
  }

  it("locks the user's links, moves them in one write, and reports where each came from", async () => {
    // Rows come back in table order; the result follows the request order.
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { id: "l2", folderId: "f0" },
      { id: "l1", folderId: null },
    ] as never);

    const result = await moveLinksToFolder("user-123", ["l1", "l2", "foreign"], "f1");

    expect(assertFolderOwned).toHaveBeenCalledWith("user-123", "f1");
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(lockQuerySql()).toContain("FOR UPDATE");
    expect(prisma.link.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["l2", "l1"] }, userId: "user-123" },
      data: { folderId: "f1" },
    });
    expect(result).toEqual({
      moved: [
        { id: "l1", previousFolderId: null },
        { id: "l2", previousFolderId: "f0" },
      ],
      notFound: ["foreign"],
    });
  });

  it("takes links out of their folders with null, without a folder check", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ id: "l1", folderId: "f0" }] as never);

    await moveLinksToFolder("user-123", ["l1"], null);

    expect(assertFolderOwned).not.toHaveBeenCalled();
    expect(prisma.link.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { folderId: null } }),
    );
  });

  it("writes nothing when none of the links are the user's (or they were just deleted)", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    const result = await moveLinksToFolder("user-123", ["x"], "f1");
    expect(prisma.link.updateMany).not.toHaveBeenCalled();
    expect(result).toEqual({ moved: [], notFound: ["x"] });
  });

  it("throws FolderNotFoundError for a foreign folder before touching links", async () => {
    vi.mocked(assertFolderOwned).mockRejectedValue(new FolderNotFoundError());
    await expect(moveLinksToFolder("user-123", ["l1"], "foreign")).rejects.toBeInstanceOf(
      FolderNotFoundError,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("maps a folder deleted mid-move (FK violation) to FolderNotFoundError", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ id: "l1", folderId: null }] as never);
    vi.mocked(prisma.link.updateMany).mockRejectedValue(
      Object.assign(new Error("fk"), { code: "P2003" }),
    );
    await expect(moveLinksToFolder("user-123", ["l1"], "f1")).rejects.toBeInstanceOf(
      FolderNotFoundError,
    );
  });
});

describe("searchLinksForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertFolderOwned).mockResolvedValue(undefined);
    vi.mocked(prisma.link.findMany).mockResolvedValue([]);
  });

  it("matches title, domain, URL or description case-insensitively, leaving out the folder's links", async () => {
    await searchLinksForUser("user-123", { query: "  React ", notInFolderId: "f1", limit: 20 });
    expect(assertFolderOwned).toHaveBeenCalledWith("user-123", "f1");
    expect(prisma.link.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-123",
        AND: [
          { OR: [{ folderId: null }, { folderId: { not: "f1" } }] },
          {
            OR: [
              { title: { contains: "React", mode: "insensitive" } },
              { domain: { contains: "React", mode: "insensitive" } },
              { url: { contains: "React", mode: "insensitive" } },
              { description: { contains: "React", mode: "insensitive" } },
            ],
          },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 21,
    });
  });

  it("lists everything for a blank query, caps the limit, and reports hasMore", async () => {
    vi.mocked(prisma.link.findMany).mockResolvedValue(
      Array.from({ length: 3 }, (_, i) => makeRow({ id: `l${i}` })) as never,
    );
    const result = await searchLinksForUser("user-123", { query: "", limit: 2 });
    expect(prisma.link.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-123" }, take: 3 }),
    );
    expect(result.links.map((link) => link.id)).toEqual(["l0", "l1"]);
    expect(result.hasMore).toBe(true);

    await searchLinksForUser("user-123", { query: "", limit: 10_000 });
    expect(prisma.link.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 101 }),
    );
  });

  it("throws FolderNotFoundError for someone else's folder", async () => {
    vi.mocked(assertFolderOwned).mockRejectedValue(new FolderNotFoundError());
    await expect(
      searchLinksForUser("user-123", { query: "", notInFolderId: "x", limit: 5 }),
    ).rejects.toBeInstanceOf(FolderNotFoundError);
  });
});

describe("listLinksForUser – search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.link.findMany).mockResolvedValue([]);
  });

  it("filters by query alongside the keyset cursor", async () => {
    await listLinksForUser("user-123", {
      limit: 30,
      cursor: "2025-06-15T10:00:00.000Z_link-9",
      contentType: null,
      query: " Blog ",
    });
    const { where } = vi.mocked(prisma.link.findMany).mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where.AND).toEqual([
      {
        OR: [
          { title: { contains: "Blog", mode: "insensitive" } },
          { domain: { contains: "Blog", mode: "insensitive" } },
          { url: { contains: "Blog", mode: "insensitive" } },
          { description: { contains: "Blog", mode: "insensitive" } },
        ],
      },
    ]);
    // The cursor keeps its own top-level OR.
    expect(where.OR).toBeDefined();
  });

  it("adds no filter for a blank query", async () => {
    await listLinksForUser("user-123", { limit: 30, cursor: null, contentType: null, query: "   " });
    const { where } = vi.mocked(prisma.link.findMany).mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toEqual({ userId: "user-123" });
  });
});

describe("isUrlSavedForUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it("matches the user's links by exact URL, any of the given forms", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue({ id: "l1" } as never);
    expect(await isUrlSavedForUser("user-123", ["a.com", "https://a.com/", "a.com"])).toBe(true);
    expect(prisma.link.findFirst).toHaveBeenCalledWith({
      where: { userId: "user-123", url: { in: ["a.com", "https://a.com/"] } },
      select: { id: true },
    });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
    expect(await isUrlSavedForUser("user-123", ["b.com"])).toBe(false);
  });
});

describe("deleteLinksForUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deletes only the user's links and returns the count", async () => {
    vi.mocked(prisma.link.deleteMany).mockResolvedValue({ count: 2 } as never);
    expect(await deleteLinksForUser("user-123", ["l1", "l2", "foreign"])).toBe(2);
    expect(prisma.link.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["l1", "l2", "foreign"] }, userId: "user-123" },
    });
  });

  it("deletes the uploads' blobs after the rows", async () => {
    const order: string[] = [];
    const uploads = [
      {
        url: "https://abc.public.blob.vercel-storage.com/users/user-123/c1/a.png",
        fileKey: "users/user-123/c1/a.png",
        thumbnail: "https://abc.public.blob.vercel-storage.com/users/user-123/c1/preview.webp",
      },
    ];
    vi.mocked(prisma.link.findMany).mockImplementationOnce((async () => {
      order.push("select");
      return uploads;
    }) as never);
    vi.mocked(prisma.link.deleteMany).mockImplementationOnce((async () => {
      order.push("delete");
      return { count: 2 };
    }) as never);
    vi.mocked(deleteBlobsFor).mockImplementationOnce(async () => {
      order.push("blobs");
    });

    expect(await deleteLinksForUser("user-123", ["l1", "l2"])).toBe(2);

    expect(prisma.link.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["l1", "l2"] }, userId: "user-123", fileKey: { not: null } },
      select: { url: true, fileKey: true, thumbnail: true },
    });
    expect(deleteBlobsFor).toHaveBeenCalledWith("user-123", uploads);
    expect(order).toEqual(["select", "delete", "blobs"]);
  });
});

describe("readLink", () => {
  beforeEach(() => {
    vi.mocked(auth.api.getSession).mockReset();
    vi.mocked(prisma.link.findFirst).mockReset();
  });

  it("throws UnauthorizedError when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(readLink("link-1")).rejects.toThrow(UnauthorizedError);
  });

  it("returns null when the link does not exist or is not owned by the user", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    const result = await readLink("nonexistent-id");

    expect(result).toBeNull();
  });

  it("queries by both id and userId so users cannot access each other's links", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    await readLink("link-1");

    expect(vi.mocked(prisma.link.findFirst)).toHaveBeenCalledWith({
      where: { id: "link-1", userId: "user-123" },
    });
  });

  it("returns a fully mapped Link object when found", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const row = makeRow({
      id: "link-99",
      url: "https://news.example.com/article",
      title: "Big News",
      description: "A very important story",
      thumbnail: "https://example.com/thumb.jpg",
      contentType: "WEB",
    });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);

    const result = await readLink("link-99");

    expect(result).toMatchObject({
      id: "link-99",
      url: "https://news.example.com/article",
      title: "Big News",
      description: "A very important story",
      thumbnail: "https://example.com/thumb.jpg",
      contentType: "WEB",
    });
    // userId must not be leaked in the mapped Link shape
    expect(result).not.toHaveProperty("userId");
  });
});

// ─── updateLink ──────────────────────────────────────────────────────────────

describe("updateLink", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(auth.api.getSession).mockReset();
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.update).mockReset();
    vi.mocked(ogs).mockReset();
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
    mockOgsSuccess();
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("throws UnauthorizedError when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(updateLink("link-1", { title: "New" })).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it("returns null when the link is not found or not owned by the user", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    const result = await updateLink("link-1", { title: "New title" });

    expect(result).toBeNull();
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
  });

  it("updates only title when title is provided and URL did not change", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const row = makeRow();
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({
      ...row,
      title: "New title",
    } as never);

    await updateLink("link-1", { title: "New title" });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { title: "New title" },
    });
  });

  it("updates only description when description is set to null explicitly", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const row = makeRow({ description: "Old desc" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({
      ...row,
      description: null,
    } as never);

    await updateLink("link-1", { description: null });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { description: null },
    });
  });

  it("re-scrapes metadata and updates contentType when URL changes", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const existing = makeRow({ url: "https://example.com" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(prisma.link.update).mockResolvedValue({
      ...existing,
      url: "https://youtu.be/dQw4w9WgXcQ",
      contentType: "YOUTUBE",
    } as never);
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({ title: "Rick Roll", author_name: "Rick Astley" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await updateLink("link-1", { url: "https://youtu.be/dQw4w9WgXcQ" });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          url: "https://youtu.be/dQw4w9WgXcQ",
          contentType: "YOUTUBE",
        }),
      }),
    );
  });

  it("returns existing link without calling prisma.update when URL is unchanged and no other fields are provided", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const row = makeRow({ url: "https://example.com" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);

    const result = await updateLink("link-1", { url: "https://example.com" });

    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
    // Returns the existing row directly (no Link mapping applied here since it returns the DB row)
    expect(result).toBe(row);
  });

  it("treats a whitespace-only url as no URL change", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const row = makeRow();
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({
      ...row,
      title: "Updated",
    } as never);

    await updateLink("link-1", { url: "   ", title: "Updated" });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { title: "Updated" },
    });
  });
});

// ─── updateLinkForUser ───────────────────────────────────────────────────────

describe("updateLinkForUser", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(auth.api.getSession).mockReset();
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.update).mockReset();
    vi.mocked(ogs).mockReset();
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
    mockOgsSuccess();
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("refuses to change an upload's URL, writing nothing", async () => {
    const row = {
      ...makeRow({ url: "https://abc.public.blob.vercel-storage.com/users/user-123/c1/a.png" }),
      fileKey: "users/user-123/c1/a.png",
    };
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);

    const err = await updateLinkForUser("user-123", "link-1", {
      url: "https://example.com/other",
      title: "New",
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(InvalidUploadError);
    expect((err as Error).message).toBe("An upload's file can't be changed");
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
    expect(vi.mocked(ogs)).not.toHaveBeenCalled();
  });

  it("accepts an upload's unchanged URL alongside a title edit", async () => {
    const url = "https://abc.public.blob.vercel-storage.com/users/user-123/c1/a.png";
    const row = { ...makeRow({ url }), fileKey: "users/user-123/c1/a.png" };
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({ ...row, title: "New" } as never);

    await updateLinkForUser("user-123", "link-1", { url, title: "New" });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { title: "New" },
    });
    expect(vi.mocked(ogs)).not.toHaveBeenCalled();
  });

  it("still edits an upload's title", async () => {
    const row = {
      ...makeRow({ url: "https://abc.public.blob.vercel-storage.com/users/user-123/c1/a.png" }),
      fileKey: "users/user-123/c1/a.png",
    };
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({ ...row, title: "New" } as never);

    await updateLinkForUser("user-123", "link-1", { title: "New" });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { title: "New" },
    });
  });

  it("writes embed:false when the url changes, so a live pearl is re-checked", async () => {
    const row = { ...makeRow({ url: "https://example.com/a" }), embed: true };
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue(row as never);

    await updateLinkForUser("user-123", "link-1", { url: "https://example.com/b" });

    const data = vi.mocked(prisma.link.update).mock.calls[0][0].data;
    expect(data.embed).toBe(false);
  });

  it("writes embed only while the url is still the one checked (expectedUrl)", async () => {
    const row = makeRow({ url: "https://example.com/a" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({ ...row, embed: true } as never);

    await updateLinkForUser("user-123", "link-1", {
      embed: true,
      expectedUrl: "https://example.com/a",
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1", url: "https://example.com/a" },
      data: { embed: true },
    });
  });

  it("throws LinkChangedError when the url changed since the check", async () => {
    const row = makeRow({ url: "https://example.com/b" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);

    const err = await updateLinkForUser("user-123", "link-1", {
      embed: true,
      expectedUrl: "https://example.com/a",
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(LinkChangedError);
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
  });

  it("throws LinkChangedError when the url changes between the read and the write (P2025)", async () => {
    const row = makeRow({ url: "https://example.com/a" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("not found"), { code: "P2025" }),
    );

    const err = await updateLinkForUser("user-123", "link-1", {
      embed: true,
      expectedUrl: "https://example.com/a",
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(LinkChangedError);
  });

  it("scopes the lookup to the given user and returns null for a link it doesn't own", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    const result = await updateLinkForUser("user-123", "link-1", {
      title: "New",
      folderId: "folder-1",
    });

    expect(result).toBeNull();
    expect(vi.mocked(prisma.link.findFirst)).toHaveBeenCalledWith({
      where: { id: "link-1", userId: "user-123" },
    });
    expect(vi.mocked(prisma.link.update)).not.toHaveBeenCalled();
    // Explicit user: no session lookup.
    expect(vi.mocked(auth.api.getSession)).not.toHaveBeenCalled();
  });

  it("writes the field edits and folderId in ONE update", async () => {
    const row = makeRow();
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({
      ...row,
      title: "New title",
      folderId: "folder-1",
    } as never);

    const result = await updateLinkForUser("user-123", "link-1", {
      title: "New title",
      folderId: "folder-1",
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { title: "New title", folderId: "folder-1" },
    });
    expect(result?.folderId).toBe("folder-1");
  });

  it("includes folderId: null to unfile alongside the edit", async () => {
    const row = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue({
      ...row,
      description: null,
      folderId: null,
    } as never);

    await updateLinkForUser("user-123", "link-1", {
      description: null,
      folderId: null,
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { description: null, folderId: null },
    });
  });

  it("re-scrapes a changed URL and carries folderId in the same update", async () => {
    const existing = makeRow({ url: "https://example.com" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(existing as never);
    vi.mocked(prisma.link.update).mockResolvedValue(existing as never);

    await updateLinkForUser("user-123", "link-1", {
      url: "https://example.org/page",
      folderId: "folder-1",
    });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          url: "https://example.org/page",
          domain: "example.org",
          folderId: "folder-1",
        }),
      }),
    );
  });

  it("leaves folderId out of the write when it isn't given", async () => {
    const row = makeRow({ folderId: "folder-1" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.update).mockResolvedValue(row as never);

    await updateLinkForUser("user-123", "link-1", { title: "T" });

    expect(vi.mocked(prisma.link.update)).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { title: "T" },
    });
  });

  it("maps a P2003 (folder deleted before the write) to FolderNotFoundError", async () => {
    vi.mocked(prisma.link.findFirst).mockResolvedValue(makeRow() as never);
    vi.mocked(prisma.link.update).mockRejectedValue(
      Object.assign(new Error("Foreign key constraint failed"), {
        code: "P2003",
      }),
    );

    await expect(
      updateLinkForUser("user-123", "link-1", {
        title: "New title",
        folderId: "folder-1",
      }),
    ).rejects.toThrow(FolderNotFoundError);
  });
});

// ─── deleteLink ──────────────────────────────────────────────────────────────

describe("deleteLink", () => {
  beforeEach(() => {
    vi.mocked(auth.api.getSession).mockReset();
    vi.mocked(prisma.link.findFirst).mockReset();
    vi.mocked(prisma.link.delete as ReturnType<typeof vi.fn>).mockReset();
    vi.mocked(deleteBlobsFor).mockReset().mockResolvedValue(undefined);
  });

  it("throws UnauthorizedError when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(deleteLink("link-1")).rejects.toThrow(UnauthorizedError);
  });

  it("returns false when the link does not exist or is not owned by the user", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    const result = await deleteLink("link-1");

    expect(result).toBe(false);
    expect(prisma.link.delete).not.toHaveBeenCalled();
  });

  it("returns true and deletes the link when it belongs to the user", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const row = makeRow({ id: "link-42" });
    vi.mocked(prisma.link.findFirst).mockResolvedValue(row as never);
    vi.mocked(prisma.link.delete as ReturnType<typeof vi.fn>).mockResolvedValue(
      row as never,
    );

    const result = await deleteLink("link-42");

    expect(result).toBe(true);
    expect(prisma.link.delete).toHaveBeenCalledWith({
      where: { id: "link-42" },
    });
  });

  it("queries by both id and userId so users cannot delete each other's links", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue(null);

    await deleteLink("link-1");

    expect(vi.mocked(prisma.link.findFirst)).toHaveBeenCalledWith({
      where: { id: "link-1", userId: "user-123" },
      select: { url: true, fileKey: true, thumbnail: true },
    });
    expect(deleteBlobsFor).not.toHaveBeenCalled();
  });

  it("deletes an upload's blobs after its row", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(MOCK_SESSION as never);
    const selected = {
      url: "https://abc.public.blob.vercel-storage.com/users/user-123/c1/a.png",
      fileKey: "users/user-123/c1/a.png",
      thumbnail: null,
    };
    const order: string[] = [];
    vi.mocked(prisma.link.findFirst).mockResolvedValue(selected as never);
    vi.mocked(prisma.link.delete as ReturnType<typeof vi.fn>).mockImplementation(
      async () => {
        order.push("delete");
        return {};
      },
    );
    vi.mocked(deleteBlobsFor).mockImplementation(async () => {
      order.push("blobs");
    });

    expect(await deleteLink("link-42")).toBe(true);

    expect(deleteBlobsFor).toHaveBeenCalledWith("user-123", [selected]);
    expect(order).toEqual(["delete", "blobs"]);
  });
});

describe("listLinksForResource", () => {
  beforeEach(() => {
    vi.mocked(prisma.link.findMany).mockReset().mockResolvedValue([] as never);
  });

  it("scopes to the user and orders newest first", async () => {
    await listLinksForResource("user-1", {});
    expect(prisma.link.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_SAVED_LINKS,
      select: {
        url: true,
        title: true,
        description: true,
        domain: true,
        contentType: true,
        createdAt: true,
        folder: { select: { name: true, emoji: true } },
      },
    });
  });

  it("filters by folder", async () => {
    await listLinksForResource("user-1", { folderId: "f-1" });
    expect(prisma.link.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1", folderId: "f-1" } }),
    );
  });

  it("normalizes the folder emoji", async () => {
    const base = {
      url: "https://a.test",
      title: "A",
      description: null,
      domain: "a.test",
      contentType: "WEB",
      createdAt: new Date(0),
    };
    vi.mocked(prisma.link.findMany).mockResolvedValue([
      { ...base, folder: { name: "Reading", emoji: null } },
      { ...base, folder: null },
    ] as never);
    const result = await listLinksForResource("user-1", {});
    expect(result[0].folder).toEqual({ name: "Reading", emoji: "🦪" });
    expect(result[1].folder).toBeNull();
  });
});

describe("countLinksForUser", () => {
  it("counts the user's links", async () => {
    vi.mocked(prisma.link.count).mockResolvedValue(7 as never);
    await expect(countLinksForUser("user-1")).resolves.toBe(7);
    expect(prisma.link.count).toHaveBeenCalledWith({ where: { userId: "user-1" } });
  });
});
