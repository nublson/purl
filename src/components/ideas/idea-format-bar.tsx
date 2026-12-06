"use client";

import { Kbd } from "@/components/ui/kbd";
import { isApplePlatform } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AtSign, CheckSquare, Keyboard, Link2, List, Text } from "reicon-react";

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
 * Formatting, always shown: Heading, List, To-do, Mention and Link, each
 * labelled. With a pointer that hovers, a pill floating at the
 * bottom centre, each button's tooltip naming its shortcut (⌘ on Apple,
 * Ctrl elsewhere). On phones (`phone:`), the same pill, compact, over the
 * keyboard (`--bottom-inset`), icons only, ending with Hide keyboard while
 * the editor is focused (`idle`: not focused). A button pressed while idle
 * focuses the editor, raising a phone's keyboard.
 */
export function IdeaFormatBar({
  editor,
  onLink,
  idle,
}: {
  editor: Editor;
  onLink: () => void;
  /** The editor isn't focused: no Hide keyboard. */
  idle: boolean;
}) {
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
        "fixed z-40 flex w-max gap-1",
        "bottom-6 left-1/2 -translate-x-1/2 rounded-full border bg-popover p-1 shadow-md",
        // Phones: the same pill, icons only, 12px over the keyboard.
        "phone:bottom-[calc(var(--bottom-inset,0px)+12px)] phone:gap-0.5",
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
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-[scale,background-color,color] duration-150 ease-out-strong active:scale-[0.96] motion-reduce:active:scale-100 phone:size-10 phone:justify-center phone:px-0",
                active[key]
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground",
              )}
            >
              <Icon className="size-4 phone:size-5" aria-hidden />
              {/* Phones show the icon only; the name stays for screen readers. */}
              <span className="phone:sr-only">{label}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="phone:hidden">
            {label} <Kbd>{shortcut[apple ? 0 : 1]}</Kbd>
          </TooltipContent>
        </Tooltip>
      ))}
      {/* Phones: last, after a divider, a way to put the keyboard away
          (the editor loses focus; the bar stays, without this button). Always
          rendered: idle, its column closes to 0fr, so the pill narrows and
          the centred buttons glide instead of jumping (width instant and a
          fade only under reduced motion). The pill's gap moves inside (-ml
          here, the divider's margin), so a closed slot adds no space. */}
      <div
        aria-hidden={idle || undefined}
        inert={idle}
        data-idle={idle || undefined}
        className={cn(
          "group -ml-0.5 hidden transition-[grid-template-columns,opacity] duration-200 ease-out-strong motion-reduce:transition-opacity phone:grid",
          idle ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100",
        )}
      >
        <div className="flex min-w-0 items-center overflow-hidden">
          <span aria-hidden className="mr-0.5 ml-1 h-6 w-px shrink-0 bg-border" />
          <button
            type="button"
            aria-label="Hide keyboard"
            data-cy="idea-hide-keyboard"
            onClick={() => {
              editor.commands.blur();
              (document.activeElement as HTMLElement | null)?.blur();
            }}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-[scale] duration-150 ease-out-strong active:scale-[0.96] group-data-[idle]:scale-90 motion-reduce:active:scale-100 motion-reduce:group-data-[idle]:scale-100"
          >
            <Keyboard className="size-5" aria-hidden />
          </button>
        </div>
      </div>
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
