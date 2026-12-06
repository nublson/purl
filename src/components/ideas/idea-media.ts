"use client";

import {
  AUDIO_NODE,
  IMAGE_NODE,
  VIDEO_NODE,
  type IdeaFileInfo,
} from "@/lib/ideas-shared";
import { uploadIdeaFile } from "@/lib/save-uploads";
import { UPLOADS_UNAVAILABLE_MESSAGE } from "@/lib/upload-picker";
import { contentTypeForMime } from "@/lib/uploads/mime";
import { validateUploadFile } from "@/lib/uploads/validate";
import { cleanPastedHtml } from "@/lib/idea-editor-input";
import { getRenderedAttributes, mergeAttributes, Node, type Editor } from "@tiptap/core";
import { Audio } from "@tiptap/extension-audio";
import { FileHandler } from "@tiptap/extension-file-handler";
import { Image } from "@tiptap/extension-image";
import { Youtube } from "@tiptap/extension-youtube";
import { Fragment, Slice, type Node as PmNode } from "@tiptap/pm/model";
import { toast } from "sonner";

/**
 * A file still uploading: its node shows the local `blob:` URL and carries
 * the upload's key, which is never stored (`ideaDocForSave` drops a media
 * node without an http(s) `src`, and a landed one gets `null`). Drawn
 * dimmed through `data-uploading`; never read from pasted HTML.
 */
const uploadIdAttribute = {
  uploadId: {
    default: null,
    parseHTML: () => null,
    renderHTML: (attributes: Record<string, unknown>) =>
      attributes.uploadId ? { "data-uploading": "" } : {},
  },
};

/** The tallest a media block draws, as a share of the screen's height. */
const MEDIA_MAX_VH = 70;

/**
 * A stored size as a positive width and height, else null: pasted HTML can
 * hand Tiptap strings (`"640"`) or junk, and the document rules don't check.
 */
export function mediaSize(attrs: Record<string, unknown>): { width: number; height: number } | null {
  const width = Number(attrs.width);
  const height = Number(attrs.height);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width, height }
    : null;
}

/**
 * An image's box before its file loads, from its stored size: its own width
 * at most, never wider than the column, never taller than `MEDIA_MAX_VH`, at
 * its ratio. Without a size the image takes its room as it loads.
 */
export function imageBoxStyle(attrs: Record<string, unknown>): string {
  const size = mediaSize(attrs);
  if (!size) return "";
  const ratio = size.width / size.height;
  return `aspect-ratio: ${size.width} / ${size.height}; width: min(100%, ${size.width}px, ${MEDIA_MAX_VH}vh * ${ratio})`;
}

/** Shown in an image's place when its file can't be loaded (deleted, offline). */
export const IMAGE_LOAD_FAILED = "Couldn't load image";

/**
 * An image block: an uploaded file, or an image pasted from a page. Drawn
 * in a wrapper (`data-idea-image`) so an image that fails to load shows
 * `IMAGE_LOAD_FAILED` on a muted box (`data-broken`), not the browser's
 * broken-image icon. The wrapper is the node view's own DOM, so neither the
 * flag nor the fallback ever reaches the document.
 */
export const IdeaImage = Image.extend({
  draggable: true,
  addAttributes() {
    return { ...this.parent?.(), ...uploadIdAttribute };
  },
  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement("div");
      dom.dataset.ideaImage = "";
      const img = document.createElement("img");
      img.draggable = false;
      const fallback = document.createElement("div");
      fallback.dataset.imageFallback = "";
      fallback.textContent = IMAGE_LOAD_FAILED;
      dom.append(img, fallback);
      img.addEventListener("error", () => (dom.dataset.broken = ""));
      img.addEventListener("load", () => delete dom.dataset.broken);

      let shown: Record<string, unknown> = {};
      const render = (current: PmNode) => {
        const attrs = getRenderedAttributes(
          current,
          editor.extensionManager.attributes.filter((a) => a.type === current.type.name),
        );
        for (const key of Object.keys(shown)) if (!(key in attrs)) img.removeAttribute(key);
        for (const [key, value] of Object.entries(attrs)) {
          if (value == null) img.removeAttribute(key);
          else if (img.getAttribute(key) !== String(value)) img.setAttribute(key, String(value));
        }
        shown = attrs;
        img.style.cssText = imageBoxStyle(current.attrs);
        fallback.title = typeof current.attrs.alt === "string" ? current.attrs.alt : "";
      };
      render(node);
      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false;
          render(updated);
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
}).configure({ inline: false, allowBase64: false });

/**
 * An audio block with the browser's controls. Only `src` is kept: pasted
 * `autoplay`, `loop` or `muted` would otherwise ride along in the document.
 */
export const IdeaAudio = Audio.extend({
  addAttributes() {
    return { src: { default: null }, ...uploadIdAttribute };
  },
}).configure({ addPasteHandler: false, preload: "metadata", controls: true });

/**
 * A video block with the browser's controls, inline on phones
 * (`playsinline`). An uploaded one keeps its size, so its box is drawn at
 * its ratio before the file's metadata arrives; one without is 16:9.
 */
export const IdeaVideo = Node.create({
  name: VIDEO_NODE,
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: null },
      width: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      height: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      ...uploadIdAttribute,
    };
  },

  parseHTML() {
    return [{ tag: 'video[src]:not([src^="data:"])' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const size = mediaSize(node.attrs);
    return [
      "video",
      mergeAttributes(HTMLAttributes, {
        ...(size && { style: `aspect-ratio: ${size.width} / ${size.height}` }),
        controls: "",
        playsinline: "",
        preload: "metadata",
      }),
    ];
  },
});

/** A YouTube video, embedded through youtube-nocookie.com. */
export const IdeaYoutube = Youtube.configure({
  nocookie: true,
  addPasteHandler: false,
  modestBranding: true,
  width: 640,
  height: 360,
});

type FileNodeType = typeof IMAGE_NODE | typeof AUDIO_NODE | typeof VIDEO_NODE;

function nodeTypeFor(mimeType: string): FileNodeType {
  const type = contentTypeForMime(mimeType);
  return type === "AUDIO" ? AUDIO_NODE : type === "VIDEO" ? VIDEO_NODE : IMAGE_NODE;
}

/** Media nodes still uploading are in the document. */
export function hasUploadingMedia(doc: PmNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (found) return false;
    if (node.attrs?.uploadId) found = true;
    return !found;
  });
  return found;
}

/** The position of the node uploading under `key`, else null (deleted meanwhile). */
function findUploading(doc: PmNode, key: string): number | null {
  let at: number | null = null;
  doc.descendants((node, pos) => {
    if (at !== null) return false;
    if (node.attrs?.uploadId === key) at = pos;
    return at === null;
  });
  return at;
}

/**
 * The landed file takes its node's place (a failed one removes it), outside
 * the undo history: an undo past it removes the node whole.
 */
function settle(editor: Editor, key: string, file: IdeaFileInfo | null) {
  if (editor.isDestroyed) return;
  const pos = findUploading(editor.state.doc, key);
  if (pos === null) return;
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  const tr = editor.state.tr.setMeta("addToHistory", false);
  if (file) {
    const attrs: Record<string, unknown> = { ...node.attrs, src: file.url, uploadId: null };
    if (node.type.name === IMAGE_NODE || node.type.name === VIDEO_NODE) {
      attrs.width = file.width;
      attrs.height = file.height;
    }
    tr.setNodeMarkup(pos, undefined, attrs);
  } else {
    tr.delete(pos, pos + node.nodeSize);
  }
  editor.view.dispatch(tr);
}

let nextKey = 0;

/** Object URLs outlive their node a moment, until the uploaded file is drawn. */
const REVOKE_DELAY_MS = 2000;

/**
 * Files dropped or pasted into an idea go into its text, not the feed: each
 * accepted file (`validateUploadFile`; a refusal toasts why) becomes an
 * image, audio or video block at `at` (else the selection), drawn from its
 * local copy while it uploads (`uploadIdeaFile`), then pointed at the
 * stored file. A failed upload removes its block and toasts. Leaving the
 * page (the editor destroyed) aborts what's still uploading.
 */
export function insertIdeaFiles(
  editor: Editor,
  files: File[],
  ctx: { userId: string; uploadsEnabled: boolean },
  at?: number,
) {
  if (!ctx.uploadsEnabled || !ctx.userId) {
    toast.error(UPLOADS_UNAVAILABLE_MESSAGE);
    return;
  }
  const accepted: { file: File; mimeType: string; key: string; local: string }[] = [];
  for (const file of files) {
    const check = validateUploadFile(file);
    if (!check.ok) {
      toast.error(check.message);
      continue;
    }
    accepted.push({
      file,
      mimeType: check.mimeType,
      key: `ideaFile:${++nextKey}`,
      local: URL.createObjectURL(file),
    });
  }
  if (accepted.length === 0) return;

  const { schema } = editor.state;
  const nodes = accepted.map(({ file, mimeType, key, local }) => {
    const type = nodeTypeFor(mimeType);
    return schema.nodes[type].create(
      type === IMAGE_NODE
        ? { src: local, alt: file.name, uploadId: key }
        : { src: local, uploadId: key },
    );
  });
  const slice = new Slice(Fragment.from(nodes), 0, 0);
  const { tr } = editor.state;
  if (at === undefined) tr.replaceSelection(slice);
  else tr.replaceRange(at, at, slice);
  editor.view.dispatch(tr.scrollIntoView());

  const controller = new AbortController();
  const abort = () => controller.abort();
  editor.on("destroy", abort);
  let left = accepted.length;
  for (const { file, mimeType, key, local } of accepted) {
    uploadIdeaFile(file, mimeType, { userId: ctx.userId, signal: controller.signal })
      .then((stored) => settle(editor, key, stored))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        settle(editor, key, null);
        toast.error(error instanceof Error ? error.message : `Couldn't upload ${file.name}`);
      })
      .finally(() => {
        setTimeout(() => URL.revokeObjectURL(local), REVOKE_DELAY_MS);
        left -= 1;
        if (left === 0) editor.off("destroy", abort);
      });
  }
}

/**
 * Copied HTML with words in it beside image files: Office apps (Word,
 * Pages, Excel, Numbers) add a PNG rendering of a copied paragraph or
 * table, and the text is what the user meant. A copied web image's HTML is
 * just its `<img>`, no text.
 */
export function htmlHasText(html: string): boolean {
  return (
    html
      .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;|&#160;/g, " ")
      .trim() !== ""
  );
}

/**
 * Tiptap's FileHandler routes every dropped or pasted file here (no type
 * filter: `validateUploadFile` knows types by extension too, and toasts a
 * refusal). It takes the paste whole (`consumePasteEvent`), so a picture of
 * copied text (only images, beside HTML with words in it) is pasted as that
 * HTML instead of uploaded.
 */
export function ideaFileHandler(ctx: { userId: string; uploadsEnabled: boolean }) {
  return FileHandler.configure({
    consumePasteEvent: true,
    onDrop: (editor, files, pos) => insertIdeaFiles(editor, files, ctx, pos),
    onPaste: (editor, files, html = "") => {
      if (files.every((file) => file.type.startsWith("image/")) && htmlHasText(html)) {
        editor.chain().focus().insertContent(cleanPastedHtml(html)).run();
        return;
      }
      insertIdeaFiles(editor, files, ctx);
    },
  });
}
