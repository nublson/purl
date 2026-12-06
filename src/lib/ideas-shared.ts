import type { ContentType } from "@/generated/prisma/enums";
import { MAX_IDEA_SNIPPET_LENGTH, MAX_IDEA_TITLE_LENGTH } from "@/lib/limits";

export type IdeaMark = { type: string; attrs?: Record<string, unknown> };

export type IdeaNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: IdeaNode[];
  text?: string;
  marks?: IdeaMark[];
};

export type IdeaDoc = { type: "doc"; content?: IdeaNode[] };

export type MentionAttrs = {
  kind: "link" | "folder";
  id: string | null;
  label: string;
  url: string | null;
};

export const MENTION_NODE = "purlMention";

/** Media blocks: an image, audio or video file (an upload or a link), or a YouTube video. */
export const IMAGE_NODE = "image";
export const AUDIO_NODE = "audio";
export const VIDEO_NODE = "video";
export const YOUTUBE_NODE = "youtube";
/** The nodes whose `src` is a file (`ideaFileUrls`). */
const FILE_NODES = new Set([IMAGE_NODE, AUDIO_NODE, VIDEO_NODE]);
const MEDIA_NODES = new Set([...FILE_NODES, YOUTUBE_NODE]);

/** Hosts a YouTube node may point at (what Tiptap's YouTube extension embeds). */
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function isYouTubeSrc(v: unknown): v is string {
  if (!isHttpUrl(v)) return false;
  const u = new URL(v);
  return u.protocol === "https:" && YOUTUBE_HOSTS.has(u.hostname.toLowerCase());
}

/** A file uploaded into an idea's text, as `POST /api/ideas/files` answers it. */
export type IdeaFileInfo = {
  url: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  /** Whole seconds, for audio and video. */
  duration: number | null;
};

export type IdeaSummary = {
  id: string;
  title: string | null;
  snippet: string;
  cover: IdeaCover | null;
  updatedAt: number;
};

export type IdeaDetail = IdeaSummary & {
  content: IdeaDoc;
  createdAt: number;
  folderId: string | null;
};

export type MentionLink = {
  id: string;
  title: string;
  url: string;
  favicon: string;
  /** An image's preview (an upload's), drawn in the chip; null without one. */
  thumbnail: string | null;
  contentType: ContentType;
  upload: boolean;
};

const NODE_TYPES = new Set([
  "doc",
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "text",
  "hardBreak",
  MENTION_NODE,
  ...MEDIA_NODES,
]);
const MARK_TYPES = new Set(["bold", "italic", "link"]);
const MAX_DEPTH = 20;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isHttpUrl(v: unknown): v is string {
  if (typeof v !== "string") return false;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function validMark(m: unknown): boolean {
  if (!isRecord(m) || typeof m.type !== "string" || !MARK_TYPES.has(m.type)) {
    return false;
  }
  if (m.type === "link") {
    return isRecord(m.attrs) && isHttpUrl(m.attrs.href);
  }
  return true;
}

function validNode(n: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH) return false;
  if (!isRecord(n) || typeof n.type !== "string" || !NODE_TYPES.has(n.type)) {
    return false;
  }
  const attrs = isRecord(n.attrs) ? n.attrs : undefined;
  if (n.type === "heading") {
    const level = attrs?.level;
    if (level !== 1 && level !== 2 && level !== 3) return false;
  }
  if (n.type === "taskItem" && attrs && "checked" in attrs) {
    if (typeof attrs.checked !== "boolean") return false;
  }
  if (n.type === MENTION_NODE) {
    if (!attrs) return false;
    if (attrs.kind !== "link" && attrs.kind !== "folder") return false;
    if (typeof attrs.label !== "string") return false;
    const id = attrs.id;
    if (id !== null && typeof id !== "string") return false;
    const url = attrs.url;
    if (url !== null && url !== undefined && !isHttpUrl(url)) return false;
    if (id === null && !isHttpUrl(url)) return false;
  }
  if (MEDIA_NODES.has(n.type)) {
    const src = attrs?.src;
    if (n.type === YOUTUBE_NODE ? !isYouTubeSrc(src) : !isHttpUrl(src)) return false;
    for (const key of ["alt", "title"] as const) {
      const v = attrs?.[key];
      if (v !== undefined && v !== null && typeof v !== "string") return false;
    }
    if (n.content !== undefined) return false;
  }
  if (n.type === "text" && typeof n.text !== "string") return false;
  if (n.marks !== undefined) {
    if (!Array.isArray(n.marks) || !n.marks.every(validMark)) return false;
  }
  if (n.content !== undefined) {
    if (!Array.isArray(n.content)) return false;
    if (!n.content.every((c) => validNode(c, depth + 1))) return false;
  }
  return true;
}

/** Returns the doc when it only uses allowed nodes and marks, else null. */
export function parseIdeaDoc(value: unknown): IdeaDoc | null {
  if (!isRecord(value) || value.type !== "doc") return null;
  return validNode(value, 0) ? (value as IdeaDoc) : null;
}

const BLOCKS = new Set(["paragraph", "heading", "listItem", "taskItem"]);

function lines(doc: IdeaDoc): string[] {
  const out: string[] = [];
  let cur = "";
  const flush = () => {
    out.push(cur);
    cur = "";
  };
  const walk = (n: IdeaNode) => {
    if (n.type === "text") cur += n.text ?? "";
    else if (n.type === "hardBreak") flush();
    else if (n.type === MENTION_NODE) {
      cur += String((n.attrs as Partial<MentionAttrs> | undefined)?.label ?? "");
    } else {
      n.content?.forEach(walk);
      if (BLOCKS.has(n.type) && !n.content?.some((c) => BLOCKS.has(c.type) || c.type.endsWith("List"))) {
        flush();
      }
    }
  };
  doc.content?.forEach(walk);
  if (cur) flush();
  return out;
}

export function ideaPlainText(doc: IdeaDoc): string {
  return lines(doc).join("\n");
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

function cut(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * A typed title as it's stored: trimmed, whitespace collapsed to single
 * spaces (a pasted line break becomes a space), null when nothing is left.
 * Doesn't cut: over `MAX_IDEA_TITLE_LENGTH` is the caller's to refuse.
 */
export function normalizeIdeaTitle(value: string): string | null {
  return collapse(value) || null;
}

/**
 * A paste into the title field: its line breaks become spaces and it takes
 * the selection `start`..`end`, cut to the room the rest leaves under
 * `MAX_IDEA_TITLE_LENGTH`, so the text around it is never cut. `caret` is
 * just after what went in.
 */
export function pasteIntoTitle(
  value: string,
  start: number,
  end: number,
  text: string,
): { value: string; caret: number } {
  const room = Math.max(0, MAX_IDEA_TITLE_LENGTH - (value.length - (end - start)));
  const inserted = text.replace(/\s*[\r\n]+\s*/g, " ").slice(0, room);
  return {
    value: value.slice(0, start) + inserted + value.slice(end),
    caret: start + inserted.length,
  };
}

/** The body's text from its first line, on one line, cut for a preview. */
function snippetOf(all: string[]): string {
  return cut(collapse(all.join(" ")), MAX_IDEA_SNIPPET_LENGTH);
}

export function ideaSnippet(doc: IdeaDoc): string {
  return snippetOf(lines(doc));
}

/**
 * The snippet from the stored plain text (`ideaPlainText`), for queries that
 * don't load the document. Same as `ideaSnippet` unless a text node holds a
 * line break of its own (the editor never writes one).
 */
export function ideaSnippetFromText(text: string): string {
  return snippetOf(text.split("\n"));
}

function collectMentions(doc: IdeaDoc): MentionAttrs[] {
  const out: MentionAttrs[] = [];
  const walk = (n: IdeaNode) => {
    if (n.type === MENTION_NODE && n.attrs) out.push(n.attrs as MentionAttrs);
    n.content?.forEach(walk);
  };
  doc.content?.forEach(walk);
  return out;
}

function hasMedia(doc: IdeaDoc): boolean {
  const walk = (n: IdeaNode): boolean =>
    MEDIA_NODES.has(n.type) || (n.content ?? []).some(walk);
  return (doc.content ?? []).some(walk);
}

/** Nothing to keep: no title (when given), no text, mention or media. */
export function isEmptyIdea(doc: IdeaDoc, title: string | null = null): boolean {
  return (
    (title === null || collapse(title) === "") &&
    collapse(ideaPlainText(doc)) === "" &&
    collectMentions(doc).length === 0 &&
    !hasMedia(doc)
  );
}

/**
 * The `src` of every image, audio and video node, deduped, in order: the
 * files the idea shows (`IdeaFile` rows are matched to them by URL).
 */
export function ideaFileUrls(doc: IdeaDoc): string[] {
  const out = new Set<string>();
  const walk = (n: IdeaNode) => {
    const src = n.attrs?.src;
    if (FILE_NODES.has(n.type) && isHttpUrl(src)) out.add(src);
    n.content?.forEach(walk);
  };
  doc.content?.forEach(walk);
  return [...out];
}

/** A positive finite number from a stored attribute (a number or a numeric string), else null. */
export function positiveNumber(v: unknown): number | null {
  if (typeof v !== "number" && typeof v !== "string") return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The image an idea's card shows: its first block's, when that is an image. */
export type IdeaCover = { url: string; width: number | null; height: number | null };

function isEmptyParagraph(n: IdeaNode): boolean {
  return (
    n.type === "paragraph" &&
    (n.content ?? []).every((c) => c.type === "text" && collapse(c.text ?? "") === "")
  );
}

/**
 * The cover: the first block that isn't an empty paragraph, when it's an
 * image with an http(s) `src` (a file still uploading has a `blob:` one).
 * Videos, audio and YouTube give none.
 */
export function ideaCover(doc: IdeaDoc): IdeaCover | null {
  const first = (doc.content ?? []).find((n) => !isEmptyParagraph(n));
  if (!first || first.type !== IMAGE_NODE || !isHttpUrl(first.attrs?.src)) return null;
  return {
    url: first.attrs.src,
    width: coverSize(first.attrs.width),
    height: coverSize(first.attrs.height),
  };
}

/** The largest size a cover column (a Postgres `integer`) holds, once rounded. */
const MAX_COVER_SIZE = 2_147_483_647;

/** A cover's size, or null (unknown) when it's not one or too large to store. */
function coverSize(v: unknown): number | null {
  const n = positiveNumber(v);
  return n !== null && Math.round(n) <= MAX_COVER_SIZE ? n : null;
}

/** What the idea page saves: its title (null when empty) and its text. */
export type IdeaEdit = { title: string | null; content: IdeaDoc };

export function ideaMentions(doc: IdeaDoc): MentionAttrs[] {
  const seen = new Set<string>();
  const out: MentionAttrs[] = [];
  for (const m of collectMentions(doc)) {
    if (m.id === null) continue;
    const key = `${m.kind}:${m.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

export function ideaContentBytes(doc: IdeaDoc): number {
  return new TextEncoder().encode(JSON.stringify(doc)).length;
}

/**
 * The document as it's saved: chips that only exist while this page waits
 * for something are taken out. A file still uploading (no id, no url) is
 * dropped; a pasted link still saving (no id, an http(s) url) becomes its
 * URL as linked text, since a stored pending chip would spin forever after a
 * reload. Mentions with an id stay as they are. A media node whose `src`
 * isn't http(s) (a file still uploading shows its local `blob:` URL) is
 * dropped too. The input isn't changed.
 */
export function ideaDocForSave(doc: IdeaDoc): IdeaDoc {
  const strip = (nodes: IdeaNode[]): IdeaNode[] => {
    const out: IdeaNode[] = [];
    for (const n of nodes) {
      if (n.type === MENTION_NODE) {
        const attrs = (n.attrs ?? {}) as Partial<MentionAttrs>;
        if (attrs.id === null || attrs.id === undefined) {
          if (isHttpUrl(attrs.url)) {
            out.push({
              type: "text",
              text: attrs.url,
              marks: [{ type: "link", attrs: { href: attrs.url } }],
            });
          }
          continue;
        }
        out.push(n);
        continue;
      }
      if (MEDIA_NODES.has(n.type) && !isHttpUrl(n.attrs?.src)) continue;
      out.push(n.content ? { ...n, content: strip(n.content) } : n);
    }
    return out;
  };
  return doc.content ? { ...doc, content: strip(doc.content) } : doc;
}
