"use client";

import { Kbd } from "@/components/ui/kbd";
import { isApplePlatform } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useIsPhone } from "@/hooks/use-is-phone";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AtSign, CheckSquare, Keyboard, Link2, List, Paperclip, Redo, Text, Undo } from "reicon-react";

type FormatAction = {
  key: "heading" | "list" | "task" | "mention" | "link" | "upload" | "undo" | "redo";
  label: string;
  /** Its shortcut as `[Apple, others]`; none for Upload. */
  shortcut: [string, string] | null;
  Icon: typeof Text;
  run: (editor: Editor, handlers: { onLink: () => void; onUpload: () => void }) => void;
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
    run: (_e, { onLink }) => onLink(),
  },
  {
    key: "upload",
    label: "Upload",
    shortcut: null,
    Icon: Paperclip,
    run: (_e, { onUpload }) => onUpload(),
  },
  {
    key: "undo",
    label: "Undo",
    shortcut: ["⌘Z", "Ctrl+Z"],
    Icon: Undo,
    run: (e) => e.chain().focus().undo().run(),
  },
  {
    key: "redo",
    label: "Redo",
    shortcut: ["⌘⇧Z", "Ctrl+Shift+Z"],
    Icon: Redo,
    run: (e) => e.chain().focus().redo().run(),
  },
];

/** The bar's groups: edit (scrolls when the bar doesn't fit), then history. */
const GROUP: Record<FormatAction["key"], "edit" | "history"> = {
  heading: "edit",
  list: "edit",
  task: "edit",
  mention: "edit",
  link: "edit",
  upload: "edit",
  undo: "history",
  redo: "history",
};

/** Icons only, named by `aria-label`, on every screen. */
const ICON_ONLY = new Set<FormatAction["key"]>(["undo", "redo"]);

/** Upload, Undo and Redo are actions, not states: icons only, never pressed. */
const ACTION_KEYS = new Set<FormatAction["key"]>(["mention", "upload", "undo", "redo"]);

/**
 * Keeps focus (and the phone's keyboard) in the editor when a format button
 * is pressed. Only the mousedown is prevented (a tap sends one too): WebKit
 * drops a tap's click when its pointerdown is prevented.
 */
const keepEditorFocus = {
  onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
};

/**
 * Formatting, always shown, in three groups split by hairlines: edit
 * (Heading, List, To-do, Mention, Link and Upload, each labelled), which
 * scrolls sideways when the bar doesn't fit the screen; history (Undo and
 * Redo, icons, dimmed when there's nothing to undo or redo); and, on phones
 * while the editor is focused, Hide keyboard. With a pointer that hovers, a pill floating at the
 * bottom centre, each button's tooltip naming its shortcut (⌘ on Apple,
 * Ctrl elsewhere). On phones (`phone:`), the same pill, compact, over the
 * keyboard (`--bottom-inset`), icons only, ending with Hide keyboard while
 * the editor is focused (`idle`: not focused). A button pressed while idle
 * focuses the editor, raising a phone's keyboard.
 */
export function IdeaFormatBar({
  editor,
  onLink,
  onUpload,
  idle,
}: {
  editor: Editor;
  onLink: () => void;
  /** Opens the file picker; no Upload button without it (uploads off). */
  onUpload?: () => void;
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
      upload: false,
      undo: false,
      redo: false,
    }),
  });
  const can = useEditorState({
    editor,
    selector: ({ editor }) => ({
      undo: editor.can().undo(),
      redo: editor.can().redo(),
    }),
  });
  const [apple] = useState(isApplePlatform);
  const barRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const fade = useScrollFade(editRef);
  const width = usePhoneBarWidth(barRef, editRef, slotRef, ACTIONS.length + (onUpload ? 1 : 0));

  const button = ({ key, label, shortcut, Icon, run }: FormatAction) => (
    <Tooltip key={key}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-pressed={ACTION_KEYS.has(key) ? undefined : active[key]}
          aria-keyshortcuts={
            key === "mention" || !shortcut ? undefined : ariaShortcut(shortcut[0])
          }
          aria-label={ICON_ONLY.has(key) ? label : undefined}
          disabled={(key === "undo" || key === "redo") && !can[key]}
          {...keepEditorFocus}
          onClick={() => run(editor, { onLink, onUpload: () => onUpload?.() })}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-[scale,background-color,color] duration-150 ease-out-strong active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40 motion-reduce:active:scale-100 phone:size-10 phone:justify-center phone:px-0",
            ICON_ONLY.has(key) && "w-8 justify-center px-0",
            active[key]
              ? "bg-secondary text-secondary-foreground"
              : "text-muted-foreground [@media(hover:hover)]:hover:bg-accent [@media(hover:hover)]:hover:text-foreground",
          )}
        >
          <Icon className="size-4 phone:size-5" aria-hidden />
          {/* Phones show the icon only; the name stays for screen readers.
              Undo and Redo are icons everywhere (named by aria-label). */}
          {!ICON_ONLY.has(key) && <span className="phone:sr-only">{label}</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="phone:hidden">
        {label} {shortcut && <Kbd>{shortcut[apple ? 0 : 1]}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Formatting"
      data-cy="idea-format-bar"
      style={width ? { width } : undefined}
      className={cn(
        // Never wider than the screen: when the three groups don't fit, the
        // edit group scrolls sideways and the other two stay in view. On
        // phones the width is fixed (`usePhoneBarWidth`), keyboard up or
        // down: the edit group takes Hide keyboard's room while it's away.
        "fixed z-40 flex w-max max-w-[calc(100vw-16px)] items-center",
        "bottom-6 left-1/2 -translate-x-1/2 rounded-full border bg-popover p-1 shadow-md",
        // No gray flash over a tapped button: each one presses (scale) itself.
        "[-webkit-tap-highlight-color:transparent]",
        // Phones: the same pill, icons only, 12px over the keyboard.
        "phone:bottom-[calc(var(--bottom-inset,0px)+12px)]",
      )}
    >
      {/* Edit: formatting, mentions, links and files. */}
      <div
        ref={editRef}
        data-cy="idea-format-edit"
        style={fade}
        className="flex min-w-0 flex-1 justify-between gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] phone:gap-0.5 [&::-webkit-scrollbar]:hidden"
      >
        {ACTIONS.filter(
          ({ key }) => GROUP[key] === "edit" && (key !== "upload" || onUpload),
        ).map(button)}
      </div>
      <Divider />
      {/* History: Undo and Redo. */}
      <div className="flex shrink-0 gap-1 phone:gap-0.5">
        {ACTIONS.filter(({ key }) => GROUP[key] === "history").map(button)}
      </div>
      {/* Phones: last, after a divider, a way to put the keyboard away
          (the editor loses focus; the bar stays, without this button). Idle,
          its column closes to 0fr and the edit group grows into the room
          (spare room spreads between its buttons), so the bar keeps its
          width; width instant and a fade only under reduced motion. */}
      <div
        ref={slotRef}
        aria-hidden={idle || undefined}
        inert={idle}
        data-idle={idle || undefined}
        className={cn(
          "group hidden shrink-0 transition-[grid-template-columns,opacity] duration-200 ease-out-strong motion-reduce:transition-opacity phone:grid",
          idle ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100",
        )}
      >
        <div className="flex min-w-0 items-center overflow-hidden">
          <Divider />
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

/**
 * The bar's width on a phone: its natural width with Hide keyboard shown
 * (the screen caps it, `max-w`), whether the keyboard is up or not. Measured
 * once the buttons are laid out (their sizes are fixed on phones), again
 * when the number of buttons changes. Undefined off phones: the bar sizes
 * to its content.
 */
function usePhoneBarWidth(
  bar: React.RefObject<HTMLDivElement | null>,
  edit: React.RefObject<HTMLDivElement | null>,
  slot: React.RefObject<HTMLDivElement | null>,
  buttons: number,
): number | undefined {
  const phone = useIsPhone();
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const [b, e, s] = [bar.current, edit.current, slot.current];
    if (!phone || !b || !e || !s) {
      setWidth(undefined);
      return;
    }
    // Everything but the edit group and the slot (padding, border, the
    // history group and its divider), then both at their full widths.
    // The edit group's buttons are summed, not its scrollWidth, which
    // counts the room spread between them once the width is set.
    const chrome = b.offsetWidth - e.clientWidth - s.offsetWidth;
    const items = Array.from(e.children) as HTMLElement[];
    const gap = parseFloat(getComputedStyle(e).columnGap) || 0;
    const content =
      items.reduce((sum, item) => sum + item.offsetWidth, 0) + gap * Math.max(0, items.length - 1);
    const inner = s.firstElementChild as HTMLElement | null;
    setWidth(chrome + content + (inner?.scrollWidth ?? 0));
  }, [phone, buttons, bar, edit, slot]);
  return width;
}

const FADE = "24px";

/**
 * A mask fading the edit group's edge where more buttons are scrolled out
 * of view (either side, or both), so a cut-off group reads as scrollable.
 * None while everything fits.
 */
function useScrollFade(ref: React.RefObject<HTMLDivElement | null>) {
  const [edges, setEdges] = useState({ start: false, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const start = el.scrollLeft > 1;
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    el.addEventListener("scroll", read, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, [ref]);
  if (!edges.start && !edges.end) return undefined;
  const mask = `linear-gradient(to right, ${edges.start ? "transparent" : "black"}, black ${FADE}, black calc(100% - ${FADE}), ${edges.end ? "transparent" : "black"})`;
  return { maskImage: mask, WebkitMaskImage: mask } as React.CSSProperties;
}

/** A hairline between the bar's groups. */
function Divider() {
  return <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border phone:h-6" />;
}

/** `aria-keyshortcuts` from the Apple label: ⌘⌥2 → Meta+Alt+2. */
function ariaShortcut(label: string): string {
  return label
    .replace("⌘", "Meta+")
    .replace("⌥", "Alt+")
    .replace("⇧", "Shift+");
}
