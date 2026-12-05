"use client";

import type { Editor } from "@tiptap/core";
import { useLayoutEffect, useRef, useState } from "react";
import { linkFromInput } from "@/lib/idea-editor-input";

/**
 * A small field under the selection: Enter links the selected text (or, with
 * nothing selected, inserts the URL as a link), an empty field removes the
 * link, Esc or a click away closes it. Focus goes back to the editor.
 * No entrance animation: ⌘K opens it, and keyboard actions don't animate.
 */
export function IdeaLinkField({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(
    () => (editor.getAttributes("link").href as string | undefined) ?? "",
  );
  const [invalid, setInvalid] = useState(false);
  // Under the selection, kept on screen; placed once, when it opens.
  const [at] = useState(() => {
    const { from, to } = editor.state.selection;
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    const width = 288;
    const left = Math.min(
      Math.max(8, (start.left + end.left) / 2 - width / 2),
      window.innerWidth - width - 8,
    );
    // Above the selection when below it would meet the phone's keyboard
    // (the visual viewport ends there) or the format bar.
    const height = 44;
    const visibleBottom = (window.visualViewport?.height ?? window.innerHeight) - 72;
    const top =
      end.bottom + 8 + height > visibleBottom ? start.top - 8 - height : end.bottom + 8;
    return { left, top: Math.max(8, top) };
  });

  useLayoutEffect(() => {
    inputRef.current?.focus();
  }, []);

  const close = () => {
    onClose();
    editor.commands.focus();
  };

  const submit = () => {
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      onClose();
      return;
    }
    const href = linkFromInput(value);
    if (!href) {
      setInvalid(true);
      return;
    }
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
    onClose();
  };

  return (
    <div
      className="fixed z-50 w-72 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
      style={{ left: at.left, top: at.top }}
    >
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setInvalid(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
        }}
        onBlur={onClose}
        placeholder="Paste or type a link"
        aria-label="Link"
        aria-invalid={invalid || undefined}
        className="h-8 w-full rounded-md bg-transparent px-2 text-base outline-hidden placeholder:text-muted-foreground md:text-sm"
      />
      {invalid && (
        <p role="alert" className="px-2 pb-1 text-xs text-destructive">
          Only http and https links
        </p>
      )}
    </div>
  );
}
