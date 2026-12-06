import {
  MAX_FOLDERS,
  MAX_SAVED_LINKS,
  MAX_UPLOAD_BYTES_PER_ACCOUNT,
  MAX_UPLOAD_FILE_BYTES,
} from "./limits";
import { STATIC_PAGES } from "./static-pages";

/**
 * What Purl is, in words search engines and AI assistants match questions
 * against ("bookmark manager", "save links"). One source for llms.txt, the
 * home page's JSON-LD and its Markdown version, so they never disagree.
 * Plain data (no server-only imports).
 */
export const PRODUCT_SUMMARY =
  "Purl is a free bookmark manager: a calm place to save and share your links and files. No ads, no AI.";

const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

/** Product facts, one claim each, in the order a newcomer asks them. */
export const PRODUCT_FACTS: readonly string[] = [
  "Save web pages, PDFs, YouTube videos and audio. Purl fetches each one's title, favicon, description and thumbnail.",
  `Organize links into folders (up to ${MAX_FOLDERS}) and share any folder at a public link, purl.live/@username/folder, with its own Atom feed.`,
  `Upload images, video and audio: up to ${mb(MAX_UPLOAD_FILE_BYTES)} MB a file and ${mb(MAX_UPLOAD_BYTES_PER_ACCOUNT)} MB per account.`,
  `Free for everyone, with no paid plans: up to ${MAX_SAVED_LINKS.toLocaleString("en-US")} saved links per account.`,
  "Save from a Chrome extension, the Android share sheet, a REST API or an MCP server (for Claude and other AI assistants).",
  "Import a browser bookmarks file, a Raindrop CSV or a Pocket CSV.",
  "Export every link as a bookmarks file that browsers, Raindrop and Purl can read.",
];

/** The facts as a Markdown section, for agents reading the home page. */
export function productFactsMarkdown(): string {
  return [
    "## About Purl",
    "",
    PRODUCT_SUMMARY,
    "",
    ...PRODUCT_FACTS.map((fact) => `- ${fact}`),
    "",
  ].join("\n");
}

/** /llms.txt (llmstxt.org): the summary, the facts and the public pages. */
export function buildLlmsTxt(baseUrl: string): string {
  return [
    "# Purl",
    "",
    `> ${PRODUCT_SUMMARY}`,
    "",
    "## What it does",
    ...PRODUCT_FACTS.map((fact) => `- ${fact}`),
    "",
    "## Pages",
    ...STATIC_PAGES.map(({ label, path }) => `- ${label}: ${baseUrl}${path}`),
    "",
  ].join("\n");
}
