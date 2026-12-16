/**
 * Helpers for reading just enough HTML to parse Open Graph / Twitter metadata.
 * Full marketing pages (e.g. Webflow) can be hundreds of KB; OG tags live in <head>.
 */

/** Stop reading once we have a complete head, or hit this safety cap. */
export const OG_HTML_READ_MAX_BYTES = 512 * 1024;

const HEAD_CLOSE_TAG = "</head>";

/**
 * YouTube's channel and playlist pages put their tags in the body, after
 * `</head>` and some 870 KB of inline script, so they get a bigger budget.
 */
export const YOUTUBE_HTML_READ_MAX_BYTES = 2 * 1024 * 1024;

/** The last tag we use there: the title, description and image all come before it. */
const YOUTUBE_LAST_TAG = /<meta\s+name="twitter:image"[^>]*>/i;

/** Longest tag that may be split across two chunks and still be found. */
const TAG_OVERLAP = 4096;

/** Returns HTML truncated at `</head>` (inclusive), or the full string if absent. */
export function truncateHtmlAtHead(html: string): string {
  const idx = html.toLowerCase().indexOf(HEAD_CLOSE_TAG);
  if (idx === -1) return html;
  return html.slice(0, idx + HEAD_CLOSE_TAG.length);
}

/**
 * Reads a response body until `</head>` or {@link OG_HTML_READ_MAX_BYTES}.
 * Cancels the underlying stream early so large bodies are not fully downloaded.
 */
export async function readHtmlForOpenGraph(
  response: Response,
  maxBytes: number = OG_HTML_READ_MAX_BYTES,
): Promise<string> {
  if (!response.body) {
    const html = await response.text();
    return truncateHtmlAtHead(html);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let html = "";
  let consumed = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;

      const remaining = maxBytes - consumed;
      if (remaining <= 0) break;

      const chunk =
        value.byteLength > remaining ? value.subarray(0, remaining) : value;
      consumed += chunk.byteLength;
      html += decoder.decode(chunk, { stream: true });

      const closeIdx = html.toLowerCase().indexOf(HEAD_CLOSE_TAG);
      if (closeIdx >= 0) {
        html = html.slice(0, closeIdx + HEAD_CLOSE_TAG.length);
        await reader.cancel().catch(() => {});
        return html;
      }

      if (consumed >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } catch (err) {
    await reader.cancel().catch(() => {});
    throw err;
  }

  html += decoder.decode();
  return truncateHtmlAtHead(html);
}

/**
 * Reads a YouTube page past `</head>`, until its last metadata tag or
 * {@link YOUTUBE_HTML_READ_MAX_BYTES}, then cancels the stream.
 */
export async function readYouTubeHtmlForOpenGraph(
  response: Response,
  maxBytes: number = YOUTUBE_HTML_READ_MAX_BYTES,
): Promise<string> {
  if (!response.body) return response.text();

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let html = "";
  let remaining = maxBytes;

  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = value.subarray(0, remaining);
      remaining -= chunk.byteLength;
      // Only the new text (and a tag's worth before it) can hold the match.
      const from = Math.max(0, html.length - TAG_OVERLAP);
      html += decoder.decode(chunk, { stream: true });

      const match = YOUTUBE_LAST_TAG.exec(html.slice(from));
      if (match) {
        html = html.slice(0, from + match.index + match[0].length);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  return html;
}
