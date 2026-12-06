"use client";

import { ideaExtensions } from "@/components/ideas/idea-extensions";
import {
  createMentionPopupStore,
  MentionPopup,
  mentionSuggestion,
} from "@/components/ideas/mention-popup";
import { useCurrentUser } from "@/hooks/use-current-user";
import { primeMentionLinks } from "@/lib/idea-mention-link-cache";
import { pendingChipsKey } from "@/lib/idea-pending-chips";
import { IdeaFormatBar } from "@/components/ideas/idea-format-bar";
import { IdeaLinkField } from "@/components/ideas/idea-link-field";
import { IDEA_SCROLL_MARGIN } from "@/lib/idea-editor-input";
import { isOverlayOpen } from "@/lib/keyboard";
import { takeHeldKeyboard } from "@/lib/keyboard-handoff";
import type { IdeaDoc, MentionLink } from "@/lib/ideas-shared";
import { cn } from "@/lib/utils";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";

/** Presses that aren't the page's background: the text, and every control. */
const PRESS_IGNORES =
  'a, button, input, textarea, select, label, summary, [role], [contenteditable], [tabindex], [data-radix-popper-content-wrapper]';

export type IdeaEditorProps = {
  /** The document to start from (the saved idea, or this device's draft). */
  initialContent: IdeaDoc;
  /** The links the idea mentions, as the server resolved them. */
  links: MentionLink[];
  /** Every edit, as `editor.getJSON()`. */
  onChange: (doc: IdeaDoc) => void;
  /** Focus the end of the text once the editor mounts. */
  autofocus: boolean;
  /** The editor's handle once it exists, and null when it goes. */
  onReady?: (handle: IdeaEditorHandle | null) => void;
};

/** What the page may do with the editor from outside. */
export type IdeaEditorHandle = {
  /** Chips still waiting on a link save or an upload (tracked by the paste plugin). */
  hasPendingChips(): boolean;
  /** Replace the document without an `onChange` (the server's newer copy). */
  setContent(doc: IdeaDoc): void;
};

/**
 * Body, headings, lists, task lists (a done one struck through), links and
 * the placeholder, scoped to the editor's own element. The format bar
 * floats over the bottom, so the text's end stays clear of it.
 */
const EDITOR_CLASS = cn(
  "min-h-40 text-base leading-7 text-foreground outline-hidden pb-20",
  "[&_p]:min-h-7 [&_p+p]:mt-2",
  // Each block takes its direction from its own text (Arabic, Hebrew read
  // right to left), without a `dir` attribute in the document.
  "[&_:is(p,h1,h2,h3)]:[unicode-bidi:plaintext]",
  "[&_h1]:mt-6 [&_h1]:mb-2 [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold [&_h1]:tracking-[-0.02em] [&_h1]:text-balance",
  "[&_h2]:mt-5 [&_h2]:mb-1.5 [&_h2]:text-xl [&_h2]:leading-tight [&_h2]:font-semibold [&_h2]:tracking-[-0.015em] [&_h2]:text-balance",
  "[&_h3]:mt-4 [&_h3]:mb-1 [&_h3]:text-lg [&_h3]:leading-snug [&_h3]:font-semibold [&_h3]:tracking-[-0.01em]",
  "[&>:first-child]:mt-0",
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-[2.25em]",
  // Items apart: a chip fills its line's height, so chips on items one
  // under the other touched.
  "[&_li+li]:mt-1",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0.5",
  "[&_li[data-checked]]:flex [&_li[data-checked]]:items-start [&_li[data-checked]]:gap-2",
  "[&_li[data-checked]>label]:flex [&_li[data-checked]>label]:h-7 [&_li[data-checked]>label]:items-center [&_li[data-checked]>label]:select-none",
  "[&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1",
  // A done task is muted and struck through; an open one nested under it isn't.
  "[&_li[data-checked=true]>div>p]:text-muted-foreground [&_li[data-checked=true]>div>p]:line-through",
  "[&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:accent-foreground",
  "[&_a]:cursor-pointer [&_a]:underline [&_a]:underline-offset-2",
  "[&_.is-empty]:before:pointer-events-none [&_.is-empty]:before:float-left [&_.is-empty]:before:h-0 [&_.is-empty]:before:text-muted-foreground [&_.is-empty]:before:content-[attr(data-placeholder)]",
  // An empty line in a list says what it is (see `ideaPlaceholder`).
  "[&_li:not([data-checked])>p.is-empty]:before:content-['List_item'] [&_li[data-checked]>div>p.is-empty]:before:content-['To-do']",
);

/** Tiptap needs at least one block: an empty document is one empty paragraph. */
function editorContent(doc: IdeaDoc): IdeaDoc {
  return doc.content?.length ? doc : { type: "doc", content: [{ type: "paragraph" }] };
}

/**
 * The idea editor: plain writing with Markdown typing shortcuts, keyboard
 * shortcuts (⌘K links the selection), `@` to mention a link or folder, and
 * `IdeaFormatBar` while it has focus. Calls `onChange` with the
 * whole document on every edit. Load it through `IdeaEditorLazy`.
 */
export default function IdeaEditor({
  initialContent,
  links,
  onChange,
  autofocus,
  onReady,
}: IdeaEditorProps) {
  const { user, uploadsEnabled } = useCurrentUser();
  const [popup] = useState(createMentionPopupStore);
  const [linkOpen, setLinkOpen] = useState(false);

  // The idea's links are in the chips' cache before the first chip draws.
  useState(() => primeMentionLinks(links, { silent: true }));
  useEffect(() => primeMentionLinks(links), [links]);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // Stable options: the editor is made once and never re-configured.
  const [options] = useState(() => ({
    extensions: ideaExtensions({
      suggestion: mentionSuggestion(popup),
      paste: { userId: user?.id ?? "", uploadsEnabled },
      onLinkRequest: () => setLinkOpen(true),
    }),
    content: editorContent(initialContent),
    editorProps: {
      attributes: {
        class: EDITOR_CLASS,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Idea",
      },
      // The caret stays clear of the header and the phone's format bar.
      scrollMargin: IDEA_SCROLL_MARGIN,
      scrollThreshold: IDEA_SCROLL_MARGIN,
    },
  }));

  const editor = useEditor({
    ...options,
    immediatelyRender: false,
    autofocus: autofocus ? "end" : false,
    onUpdate: ({ editor }) => onChangeRef.current(editor.getJSON() as IdeaDoc),
    // A tap on New idea held the phone's keyboard up with a hidden field
    // (`holdKeyboard`): focus is here now, so let it go, keeping anything
    // typed into it meanwhile.
    onFocus: ({ editor }) => {
      const typed = takeHeldKeyboard();
      // A text node: a string would be read as HTML.
      if (typed) {
        queueMicrotask(() => editor.commands.insertContent({ type: "text", text: typed }));
      }
    },
  });

  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });
  useEffect(() => {
    if (!editor) return;
    onReadyRef.current?.({
      hasPendingChips: () =>
        !editor.isDestroyed &&
        (pendingChipsKey.getState(editor.state)?.size ?? 0) > 0,
      setContent: (doc) => {
        if (editor.isDestroyed) return;
        editor.commands.setContent(editorContent(doc), { emitUpdate: false });
      },
    });
    return () => onReadyRef.current?.(null);
  }, [editor]);

  const focused = useEditorState({
    editor,
    selector: ({ editor }) => editor?.isFocused ?? false,
  });

  // A press anywhere on the page outside the text and its controls puts the
  // caret at the end, so the whole screen is the writing surface. Synchronous
  // in the click, so a phone's keyboard comes up.
  useEffect(() => {
    if (!editor || linkOpen) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (
        event.defaultPrevented ||
        editor.isDestroyed ||
        editor.isFocused ||
        !target ||
        target.closest(PRESS_IGNORES) ||
        isOverlayOpen()
      ) {
        return;
      }
      editor.commands.focus("end");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [editor, linkOpen]);

  return (
    <>
      <EditorContent editor={editor} />
      <MentionPopup store={popup} />
      {/* With a pointer that hovers, the bar shows while writing (the link
          field takes focus from the editor; the bar stays meanwhile). On
          phones it's always there (`idle` while the editor isn't focused). */}
      {editor && (
        <IdeaFormatBar
          editor={editor}
          onLink={() => setLinkOpen(true)}
          idle={!focused && !linkOpen}
        />
      )}
      {editor && linkOpen && (
        <IdeaLinkField editor={editor} onClose={() => setLinkOpen(false)} />
      )}
    </>
  );
}
