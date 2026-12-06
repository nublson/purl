"use client";

import { takeHeldKeyboard } from "@/lib/keyboard-handoff";
import { MAX_IDEA_TITLE_LENGTH } from "@/lib/limits";
import { cn } from "@/lib/utils";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";

/** The title's room before it's drawn (the page's placeholder, the skeleton). */
export const IDEA_TITLE_ROOM = "mb-4 min-h-8";

/** One line of text: line breaks (typed, pasted) become spaces, cut to the limit. */
function oneLine(value: string): string {
  return value.replace(/\s*[\r\n]+\s*/g, " ").slice(0, MAX_IDEA_TITLE_LENGTH);
}

export type IdeaTitleFieldProps = {
  value: string;
  onChange(value: string): void;
  /** Enter, or ArrowDown at the end: the caret goes to the text's start. */
  onExit(): void;
  /** Focus it once it mounts (a new idea starts here). */
  autofocus: boolean;
  onFocusChange?(focused: boolean): void;
};

/**
 * An idea's title, above its text: plain text, one logical line that wraps,
 * "New idea" as its placeholder. Line breaks never go in (Enter moves to
 * the text, a pasted line break becomes a space), and it's cut at
 * `MAX_IDEA_TITLE_LENGTH`. On a new idea it takes the keyboard a tap on
 * New idea held up (`takeHeldKeyboard`).
 */
export const IdeaTitleField = forwardRef<HTMLTextAreaElement, IdeaTitleFieldProps>(
  function IdeaTitleField({ value, onChange, onExit, autofocus, onFocusChange }, ref) {
    const inner = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => inner.current as HTMLTextAreaElement);

    // Grows with its text: `field-sizing: content` where it's supported,
    // else its scroll height.
    useLayoutEffect(() => {
      const el = inner.current;
      if (!el || CSS.supports("field-sizing", "content")) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }, [value]);

    useEffect(() => {
      const el = inner.current;
      if (!autofocus || !el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      // Once, on mount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <textarea
        ref={inner}
        rows={1}
        value={value}
        placeholder="New idea"
        aria-label="Title"
        maxLength={MAX_IDEA_TITLE_LENGTH}
        dir="auto"
        enterKeyHint="next"
        onChange={(event) => onChange(oneLine(event.target.value))}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text/plain");
          if (!text) return;
          event.preventDefault();
          const el = event.currentTarget;
          const next = oneLine(
            el.value.slice(0, el.selectionStart) + oneLine(text) + el.value.slice(el.selectionEnd),
          );
          const caret = Math.min(el.selectionStart + oneLine(text).length, next.length);
          onChange(next);
          requestAnimationFrame(() => el.setSelectionRange(caret, caret));
        }}
        onKeyDown={(event) => {
          const el = event.currentTarget;
          const atEnd =
            el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
          if (
            (event.key === "Enter" && !event.nativeEvent.isComposing) ||
            (event.key === "ArrowDown" && atEnd)
          ) {
            event.preventDefault();
            onExit();
          }
        }}
        onFocus={() => {
          const typed = takeHeldKeyboard();
          if (typed) onChange(oneLine(value + typed));
          onFocusChange?.(true);
        }}
        onBlur={() => onFocusChange?.(false)}
        className={cn(
          IDEA_TITLE_ROOM,
          "block w-full resize-none overflow-hidden bg-transparent p-0 text-2xl leading-8 font-semibold tracking-tight text-foreground outline-hidden [field-sizing:content] placeholder:text-muted-foreground/60",
        )}
      />
    );
  },
);
