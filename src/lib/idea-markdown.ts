/**
 * Pure Markdown rendering of an idea for MCP clients. No server-only imports.
 */
import type { FolderSummary } from "@/lib/folders";
import {
  type IdeaDetail,
  type IdeaNode,
  type MentionAttrs,
  AUDIO_NODE,
  IMAGE_NODE,
  ideaMentions,
  MENTION_NODE,
  VIDEO_NODE,
  YOUTUBE_NODE,
} from "@/lib/ideas-shared";
import type { ResourceLink } from "@/lib/links";
import { escapeTitle, folderResourceUri, renderLinks } from "@/lib/mcp-resources";
import type { Link } from "@/utils/links";

export const IDEA_URI_TEMPLATE = "purl://ideas/{ideaId}";

export function ideaResourceUri(id: string): string {
  return `purl://ideas/${id}`;
}

export type ResolvedMentions = {
  links: Map<string, Link>;
  folders: Map<string, { folder: FolderSummary; links: ResourceLink[] }>;
};

const DESCRIPTION_MAX = 200;
const TYPE_LABELS: Record<string, string> = {
  WEB: "Web",
  PDF: "PDF",
  YOUTUBE: "YouTube",
  AUDIO: "Audio",
  IMAGE: "Image",
  VIDEO: "Video",
};

function stamp(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function target(url: string): string {
  return /[()\s]/.test(url) ? `<${url}>` : url;
}

const URL_TOKEN = /(https?:\/\/\S+)/;

/** Escapes Markdown syntax in plain text; leaves URLs and intraword `_` alone. */
function escapeText(s: string): string {
  return s
    .split(URL_TOKEN)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/[\\*[\]]/g, "\\$&")
            .replace(/(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, "\\_"),
    )
    .join("");
}

function oneLine(s: string | null | undefined, max?: number): string {
  const clean = (s ?? "").replace(/\s+/g, " ").trim();
  if (max === undefined) return clean;
  const chars = Array.from(clean);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : clean;
}

function mentionMarkdown(attrs: MentionAttrs, resolved: ResolvedMentions): string {
  if (attrs.id === null) return `<${attrs.url ?? ""}>`;
  if (attrs.kind === "folder") {
    const hit = resolved.folders.get(attrs.id);
    if (!hit) return `${escapeText(attrs.label)} (removed)`;
    return `[${escapeTitle(hit.folder.name)}](${folderResourceUri(hit.folder.id)})`;
  }
  const hit = resolved.links.get(attrs.id);
  if (!hit) return `${escapeText(attrs.label)} (removed)`;
  return `[${escapeTitle(hit.title) || escapeTitle(hit.url)}](${target(hit.url)})`;
}

function inline(nodes: IdeaNode[] | undefined, resolved: ResolvedMentions): string {
  let out = "";
  for (const n of nodes ?? []) {
    if (n.type === "hardBreak") {
      out += "\\\n";
    } else if (n.type === MENTION_NODE) {
      out += mentionMarkdown(n.attrs as MentionAttrs, resolved);
    } else if (n.type === "text") {
      const raw = escapeText(n.text ?? "");
      const core = raw.trim();
      if (core === "") {
        out += raw;
        continue;
      }
      const lead = raw.slice(0, raw.indexOf(core));
      const trail = raw.slice(lead.length + core.length);
      let s = core;
      for (const m of n.marks ?? []) {
        if (m.type === "italic") s = `_${s}_`;
        else if (m.type === "bold") s = `**${s}**`;
      }
      for (const m of n.marks ?? []) {
        if (m.type === "link") s = `[${s}](${target(String(m.attrs?.href ?? ""))})`;
      }
      s = lead + s + trail;
      out += s;
    }
  }
  return out;
}

function indent(lines: string[], by: string, skipFirst = false): string[] {
  return lines.map((l, i) => (l === "" || (skipFirst && i === 0) ? l : by + l));
}

function listItem(item: IdeaNode, marker: string, resolved: ResolvedMentions): string[] {
  const width = marker.startsWith("- ") ? 2 : marker.length;
  const body = blocks(item.content, resolved, false);
  if (body.length === 0) return [marker.trimEnd()];
  return [marker + body[0], ...indent(body.slice(1), " ".repeat(width))];
}

function blockLines(n: IdeaNode, resolved: ResolvedMentions): string[] {
  switch (n.type) {
    case "paragraph": {
      const text = inline(n.content, resolved);
      return text === "" ? [] : text.split("\n");
    }
    case "heading": {
      const level = Number(n.attrs?.level ?? 1) + 1;
      return [`${"#".repeat(level)} ${inline(n.content, resolved)}`];
    }
    case "bulletList":
      return (n.content ?? []).flatMap((i) => listItem(i, "- ", resolved));
    case "orderedList":
      return (n.content ?? []).flatMap((i, idx) => listItem(i, `${idx + 1}. `, resolved));
    case "taskList":
      return (n.content ?? []).flatMap((i) =>
        listItem(i, i.attrs?.checked === true ? "- [x] " : "- [ ] ", resolved),
      );
    case IMAGE_NODE:
      return [`![${escapeTitle(oneLine(String(n.attrs?.alt ?? "")))}](${target(String(n.attrs?.src ?? ""))})`];
    case AUDIO_NODE:
      return [`[Audio](${target(String(n.attrs?.src ?? ""))})`];
    case VIDEO_NODE:
      return [`[Video](${target(String(n.attrs?.src ?? ""))})`];
    case YOUTUBE_NODE:
      return [`[YouTube video](${target(String(n.attrs?.src ?? ""))})`];
    default:
      return [];
  }
}

/** Top level separates blocks by a blank line; inside a list item, blocks sit on consecutive lines. */
function blocks(nodes: IdeaNode[] | undefined, resolved: ResolvedMentions, spaced: boolean): string[] {
  const out: string[] = [];
  for (const n of nodes ?? []) {
    const lines = blockLines(n, resolved);
    if (lines.length === 0) continue;
    if (spaced && out.length > 0) out.push("");
    out.push(...lines);
  }
  return out;
}

function referenceLines(m: MentionAttrs, resolved: ResolvedMentions): string[] {
  if (m.kind === "folder") {
    const hit = resolved.folders.get(m.id ?? "");
    if (!hit) return [`- ~~${escapeTitle(m.label)}~~ · removed`];
    let head = `- [${escapeTitle(hit.folder.name)}](${folderResourceUri(hit.folder.id)}) · folder`;
    const description = oneLine(hit.folder.description);
    if (description) head += ` · ${description}`;
    const links =
      hit.links.length > 0 ? indent(renderLinks(hit.links, { withFolder: false }).split("\n"), "  ") : [];
    return [head, ...links];
  }
  const hit = resolved.links.get(m.id ?? "");
  if (!hit) return [`- ~~${escapeTitle(m.label)}~~ · removed`];
  const title = escapeTitle(hit.title) || escapeTitle(hit.url);
  let line = `- [${title}](${target(hit.url)})`;
  const label = TYPE_LABELS[hit.contentType];
  if (label) line += ` · ${label}`;
  if (hit.upload) {
    line += " · uploaded file";
  } else {
    const description = oneLine(hit.description, DESCRIPTION_MAX);
    if (description) line += ` · ${description}`;
  }
  return [line];
}

export function renderIdeaMarkdown(idea: IdeaDetail, resolved: ResolvedMentions): string {
  const parts = [
    `# ${idea.title === null ? "Untitled idea" : escapeText(oneLine(idea.title))}`,
    `_Created ${stamp(idea.createdAt)} · Last edited ${stamp(idea.updatedAt)}_`,
  ];
  const body = blocks(idea.content.content, resolved, true).join("\n");
  if (body) parts.push(body);
  const mentions = ideaMentions(idea.content);
  if (mentions.length > 0) {
    parts.push(
      ["## References", "", ...mentions.flatMap((m) => referenceLines(m, resolved))].join("\n"),
    );
  }
  return `${parts.join("\n\n")}\n`;
}
