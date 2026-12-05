"use client";

import { Kbd } from "@/components/ui/kbd";
import { isApplePlatform } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useState } from "react";
import { AtSign, CheckSquare, Link2, List, Text, X } from "reicon-react";

type FormatAction = {
  key: "heading" | "list" | "task" | "mention" | "link";
  label: string;
  /** Its shortcut as `[Apple, others]`. */
  shortcut: [string, string];
  Icon: typeof Text;
  run: (editor: Editor, onLink: () => void) => void;
};

const ACTIONS: FormatAction[] = [
  {
    key: "heading",
    label: "Heading",
    shortcut: ["⌘⌥2", "Ctrl+Alt+2"],
    Icon: Text,
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    key: "list",
    label: "List",
    shortcut: ["⌘⇧8", "Ctrl+Shift+8"],
    Icon: List,
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    key: "task",
    label: "To-do",
    shortcut: ["⌘⇧9", "Ctrl+Shift+9"],
    Icon: CheckSquare,
    run: (e) => e.chain().focus().toggleTaskList().run(),
  },
  {
    key: "mention",
    label: "Mention",
    shortcut: ["@", "@"],
    Icon: AtSign,
    // A space first when it would touch a word: the suggestion needs one.
    run: (e) => {
      const { $from } = e.state.selection;
      const before = $from.parent.textBetween(0, $from.parentOffset);
      e.chain().focus().insertContent(before && !/\s$/.test(before) ? " @" : "@").run();
    },
  },
  {
    key: "link",
    label: "Link",
    shortcut: ["⌘K", "Ctrl+K"],
    Icon: Link2,
    run: (_e, onLink) => onLink(),
  },
];

/**
 * Keeps focus (and the phone's keyboard) in the editor when a format button
 * is pressed. Only the mousedown is prevented (a tap sends one too): WebKit
 * drops a tap's click when its pointerdown is prevented.
 */
const keepEditorFocus = {
  onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
};

/**
 * Formatting while the editor has focus. On phones (`phone:`): an "Aa"
 * button over the keyboard's top-right corner that opens a row of five
 * buttons (Heading, List, To-do, Mention, Link). With a pointer that hovers:
 * the same five as a quiet list of their shortcuts under the text.
 */
export function IdeaFormatBar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading: editor.isActive("heading"),
      list: editor.isActive("bulletList"),
      task: editor.isActive("taskList"),
      mention: false,
      link: editor.isActive("link"),
    }),
  });
  const [open, setOpen] = useState(false);
  const [apple] = useState(isApplePlatform);

  return (
    <>
      <div
        role="toolbar"
        aria-label="Formatting"
        data-cy="idea-format-bar"
        className="fixed right-3 z-40 hidden items-center gap-1 phone:flex"
        style={{ bottom: "calc(var(--bottom-inset, 0px) + 12px)" }}
      >
        {/* Always mounted: a transition (not keyframes) retargets when the
            Aa is tapped again mid-way, and plays the close too. Grows from
            the Aa's side; reduced motion keeps only the fade. */}
        <div
          inert={!open}
          aria-hidden={!open || undefined}
          className={cn(
            "flex origin-right items-center gap-0.5 rounded-full border bg-popover p-1 shadow-md transition-[opacity,scale] duration-150 ease-out-strong",
            open ? "opacity-100 scale-100" : "pointer-events-none opacity-0 scale-95 motion-reduce:scale-100",
          )}
        >
            {ACTIONS.map(({ key, label, Icon, run }) => (
              <button
                key={key}
                type="button"
                aria-label={label}
                aria-pressed={key === "mention" ? undefined : active[key]}
                {...keepEditorFocus}
                onClick={() => run(editor, onLink)}
                className={cn(
                  "flex size-10 items-center justify-center rounded-full transition-[scale] duration-150 ease-out-strong active:scale-[0.94] motion-reduce:active:scale-100",
                  active[key] ? "bg-secondary text-secondary-foreground" : "text-muted-foreground",
                )}
              >
                <Icon className="size-5" />
              </button>
            ))}
        </div>
        <button
          type="button"
          aria-label={open ? "Close formatting" : "Formatting"}
          aria-expanded={open}
          {...keepEditorFocus}
          onClick={() => setOpen((o) => !o)}
          className="flex size-11 items-center justify-center rounded-full bg-foreground text-[0.9375rem] font-semibold text-background shadow-md transition-[scale] duration-150 ease-out-strong active:scale-[0.94] motion-reduce:active:scale-100"
        >
          {open ? <X className="size-5" /> : <span aria-hidden>Aa</span>}
        </button>
      </div>
      <p
        data-cy="idea-shortcuts"
        className="mt-6 hidden flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground [@media(hover:hover)]:flex"
      >
        {ACTIONS.map(({ key, label, shortcut }) => (
          <span key={key}>
            <Kbd>{shortcut[apple ? 0 : 1]}</Kbd> {label}
          </span>
        ))}
      </p>
    </>
  );
}
