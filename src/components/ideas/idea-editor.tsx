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
import { takeHeldKeyboard } from "@/lib/keyboard-handoff";
import type { IdeaDoc, MentionLink } from "@/lib/ideas-shared";
import { cn } from "@/lib/utils";
import { EditorContent, useEditor } from "@tiptap/react";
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
 * Body, headings (the `typography.tsx` h3 / h4 sizes, then a semibold
 * 18px), lists, task lists, links and the placeholder, scoped to the
 * editor's own element.
 */
const EDITOR_CLASS = cn(
  "min-h-40 text-base leading-7 text-foreground outline-hidden",
  "[&_p]:min-h-7",
  "[&_h1]:mt-6 [&_h1]:mb-2 [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold [&_h1]:tracking-[-0.02em] [&_h1]:text-balance",
  "[&_h2]:mt-5 [&_h2]:mb-1.5 [&_h2]:text-xl [&_h2]:leading-tight [&_h2]:font-semibold [&_h2]:tracking-[-0.015em] [&_h2]:text-balance",
  "[&_h3]:mt-4 [&_h3]:mb-1 [&_h3]:text-lg [&_h3]:leading-snug [&_h3]:font-semibold [&_h3]:tracking-[-0.01em]",
  "[&>:first-child]:mt-0",
  "[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-6",
  // Items apart: a chip fills its line's height, so chips on items one
  // under the other touched.
  "[&_li+li]:mt-1.5",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0.5",
  "[&_li[data-checked]]:flex [&_li[data-checked]]:items-start [&_li[data-checked]]:gap-2",
  "[&_li[data-checked]>label]:flex [&_li[data-checked]>label]:h-7 [&_li[data-checked]>label]:items-center [&_li[data-checked]>label]:select-none",
  "[&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1",
  "[&_li[data-checked=true]>div]:text-muted-foreground",
  "[&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:accent-foreground",
  "[&_a]:underline [&_a]:underline-offset-2",
  "[&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]",
);

/** Tiptap needs at least one block: an empty document is one empty paragraph. */
function editorContent(doc: IdeaDoc): IdeaDoc {
  return doc.content?.length ? doc : { type: "doc", content: [{ type: "paragraph" }] };
}

/**
 * The idea editor: plain writing with Markdown typing shortcuts, no
 * toolbar, and `@` to mention a link or folder. Calls `onChange` with the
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
    }),
    content: editorContent(initialContent),
    editorProps: {
      attributes: {
        class: EDITOR_CLASS,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Idea",
      },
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

  return (
    <>
      <EditorContent editor={editor} />
      <MentionPopup store={popup} />
    </>
  );
}
