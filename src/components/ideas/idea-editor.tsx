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
import { takeHeldKeyboard } from "@/lib/keyboard-handoff";
import type { IdeaDoc, MentionLink } from "@/lib/ideas-shared";
import { cn } from "@/lib/utils";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";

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
 * Reading type: 17px on airy lines, paragraphs a line apart, headings with
 * room above, lists, task lists, links, mentions as underlined inline links
 * (icon kept, no pill) and the placeholder, scoped to the editor's own
 * element. The phone's format bar stays clear of the text's end.
 */
const EDITOR_CLASS = cn(
  // rem, not px: the text follows the reader's default font size.
  "min-h-48 text-[1.0625rem] leading-[1.75] text-foreground outline-hidden phone:pb-20",
  "[&_p]:min-h-[1.75em] [&_p+p]:mt-4",
  // Each block takes its direction from its own text (Arabic, Hebrew read
  // right to left), without a `dir` attribute in the document.
  "[&_:is(p,h1,h2,h3)]:[unicode-bidi:plaintext]",
  "[&_h1]:mt-10 [&_h1]:mb-3 [&_h1]:text-[1.75rem] [&_h1]:leading-[1.2] [&_h1]:font-semibold [&_h1]:tracking-[-0.025em] [&_h1]:text-balance",
  "[&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-[1.375rem] [&_h2]:leading-[1.25] [&_h2]:font-semibold [&_h2]:tracking-[-0.02em] [&_h2]:text-balance",
  "[&_h3]:mt-6 [&_h3]:mb-1 [&_h3]:text-lg [&_h3]:leading-snug [&_h3]:font-semibold [&_h3]:tracking-[-0.01em]",
  "[&>:first-child]:mt-0",
  "[&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-[2.25em]",
  "[&_li+li]:mt-1.5 [&_li]:marker:text-muted-foreground",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0.5",
  "[&_li[data-checked]]:flex [&_li[data-checked]]:items-start [&_li[data-checked]]:gap-2.5",
  "[&_li[data-checked]>label]:flex [&_li[data-checked]>label]:h-[1.75em] [&_li[data-checked]>label]:items-center [&_li[data-checked]>label]:select-none",
  "[&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1",
  // A done task is muted; an open one nested under it isn't.
  "[&_li[data-checked=true]>div]:text-muted-foreground [&_li[data-checked=false]>div]:text-foreground",
  "[&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:accent-foreground",
  "[&_a]:underline [&_a]:decoration-foreground/30 [&_a]:underline-offset-4",
  "[&_.is-empty]:before:pointer-events-none [&_.is-empty]:before:float-left [&_.is-empty]:before:h-0 [&_.is-empty]:before:text-muted-foreground/70 [&_.is-empty]:before:content-[attr(data-placeholder)]",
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
      if (typed) queueMicrotask(() => editor.commands.insertContent(typed));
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

  return (
    <>
      <EditorContent editor={editor} />
      <MentionPopup store={popup} />
      {/* The link field takes focus from the editor; the bar stays meanwhile. */}
      {editor && (focused || linkOpen) && (
        <IdeaFormatBar editor={editor} onLink={() => setLinkOpen(true)} />
      )}
      {editor && linkOpen && (
        <IdeaLinkField editor={editor} onClose={() => setLinkOpen(false)} />
      )}
    </>
  );
}
