import { describe, expect, it } from "vitest";
import {
  OG_HTML_READ_MAX_BYTES,
  readHtmlForOpenGraph,
  readYouTubeHtmlForOpenGraph,
  truncateHtmlAtHead,
} from "./og-html";

describe("truncateHtmlAtHead", () => {
  it("cuts at the closing head tag regardless of case", () => {
    const html =
      "<html><HEAD><meta property=\"og:title\" content=\"T\"/></HEAD><body>" +
      "x".repeat(10_000) +
      "</body></html>";
    const truncated = truncateHtmlAtHead(html);
    expect(truncated.toLowerCase().endsWith("</head>")).toBe(true);
    expect(truncated).not.toContain("xxxxx");
    expect(truncated).toContain('property="og:title"');
  });

  it("returns the full string when </head> is missing", () => {
    expect(truncateHtmlAtHead("<html><body>hi</body></html>")).toBe(
      "<html><body>hi</body></html>",
    );
  });
});

describe("readHtmlForOpenGraph", () => {
  it("stops after </head> without retaining the body", async () => {
    const body = "B".repeat(200_000);
    const html = `<html><head><title>Hi</title></head><body>${body}</body></html>`;
    const res = new Response(html, {
      status: 200,
      headers: { "content-type": "text/html" },
    });
    const out = await readHtmlForOpenGraph(res);
    expect(out).toBe("<html><head><title>Hi</title></head>");
    expect(out).not.toContain("BBB");
  });

  it("respects the max-bytes cap when </head> never appears", async () => {
    const html = "Z".repeat(OG_HTML_READ_MAX_BYTES + 50_000);
    const res = new Response(html, { status: 200 });
    const out = await readHtmlForOpenGraph(res, 8_000);
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(8_000);
  });
});

describe("readYouTubeHtmlForOpenGraph", () => {
  const TAGS =
    '<meta property="og:title" content="A channel">' +
    '<meta property="og:image" content="https://yt3.example/a.jpg">' +
    '<meta name="twitter:image" content="https://yt3.example/a.jpg">';
  const page = (after: string) =>
    "<html><head></head><body><script>" +
    "x".repeat(OG_HTML_READ_MAX_BYTES + 100_000) +
    "</script>" +
    after;

  /** A response streamed in the given pieces, recording an early cancel. */
  function streamed(parts: string[]) {
    let cancelled = false;
    const encoder = new TextEncoder();
    const queue = parts.map((part) => encoder.encode(part));
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = queue.shift();
        if (next) controller.enqueue(next);
        else controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    return { response: new Response(body), wasCancelled: () => cancelled };
  }

  it("finds tags after </head> and past the usual cap, then stops", async () => {
    const { response, wasCancelled } = streamed([
      page(TAGS) + "REST",
      "MORE",
      "MORE",
    ]);
    const out = await readYouTubeHtmlForOpenGraph(response);
    expect(out.endsWith(TAGS)).toBe(true);
    expect(wasCancelled()).toBe(true);
  });

  it("finds the last tag when it is split across chunks", async () => {
    const html = page(TAGS);
    const { response } = streamed([
      html.slice(0, -30),
      html.slice(-30) + "REST",
    ]);
    const out = await readYouTubeHtmlForOpenGraph(response);
    expect(out).toBe(html);
  });

  it("respects the cap when the tags never appear", async () => {
    const { response, wasCancelled } = streamed(["Z".repeat(6_000), "Z".repeat(6_000), "Z"]);
    const out = await readYouTubeHtmlForOpenGraph(response, 8_000);
    expect(out).toHaveLength(8_000);
    expect(wasCancelled()).toBe(true);
  });

  it("reads the full body when the response has no stream", async () => {
    const html = page(TAGS) + "TAIL";
    const res = new Response(html, { status: 200 });
    Object.defineProperty(res, "body", { value: null });
    const out = await readYouTubeHtmlForOpenGraph(res);
    expect(out).toBe(html);
  });
});
