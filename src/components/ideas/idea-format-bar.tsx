"use client";

import { Kbd } from "@/components/ui/kbd";
import { isApplePlatform } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AtSign, CheckSquare, Link2, List, Text } from "reicon-react";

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
 * Formatting while the editor has focus: Heading, List, To-do, Mention and
 * Link, each labelled. With a pointer that hovers, a pill floating at the
 * bottom centre, each button's tooltip naming its shortcut (⌘ on Apple,
 * Ctrl elsewhere). On phones (`phone:`), a full-width bar over the keyboard
 * (`--bottom-inset`) that scrolls sideways when it doesn't fit.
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
  const [apple] = useState(isApplePlatform);

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      data-cy="idea-format-bar"
      className={cn(
        "fixed z-40 flex gap-1",
        "bottom-6 left-1/2 -translate-x-1/2 rounded-full border bg-popover p-1 shadow-md",
        "phone:inset-x-0 phone:bottom-[var(--bottom-inset,0px)] phone:translate-x-0 phone:overflow-x-auto phone:justify-between phone:gap-0 phone:rounded-none phone:border-x-0 phone:border-b-0 phone:px-1 phone:py-1.5 phone:shadow-none",
      )}
    >
      {ACTIONS.map(({ key, label, shortcut, Icon, run }) => (
        <Tooltip key={key}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-pressed={key === "mention" ? undefined : active[key]}
              aria-keyshortcuts={key === "mention" ? undefined : ariaShortcut(shortcut[0])}
              {...keepEditorFocus}
              onClick={() => run(editor, onLink)}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-[scale,background-color,color] duration-150 ease-out-strong active:scale-[0.96] motion-reduce:active:scale-100 phone:h-10 phone:gap-1 phone:px-2",
                active[key]
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="phone:hidden">
            {label} <Kbd>{shortcut[apple ? 0 : 1]}</Kbd>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** `aria-keyshortcuts` from the Apple label: ⌘⌥2 → Meta+Alt+2. */
function ariaShortcut(label: string): string {
  return label
    .replace("⌘", "Meta+")
    .replace("⌥", "Alt+")
    .replace("⇧", "Shift+");
}
