"use client";

import { primeMentionLinks } from "@/lib/idea-mention-link-cache";
import {
  insertPendingChips,
  settlePendingChip,
  type PendingChip,
} from "@/lib/idea-pending-chips";
import { toMentionLink } from "@/lib/idea-mentions";
import {
  isHttpUrl,
  isYouTubeSrc,
  MENTION_NODE,
  YOUTUBE_NODE,
} from "@/lib/ideas-shared";
import { parsePastedUrls, TOO_MANY_PASTED_URLS_MESSAGE } from "@/lib/pasted-urls";
import { saveLink } from "@/lib/save-link";
import { batchSummary, saveLinks } from "@/lib/save-links";
import type { Editor } from "@tiptap/core";
import { getEmbedUrlFromYoutubeUrl, isValidYoutubeUrl } from "@tiptap/extension-youtube";
import type { Transaction } from "@tiptap/pm/state";
import { toast } from "sonner";


let nextKey = 0;
const newKey = (prefix: string) => `${prefix}:${++nextKey}`;

/** Dispatches `tr` unless the editor is gone (the page left meanwhile). */
function dispatch(editor: Editor, tr: Transaction | null) {
  if (!tr || editor.isDestroyed) return;
  editor.view.dispatch(tr);
}

function settle(
  editor: Editor,
  key: string,
  replacement: Parameters<typeof settlePendingChip>[2],
) {
  if (editor.isDestroyed) return;
  dispatch(editor, settlePendingChip(editor.state, key, replacement));
}

/** The event comes from inside this editor's own element. */
function targetsEditor(editor: Editor, event: Event): boolean {
  if (editor.isDestroyed) return false;
  const target = event.target;
  if (typeof Node === "undefined" || !(target instanceof Node)) return true;
  return editor.view.dom.contains(target);
}

/** A failed save: the URL stays, as linked text. */
function fallBackToText(editor: Editor, key: string, url: string) {
  if (editor.isDestroyed) return;
  const { schema } = editor.state;
  const link = schema.marks.link;
  const text = schema.text(url, link ? [link.create({ href: url })] : []);
  settle(editor, key, text);
}

/**
 * The saved link's chip: its id and, from `GET /api/links/<id>`, its title
 * as the label (the URL when that lookup fails). The chip's cache gets the
 * link too, so it draws without a second request.
 */
async function resolveLinkChip(editor: Editor, key: string, id: string, url: string) {
  let title = "";
  let savedUrl = url;
  try {
    const res = await fetch(`/api/links/${encodeURIComponent(id)}`, {
      credentials: "same-origin",
    });
    const link = res.ok ? toMentionLink(await res.json()) : null;
    if (link) {
      primeMentionLinks([link]);
      title = link.title;
      if (isHttpUrl(link.url)) savedUrl = link.url;
    }
  } catch {
    // The URL stays the label.
  }
  settle(editor, key, { id, label: title || url, url: savedUrl });
}

type LinkChip = { key: string; url: string };

/**
 * Saves the pasted URLs one at a time to Home, like the page paste. Each
 * chip gets its id and title as its link lands; one that fails (or that the
 * save limit stops) falls back to its URL as linked text, and one toast at
 * the end says how many didn't make it.
 */
async function saveLinkChips(editor: Editor, chips: LinkChip[]) {
  if (chips.length === 1) {
    const [{ key, url }] = chips;
    // A single link: saveLink toasts its own failure, as on the page.
    const result = await saveLink(url);
    if (result && "id" in result) void resolveLinkChip(editor, key, result.id, url);
    else fallBackToText(editor, key, url);
    return;
  }

  let current = -1;
  const outcome = await saveLinks(
    chips.map((chip) => chip.url),
    {
      onStart: (_url, { index }) => {
        current = index - 1;
      },
      onSaved: (id) => {
        const chip = chips[current];
        void resolveLinkChip(editor, chip.key, id, chip.url);
      },
      onFailed: () => {
        const chip = chips[current];
        fallBackToText(editor, chip.key, chip.url);
      },
    },
  );
  // The save limit stopped the batch: the links never tried go back to text.
  for (const chip of chips.slice(current + 1)) {
    fallBackToText(editor, chip.key, chip.url);
  }
  if (outcome.failed > 0 || outcome.notAttempted > 0) {
    const { tone, message } = batchSummary(outcome, 0);
    toast[tone](message);
  }
}

/** An https YouTube URL the YouTube node can embed (a video, a short, a playlist). */
function isYouTubeVideo(url: string): boolean {
  return isYouTubeSrc(url) && !!isValidYoutubeUrl(url) && getEmbedUrlFromYoutubeUrl({ url }) !== null;
}

/**
 * Text that is nothing but URLs (as `parsePastedUrls` reads it): a pending
 * chip per URL, then each is saved; a lone YouTube URL is embedded instead.
 * Anything else is left to the editor.
 */
function pasteUrls(editor: Editor, text: string, at?: number): boolean {
  const pasted = parsePastedUrls(text.trim());
  if (pasted.urls.length === 0 || pasted.skipped > 0) return false;
  if (pasted.tooMany) {
    toast.error(TOO_MANY_PASTED_URLS_MESSAGE);
    return true;
  }
  // One YouTube video: embedded in the text, not saved as a link.
  if (pasted.urls.length === 1 && isYouTubeVideo(pasted.urls[0])) {
    const node = editor.state.schema.nodes[YOUTUBE_NODE]?.create({ src: pasted.urls[0] });
    if (!node) return false;
    const { tr } = editor.state;
    if (at === undefined) tr.replaceSelectionWith(node);
    else tr.replaceRangeWith(at, at, node);
    dispatch(editor, tr.scrollIntoView());
    return true;
  }
  const links = pasted.urls
    .filter((url) => isHttpUrl(url))
    .map((url) => ({ key: newKey("link"), url }));
  if (links.length === 0) return false;
  const chips: PendingChip[] = links.map(({ key, url }) => ({
    key,
    attrs: { kind: "link", id: null, label: url, url },
  }));
  dispatch(editor, insertPendingChips(editor.state, chips, at));
  void saveLinkChips(editor, links);
  return true;
}

/** Pasted HTML that carries chips (a copy from an idea) is the editor's. */
function hasMentionHtml(data: DataTransfer): boolean {
  return data.getData("text/html").includes(`data-type="${MENTION_NODE}"`);
}

/**
 * A paste into the idea: text that is only URLs saves them as chips (a lone
 * YouTube URL embeds it). Returns false for anything else (files, which
 * FileHandler takes; prose with URLs in it; chips copied from an idea),
 * which the editor pastes as usual.
 */
export function handleIdeaPaste(editor: Editor, event: ClipboardEvent): boolean {
  if (!targetsEditor(editor, event)) return false;
  const data = event.clipboardData;
  if (!data) return false;
  if ((data.files?.length ?? 0) > 0) return false;
  if (hasMentionHtml(data)) return false;
  return pasteUrls(editor, data.getData("text/plain"));
}

/**
 * A drop of URLs on the idea, at the drop point, like a paste. Files are
 * FileHandler's; a drag from inside the editor (moving a chip or text) is
 * the editor's.
 */
export function handleIdeaDrop(editor: Editor, event: DragEvent): boolean {
  if (!targetsEditor(editor, event)) return false;
  if (editor.view.dragging) return false;
  const data = event.dataTransfer;
  if (!data) return false;
  if ((data.files?.length ?? 0) > 0) return false;
  const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
  // Outside the text (a margin): not a place to insert anything.
  if (at === undefined) return false;
  if (hasMentionHtml(data)) return false;
  const text = data.getData("text/plain") || data.getData("text/uri-list");
  if (!pasteUrls(editor, text, at)) return false;
  event.preventDefault();
  return true;
}
