"use client";

import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { hasUploadingMedia, insertIdeaFiles } from "@/components/ideas/idea-media";
import { UPLOAD_MIME_TYPES } from "@/lib/uploads/mime";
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
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { NodeSelection } from "@tiptap/pm/state";
import { BlockGrip } from "@/components/ideas/block-grip";
import { startBlockDrag } from "@/components/ideas/idea-block-drop";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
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
  /**
   * Backspace at the text's start, ArrowUp on its first line: to the title.
   * Read once, when the editor is made: pass a stable callback.
   */
  onExitUp?: () => void;
  /** The title has focus: the format bar keeps Hide keyboard. */
  titleFocused?: boolean;
};

/** What the page may do with the editor from outside. */
export type IdeaEditorHandle = {
  /** Chips still waiting on a link save, or files still uploading into the text. */
  hasPendingChips(): boolean;
  /** Replace the document without an `onChange` (the server's newer copy). */
  setContent(doc: IdeaDoc): void;
  /** Put the caret at the text's start (from the title). */
  focusStart(): void;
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
  // Media blocks: an image at its own size, within the column's width and
  // 70% of the screen's height (a tall screenshot doesn't fill the page),
  // audio and video the column's width, YouTube at 16:9. A selected one
  // (clicked, or dragged by the handle) is ringed; one still uploading is
  // dimmed. An image that can't load is a muted box saying so.
  "[&_[data-idea-image]]:my-3",
  // A landed upload eases from dimmed to full (the node view keeps its
  // element, so the change transitions).
  "[&_[data-idea-image]>img]:block [&_[data-idea-image]>img]:h-auto [&_[data-idea-image]>img]:max-h-[70vh] [&_[data-idea-image]>img]:w-auto [&_[data-idea-image]>img]:max-w-full [&_[data-idea-image]>img]:rounded-lg [&_[data-idea-image]>img]:transition-opacity [&_[data-idea-image]>img]:duration-200 [&_[data-idea-image]>img]:ease-out-strong",
  "[&_[data-image-fallback]]:hidden [&_[data-broken]>img]:hidden",
  "[&_[data-broken]]:w-full [&_[data-broken]_[data-image-fallback]]:flex [&_[data-image-fallback]]:h-24 [&_[data-image-fallback]]:items-center [&_[data-image-fallback]]:justify-center [&_[data-image-fallback]]:rounded-lg [&_[data-image-fallback]]:bg-muted [&_[data-image-fallback]]:text-sm [&_[data-image-fallback]]:text-muted-foreground",
  "[&_video]:my-3 [&_video]:block [&_video]:aspect-video [&_video]:max-h-[70vh] [&_video]:w-full [&_video]:rounded-lg [&_video]:bg-muted",
  "[&_audio]:my-3 [&_audio]:block [&_audio]:w-full",
  // With a mouse, YouTube's frame would take every pointer event, so the
  // block couldn't be hovered (no drag handle) or selected: a first click
  // selects it, and the selected frame plays. Touch has no drag handle, so a
  // tap plays at once.
  "[&_[data-youtube-video]]:my-3 pointer-fine:[&_[data-youtube-video]]:cursor-pointer pointer-fine:[&_[data-youtube-video]_iframe]:pointer-events-none pointer-fine:[&_.ProseMirror-selectednode[data-youtube-video]_iframe]:pointer-events-auto [&_[data-youtube-video]_iframe]:aspect-video [&_[data-youtube-video]_iframe]:h-auto [&_[data-youtube-video]_iframe]:w-full [&_[data-youtube-video]_iframe]:rounded-lg",
  "[&_:is(.ProseMirror-selectednode[data-idea-image]_:is(img,[data-image-fallback]),.ProseMirror-selectednode:is(video,audio,[data-youtube-video]))]:outline-2 [&_:is(.ProseMirror-selectednode[data-idea-image]_:is(img,[data-image-fallback]),.ProseMirror-selectednode:is(video,audio,[data-youtube-video]))]:outline-offset-2 [&_:is(.ProseMirror-selectednode[data-idea-image]_:is(img,[data-image-fallback]),.ProseMirror-selectednode:is(video,audio,[data-youtube-video]))]:outline-ring",
  "[&_[data-uploading]]:opacity-60",
  // A text block or list item its grip selected: tinted, as typing now
  // replaces it.
  "[&_:is(p,h1,h2,h3,li).ProseMirror-selectednode]:rounded-sm [&_:is(p,h1,h2,h3,li).ProseMirror-selectednode]:bg-accent",
  // The block being dragged by its handle.
  "[&_[data-block-dragging]]:opacity-40",
  "[&_.is-empty]:before:pointer-events-none [&_.is-empty]:before:float-left [&_.is-empty]:before:h-0 [&_.is-empty]:before:text-muted-foreground [&_.is-empty]:before:content-[attr(data-placeholder)]",
  // An empty line in a list says what it is (see `ideaPlaceholder`).
  "[&_li:not([data-checked])>p.is-empty]:before:content-['List_item'] [&_li[data-checked]>div>p.is-empty]:before:content-['To-do']",
);

/**
 * Dims the block being dragged (`data-block-dragging`: the extension sets
 * its own `data-dragging` on the handle) until the drag ends or drops;
 * `on` false clears it.
 */
function markDragging(editor: Editor, pos: number | null, on: boolean) {
  editor.view.dom
    .querySelectorAll("[data-block-dragging]")
    .forEach((el) => el.removeAttribute("data-block-dragging"));
  if (!on || pos === null || pos < 0) return;
  const dom = editor.view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return;
  dom.setAttribute("data-block-dragging", "");
  const off = () => {
    dom.removeAttribute("data-block-dragging");
    document.removeEventListener("drop", off);
    document.removeEventListener("dragend", off);
  };
  document.addEventListener("drop", off);
  document.addEventListener("dragend", off);
}

/** The file picker's types: what an idea's text can hold. */
const ACCEPT = UPLOAD_MIME_TYPES.join(",");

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
  onExitUp,
  titleFocused = false,
}: IdeaEditorProps) {
  const { user, uploadsEnabled } = useCurrentUser();
  const [popup] = useState(createMentionPopupStore);
  const [linkOpen, setLinkOpen] = useState(false);
  /** The block the drag handle is beside (-1: none). */
  const handlePos = useRef(-1);
  const gripRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      // Read once, like the other options: the page passes a stable callback.
      onExitUp: () => onExitUp?.(),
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
        ((pendingChipsKey.getState(editor.state)?.size ?? 0) > 0 ||
          hasUploadingMedia(editor.state.doc)),
      setContent: (doc) => {
        if (editor.isDestroyed) return;
        editor.commands.setContent(editorContent(doc), { emitUpdate: false });
      },
      focusStart: () => {
        if (!editor.isDestroyed) editor.commands.focus("start");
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
      {/* A grip beside the block under the pointer: drag it to move the
          block, click it to select the block. Single list items and to-dos
          get their own (`nested`); near a list's left edge it takes the
          whole list. Pointers that hover only (touch moves text by
          selecting). */}
      {editor && (
        <DragHandle
          editor={editor}
          nested={{ edgeDetection: "left" }}
          onNodeChange={({ node, pos }) => {
            handlePos.current = pos;
            // A bullet or number sits outside its item's box: the grip
            // goes left of it, not on it.
            gripRef.current?.toggleAttribute(
              "data-list-item",
              node?.type.name === "listItem",
            );
          }}
          onElementDragStart={() => {
            startBlockDrag(editor.view);
            markDragging(editor, handlePos.current, true);
          }}
          onElementDragEnd={() => markDragging(editor, null, false)}
          // The extension hides it with `visibility`: it fades instead.
          className="transition-[opacity,visibility] duration-150 ease-out-strong pointer-coarse:hidden motion-reduce:transition-none [&[style*='visibility:_hidden']]:opacity-0"
        >
          <div
            ref={gripRef}
            aria-hidden
            data-cy="idea-drag-handle"
            onClick={() => {
              const pos = handlePos.current;
              if (pos < 0 || !editor.state.doc.nodeAt(pos)) return;
              editor.view.dispatch(
                editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)),
              );
              editor.view.focus();
            }}
            className="mr-1.5 flex h-7 data-list-item:mr-[30px] w-5 cursor-grab items-center justify-center rounded-sm text-muted-foreground/70 transition-colors duration-150 ease-out-strong hover:bg-accent hover:text-foreground active:cursor-grabbing"
          >
            <BlockGrip />
          </div>
        </DragHandle>
      )}
      <MentionPopup store={popup} />
      {/* Always there; `idle` while the editor isn't focused (the link
          field, which takes focus from it, doesn't count). */}
      {editor && (
        <IdeaFormatBar
          editor={editor}
          onLink={() => setLinkOpen(true)}
          onUpload={uploadsEnabled ? () => fileInputRef.current?.click() : undefined}
          idle={!focused && !linkOpen && !titleFocused}
        />
      )}
      {/* The format bar's Upload: picked files go in at the caret, like a
          paste (`insertIdeaFiles`). */}
      {editor && uploadsEnabled && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          data-cy="idea-file-input"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (files.length === 0) return;
            editor.commands.focus();
            insertIdeaFiles(editor, files, { userId: user?.id ?? "", uploadsEnabled });
          }}
        />
      )}
      {editor && linkOpen && (
        <IdeaLinkField editor={editor} onClose={() => setLinkOpen(false)} />
      )}
    </>
  );
}
