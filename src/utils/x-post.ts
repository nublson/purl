import { decodeEntities } from "./html-entities";
import { parseHttpUrl } from "./url";

const X_HOSTS = new Set(["x.com", "twitter.com"]);
const POST_PATH = /^\/(?:i\/web|[^/]+)\/status\/(\d+)(?:\/|$)/;

/** The id of the X (Twitter) post a URL points at, or null when it isn't one. */
export function getXPostId(url: string): string | null {
  const parsed = parseHttpUrl(url);
  if (!parsed) return null;
  const hostname = parsed.hostname.toLowerCase().replace(/^(?:www|mobile)\./, "");
  if (!X_HOSTS.has(hostname)) return null;
  return POST_PATH.exec(parsed.pathname)?.[1] ?? null;
}

/**
 * A post's text from its oEmbed HTML (the blockquote's one paragraph), line
 * breaks kept and the link to its own photo or video dropped. Null when it
 * says nothing: only media, or only a link, which is how an Article reads.
 */
export function xPostText(html: string): string | null {
  const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
  if (!paragraph) return null;
  const text = decodeEntities(
    paragraph
      .replace(/<a\b[^>]*>pic\.twitter\.com\/[^<]*<\/a>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  ).trim();
  return !text || /^https:\/\/t\.co\/\S+$/.test(text) ? null : text;
}
