import { handleIdeaDrop, handleIdeaPaste } from "@/components/ideas/idea-paste";
import { MentionChip, MENTION_CHIP_ATTR } from "@/components/ideas/mention-chip";
import { pendingChipsPlugin } from "@/lib/idea-pending-chips";
import { mentionAttrsFromHtml } from "@/lib/idea-mentions";
import { MENTION_NODE, type MentionAttrs } from "@/lib/ideas-shared";
import { Extension, InputRule, type Extensions } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import { Placeholder } from "@tiptap/extensions";
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionOptions } from "@tiptap/suggestion";

export const IDEA_PLACEHOLDER = "Write an idea…";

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
 * Paste and drop: URLs and files become mention chips saved to Home
 * (`idea-paste.ts`), tracked by `pendingChipsPlugin` until they land. Ahead
 * of the link extension's own paste handling.
 */
export const IdeaPaste = Extension.create<IdeaPasteOptions>({
  name: "ideaPaste",
  priority: 1100,

  addOptions() {
    return { userId: "", uploadsEnabled: false };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const ctx = () => ({
      userId: this.options.userId,
      uploadsEnabled: this.options.uploadsEnabled,
    });
    return [
      pendingChipsPlugin(),
      new Plugin({
        key: new PluginKey("ideaPaste"),
        props: {
          handlePaste: (_view, event) => handleIdeaPaste(editor, event, ctx()),
          handleDrop: (_view, event) =>
            handleIdeaDrop(editor, event as DragEvent, ctx()),
        },
      }),
    ];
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
 * and task lists, hard breaks, bold, italic, links (only for a failed
 * paste's fallback text), and mentions. Markdown typing shortcuts come from
 * the input rules; there is no toolbar. `paste` sets who pasted files
 * upload for, and whether uploads are on.
 */
export function ideaExtensions(opts: {
  suggestion: Omit<SuggestionOptions, "editor">;
  paste: IdeaPasteOptions;
}): Extensions {
  return [
    StarterKit.configure({
      code: false,
      codeBlock: false,
      blockquote: false,
      strike: false,
      underline: false,
      horizontalRule: false,
      heading: { levels: [1, 2, 3] },
      link: { autolink: false, openOnClick: true, protocols: ["http", "https"] },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    BulletToTask,
    Placeholder.configure({ placeholder: IDEA_PLACEHOLDER }),
    PurlMention.configure({ suggestion: opts.suggestion }),
    IdeaPaste.configure(opts.paste),
  ];
}
