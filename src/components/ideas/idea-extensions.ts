import { MentionChip, MENTION_CHIP_ATTR } from "@/components/ideas/mention-chip";
import { mentionAttrsFromHtml } from "@/lib/idea-mentions";
import { MENTION_NODE, type MentionAttrs } from "@/lib/ideas-shared";
import type { Extensions } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import { Placeholder } from "@tiptap/extensions";
import { NodeSelection } from "@tiptap/pm/state";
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
 * The idea editor's extensions: paragraphs, headings 1–3, bullet, numbered
 * and task lists, hard breaks, bold, italic, links (only for a failed
 * paste's fallback text), and mentions. Markdown typing shortcuts come from
 * the input rules; there is no toolbar. `paste` is used from Task 9 on.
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
    Placeholder.configure({ placeholder: IDEA_PLACEHOLDER }),
    PurlMention.configure({ suggestion: opts.suggestion }),
  ];
}
