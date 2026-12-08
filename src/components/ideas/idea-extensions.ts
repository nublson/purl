import {
  IdeaAudio,
  ideaFileHandler,
  IdeaImage,
  IdeaUploads,
  IdeaVideo,
  IdeaYoutube,
} from "@/components/ideas/idea-media";
import { handleIdeaDrop, handleIdeaPaste } from "@/components/ideas/idea-paste";
import { MentionChip, MENTION_CHIP_ATTR } from "@/components/ideas/mention-chip";
import { pendingChipsPlugin } from "@/lib/idea-pending-chips";
import { mentionAttrsFromHtml } from "@/lib/idea-mentions";
import { MENTION_NODE, type MentionAttrs } from "@/lib/ideas-shared";
import { cleanPastedHtml } from "@/lib/idea-editor-input";
import { isApplePlatform } from "@/lib/platform";
import { Extension, InputRule, type Editor, type Extensions } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import { Typography } from "@tiptap/extension-typography";
import { Placeholder } from "@tiptap/extensions";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { IdeaBlockDrop } from "@/components/ideas/idea-block-drop";
import { moveBlock } from "@/components/ideas/idea-block-move";
import type { SuggestionOptions } from "@tiptap/suggestion";

/**
 * The placeholder on the empty line the caret is on (`showOnlyCurrent`,
 * inside lists too): "Heading 2" on a heading, how to start on an empty
 * idea, else how to mention (and, with a keyboard, ⌘K / Ctrl+K to link).
 * A line in a list reads "To-do" or "List item" instead, set in
 * `idea-editor.tsx`'s CSS: Tiptap keeps a paragraph's placeholder when only
 * the list around it changes, so the text here can't depend on it.
 */
export function ideaPlaceholder({ node, editor }: { node: PmNode; editor: Editor }): string {
  if (node.type.name === "heading") return `Heading ${node.attrs.level}`;
  if (editor.isEmpty) return "Write an idea, or type @ to mention a link or folder";
  if (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches) {
    return "Type @ for links and folders";
  }
  return `Type @ for links and folders, ${isApplePlatform() ? "⌘K" : "Ctrl+K"} to add a link`;
}

/** Reads a pasted chip element through `mentionAttrsFromHtml`. */
function fromElement(element: HTMLElement): MentionAttrs | null {
  return mentionAttrsFromHtml(
    (name) => element.getAttribute(name),
    element.textContent,
  );
}

/** One `data-*` attribute per mention attribute, so copy and paste keep chips. */
function dataAttribute(name: string, attr: keyof MentionAttrs) {
  return {
    default: attr === "label" ? "" : attr === "kind" ? "link" : null,
    parseHTML: (element: HTMLElement) => fromElement(element)?.[attr] ?? null,
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = attributes[attr];
      return typeof value === "string" ? { [name]: value } : {};
    },
  };
}

/**
 * A mention of a link or folder (`purlMention`): `kind`, `id` (`null` while
 * a pasted URL is still saving), `label` (the name or title when it was
 * inserted, for the agent and a chip still loading) and `url` (a link's).
 * Drawn by `MentionChip`. Text copies read as `@label`.
 */
export const PurlMention = Mention.extend({
  name: MENTION_NODE,
  selectable: true,
  atom: true,

  addAttributes() {
    return {
      kind: dataAttribute("data-kind", "kind"),
      id: dataAttribute("data-id", "id"),
      label: dataAttribute("data-label", "label"),
      url: dataAttribute("data-url", "url"),
    };
  },

  // A pasted chip the idea validator would refuse (a `javascript:` URL, no
  // id and no http(s) URL, an unknown kind, no label) is dropped, so it
  // can't make every later autosave fail.
  parseHTML() {
    return [
      {
        tag: `span[data-type="${this.name}"]`,
        getAttrs: (element) => (fromElement(element) ? null : false),
      },
    ];
  },

  renderText({ node }) {
    return `@${node.attrs.label ?? ""}`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MentionChip, {
      as: "span",
      // The chip handles its own clicks and Enter / Space; ProseMirror
      // would otherwise select the node or replace it.
      stopEvent: ({ event }) =>
        event.type === "mousedown" ||
        event.type === "click" ||
        (event.type === "keydown" &&
          ["Enter", " "].includes((event as KeyboardEvent).key)),
    });
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Enter on a selected chip opens it instead of replacing it.
      Enter: () => {
        const { selection } = this.editor.state;
        if (
          !(selection instanceof NodeSelection) ||
          selection.node.type.name !== this.name
        ) {
          return false;
        }
        const dom = this.editor.view.nodeDOM(selection.from);
        if (dom instanceof HTMLElement) {
          dom.querySelector<HTMLElement>(`[${MENTION_CHIP_ATTR}]`)?.click();
        }
        return true;
      },
    };
  },
});

export type IdeaPasteOptions = { userId: string; uploadsEnabled: boolean };

/**
 * Paste and drop of URLs: mention chips saved to Home (`idea-paste.ts`),
 * tracked by `pendingChipsPlugin` until they land; a lone YouTube URL is
 * embedded. Ahead of the link extension's own paste handling. Files are
 * left to FileHandler (`ideaFileHandler`).
 */
export const IdeaPaste = Extension.create({
  name: "ideaPaste",
  priority: 1100,

  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      pendingChipsPlugin(),
      new Plugin({
        key: new PluginKey("ideaPaste"),
        props: {
          handlePaste: (_view, event) => handleIdeaPaste(editor, event),
          handleDrop: (_view, event) => handleIdeaDrop(editor, event as DragEvent),
        },
      }),
    ];
  },
});

/** Word and Google Docs pastes cleaned (`cleanPastedHtml`) before they're parsed. */
const PasteCleanup = Extension.create({
  name: "pasteCleanup",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("pasteCleanup"),
        props: { transformPastedHTML: cleanPastedHtml },
      }),
    ];
  },
});

/**
 * Shortcuts beyond StarterKit's own (⌘⌥1–3 headings, ⌘⇧7 / ⌘⇧8 lists, ⌘B,
 * ⌘I) and TaskList's ⌘⇧9: ⌘K asks for a link on the selection
 * (`onLinkRequest`, the editor's link field), ⌘⌥0 turns a heading back into
 * a paragraph, ⌘⇧↑ / ⌘⇧↓ move the block at the caret (`moveBlock`: a list
 * item or to-do within its list, else the top-level block).
 */
/**
 * Whether the caret (an empty selection) is in the document's first
 * textblock: at its very start (`atStart`), or anywhere on its first line.
 */
function inFirstTextblock(editor: Editor, atStart: boolean): boolean {
  const { state, view } = editor;
  const { selection } = state;
  if (!selection.empty) return false;
  const first = Selection.atStart(state.doc);
  if (selection.$from.parent !== first.$from.parent) return false;
  return atStart ? selection.from === first.from : view.endOfTextblock("up");
}

/** Moves the block at the caret (see `moveBlock`); always handled. */
function moveBlockIn(editor: Editor, dir: "up" | "down"): boolean {
  const tr = moveBlock(editor.state, dir);
  if (tr) editor.view.dispatch(tr.scrollIntoView());
  return true;
}

const IdeaShortcuts = Extension.create<{
  onLinkRequest: () => void;
  onExitUp: () => void;
}>({
  name: "ideaShortcuts",
  addOptions() {
    return { onLinkRequest: () => {}, onExitUp: () => {} };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-k": () => {
        this.options.onLinkRequest();
        return true;
      },
      "Mod-Alt-0": () => this.editor.commands.setParagraph(),
      // Handled even where nothing moves (first or last place), so the
      // browser's select-to-start/end doesn't fire instead.
      "Mod-Shift-ArrowUp": () => moveBlockIn(this.editor, "up"),
      "Mod-Shift-ArrowDown": () => moveBlockIn(this.editor, "down"),
      // Back to the title from the text's start. Only from a plain first
      // paragraph: at a heading's or a list's start, Backspace keeps undoing
      // it into a paragraph first.
      Backspace: () => {
        const { $from } = this.editor.state.selection;
        if (
          $from.parent.type.name !== "paragraph" ||
          $from.depth !== 1 ||
          !inFirstTextblock(this.editor, true)
        ) {
          return false;
        }
        this.options.onExitUp();
        return true;
      },
      ArrowUp: () => {
        if (!inFirstTextblock(this.editor, false)) return false;
        this.options.onExitUp();
        return true;
      },
    };
  },
});

/**
 * GitHub's `- [ ] ` and `- [x] ` make a task. Typing `- ` already makes a
 * bullet, and TaskItem's own `[ ] ` rule can't wrap a bullet's paragraph, so
 * when `[ ] ` (or `[x] `) opens a bullet item, the item leaves its bullet
 * list (splitting it, other bullets stay) and becomes a task.
 */
const BulletToTask = Extension.create({
  name: "bulletToTask",

  addInputRules() {
    return [
      new InputRule({
        find: /^\s*\[([ xX])?\]\s$/,
        handler: ({ state, range, match, chain }) => {
          const $from = state.doc.resolve(range.from);
          if (
            $from.depth < 2 ||
            $from.node(-1).type.name !== "listItem" ||
            $from.node(-2).type.name !== "bulletList" ||
            $from.index(-1) !== 0
          ) {
            return null;
          }
          // Lift first: prosemirror's liftOutOfList checks the transaction's
          // mapping, so it fails after any earlier step in it. The brackets
          // go last, at their mapped place.
          chain()
            .liftListItem("listItem")
            .wrapInList("taskList")
            .command(({ tr }) => {
              tr.delete(tr.mapping.map(range.from), tr.mapping.map(range.to));
              return true;
            })
            .updateAttributes("taskItem", { checked: match[1]?.toLowerCase() === "x" })
            .run();
        },
      }),
    ];
  },
});

/**
 * The idea editor's extensions: paragraphs, headings 1–3, bullet, numbered
 * and task lists, hard breaks, bold, italic, links (⌘K, and a failed
 * paste's fallback text), mentions, image, audio and video blocks (files
 * dropped or pasted in, uploaded into the idea only) and YouTube embeds.
 * Markdown typing shortcuts come from the input rules, smart punctuation
 * from Typography, undo and redo from StarterKit, the rest from the
 * keyboard shortcuts and the format bar. `paste` sets who dropped or pasted
 * files upload for, and whether uploads are on; `onLinkRequest` opens the
 * link field (⌘K).
 */
export function ideaExtensions(opts: {
  suggestion: Omit<SuggestionOptions, "editor">;
  paste: IdeaPasteOptions;
  onLinkRequest?: () => void;
  /** Backspace at the text's start, ArrowUp on its first line: to the title. */
  onExitUp?: () => void;
}): Extensions {
  return [
    IdeaBlockDrop,
    StarterKit.configure({
      code: false,
      codeBlock: false,
      blockquote: false,
      strike: false,
      underline: false,
      horizontalRule: false,
      heading: { levels: [1, 2, 3] },
      // Where dragged text lands: a 2px accent line (colored in
      // globals.css, `.idea-drop-cursor`). Blocks dragged by their handle
      // draw their own (`IdeaBlockDrop`).
      dropcursor: { width: 2, color: false, class: "idea-drop-cursor" },
      link: { autolink: false, openOnClick: true, protocols: ["http", "https"] },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    BulletToTask,
    Placeholder.configure({
      placeholder: ideaPlaceholder,
      includeChildren: true,
      showOnlyCurrent: true,
    }),
    PurlMention.configure({ suggestion: opts.suggestion }),
    IdeaPaste,
    ideaFileHandler(opts.paste),
    IdeaUploads,
    IdeaImage,
    IdeaAudio,
    IdeaVideo,
    IdeaYoutube,
    Typography,
    PasteCleanup,
    IdeaShortcuts.configure({
      onLinkRequest: opts.onLinkRequest ?? (() => {}),
      onExitUp: opts.onExitUp ?? (() => {}),
    }),
  ];
}
