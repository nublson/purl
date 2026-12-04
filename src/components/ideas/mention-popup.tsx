"use client";

import { ChipFavicon } from "@/components/ideas/mention-chip";
import { Spinner } from "@/components/ui/spinner";
import { useFolders } from "@/hooks/use-folders";
import { primeMentionLinks } from "@/lib/idea-mention-link-cache";
import {
  MENTION_MAX_LINKS,
  mentionAttrsFor,
  rankMentionResults,
  toMentionLink,
  type MentionResult,
} from "@/lib/idea-mentions";
import { MENTION_NODE, type MentionAttrs, type MentionLink } from "@/lib/ideas-shared";
import { cn } from "@/lib/utils";
import type { Editor } from "@tiptap/core";
import type { SuggestionOptions } from "@tiptap/suggestion";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

/** Wait after the last keystroke before searching links. */
export const MENTION_SEARCH_DEBOUNCE_MS = 150;
/** Gap between the caret line and the popup, and from the visible edges. */
const GAP = 4;
const EDGE = 8;

export type MentionPopupState = {
  editor: Editor;
  query: string;
  clientRect: (() => DOMRect | null) | null;
  command: (attrs: MentionAttrs) => void;
};

type KeyHandler = (event: KeyboardEvent) => boolean;

/**
 * The `@` popup's state, outside React: the suggestion plugin writes it
 * (open, query, caret, close) and `MentionPopup` reads it. Keys the plugin
 * sees while it's open go to the handler the popup registers.
 */
export type MentionPopupStore = {
  get: () => MentionPopupState | null;
  subscribe: (listener: () => void) => () => void;
  set: (state: MentionPopupState | null) => void;
  setKeyHandler: (handler: KeyHandler | null) => void;
  handleKey: (event: KeyboardEvent) => boolean;
};

export function createMentionPopupStore(): MentionPopupStore {
  let state: MentionPopupState | null = null;
  let keyHandler: KeyHandler | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (next) => {
      state = next;
      for (const listener of listeners) listener();
    },
    setKeyHandler: (handler) => {
      keyHandler = handler;
    },
    handleKey: (event) => keyHandler?.(event) ?? false,
  };
}

/**
 * The `@` trigger's suggestion options: the plugin finds the query and the
 * caret, the popup (React) lists and picks. Choosing inserts the chip and a
 * space (an existing space after the query is reused).
 */
export function mentionSuggestion(
  store: MentionPopupStore,
): Omit<SuggestionOptions<unknown, MentionAttrs>, "editor"> {
  return {
    char: "@",
    command: ({ editor, range, props }) => {
      const nodeAfter = editor.view.state.selection.$to.nodeAfter;
      const to = nodeAfter?.text?.startsWith(" ") ? range.to + 1 : range.to;
      editor
        .chain()
        .focus()
        .insertContentAt({ from: range.from, to }, [
          { type: MENTION_NODE, attrs: props },
          { type: "text", text: " " },
        ])
        .run();
    },
    render: () => ({
      onStart: (props) =>
        store.set({
          editor: props.editor,
          query: props.query,
          clientRect: props.clientRect ?? null,
          command: props.command,
        }),
      onUpdate: (props) =>
        store.set({
          editor: props.editor,
          query: props.query,
          clientRect: props.clientRect ?? null,
          command: props.command,
        }),
      onExit: () => store.set(null),
      // Escape: the plugin closes the popup itself.
      onKeyDown: ({ event }) =>
        event.key === "Escape" ? true : store.handleKey(event),
    }),
  };
}

/** The open `@` popup, portaled to `<body>` at the caret. */
export function MentionPopup({ store }: { store: MentionPopupStore }) {
  const state = useSyncExternalStore(store.subscribe, store.get, () => null);
  if (!state) return null;
  return createPortal(<MentionPanel state={state} store={store} />, document.body);
}

type LinkAnswer = { query: string; links: MentionLink[] };

function MentionPanel({
  state,
  store,
}: {
  state: MentionPopupState;
  store: MentionPopupStore;
}) {
  const { query, editor, clientRect, command } = state;
  const { folders } = useFolders();
  const [answer, setAnswer] = useState<LinkAnswer | null>(null);
  const [active, setActive] = useState({ query, index: 0 });
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  // Links: the search endpoint (5 recent ones for an empty query), 150ms
  // after the last keystroke; a newer query aborts the older request. The
  // last answer stays listed until the next one lands.
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        q: query.trim(),
        limit: String(MENTION_MAX_LINKS),
      });
      fetch(`/api/links/search?${params}`, {
        signal: controller.signal,
        credentials: "same-origin",
      })
        .then((res) => (res.ok ? res.json() : { links: [] }))
        .then((body: { links?: unknown[] }) => {
          const links = (body.links ?? [])
            .map(toMentionLink)
            .filter((link): link is MentionLink => link !== null);
          setAnswer({ query, links });
        })
        .catch((error: unknown) => {
          if ((error as Error)?.name === "AbortError") return;
          setAnswer({ query, links: [] });
        });
    }, MENTION_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const results = rankMentionResults(query, folders, answer?.links ?? []);
  const loading = answer?.query !== query;
  const index =
    active.query === query
      ? Math.min(active.index, Math.max(results.length - 1, 0))
      : 0;

  const choose = (result: MentionResult) => {
    if (result.kind === "link") primeMentionLinks([result.link]);
    command(mentionAttrsFor(result));
  };

  // Keys while open: ↑ / ↓ move (wrapping), Enter picks; Esc is the
  // plugin's. With nothing listed, every key stays the editor's.
  useEffect(() => {
    store.setKeyHandler((event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (results.length === 0) return false;
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive({
          query,
          index: (index + step + results.length) % results.length,
        });
        return true;
      }
      if (event.key === "Enter") {
        const result = results[index];
        if (!result) return false;
        choose(result);
        return true;
      }
      return false;
    });
    return () => store.setKeyHandler(null);
  });

  // The editor points assistive tech at the highlighted option.
  const optionId = (i: number) => `${listId}-option-${i}`;
  useEffect(() => {
    const dom = editor.view.dom;
    dom.setAttribute("aria-controls", listId);
    dom.setAttribute("aria-expanded", "true");
    dom.setAttribute("aria-autocomplete", "list");
    if (results.length > 0) {
      dom.setAttribute("aria-activedescendant", optionId(index));
    } else {
      dom.removeAttribute("aria-activedescendant");
    }
    return () => {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-expanded");
      dom.removeAttribute("aria-autocomplete");
      dom.removeAttribute("aria-activedescendant");
    };
  });

  useEffect(() => {
    panelRef.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);

  // Placed at the caret: below it, or above when the visible area (the
  // visual viewport, so a phone's keyboard counts) has no room below.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const place = (event?: Event) => {
      // The list's own scrolling doesn't move the caret.
      if (event?.target instanceof Node && panel.contains(event.target)) return;
      const rect = clientRect?.();
      if (!rect) return;
      const vv = window.visualViewport;
      const top = vv?.offsetTop ?? 0;
      const left = vv?.offsetLeft ?? 0;
      const width = vv?.width ?? window.innerWidth;
      const height = vv?.height ?? window.innerHeight;
      const bottom = top + height;
      panel.style.maxHeight = "";
      const { offsetWidth: w, offsetHeight: h } = panel;
      const roomBelow = bottom - EDGE - (rect.bottom + GAP);
      const roomAbove = rect.top - GAP - (top + EDGE);
      const above = roomBelow < h && roomAbove > roomBelow;
      const y = above ? Math.max(top + EDGE, rect.top - GAP - h) : rect.bottom + GAP;
      const x = Math.min(
        Math.max(rect.left, left + EDGE),
        left + width - EDGE - w,
      );
      panel.style.top = `${Math.round(y)}px`;
      panel.style.left = `${Math.round(Math.max(x, left + EDGE))}px`;
      const room = above ? roomAbove : roomBelow;
      if (room < h) panel.style.maxHeight = `${Math.max(120, room)}px`;
      panel.style.visibility = "visible";
    };
    place();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", place);
    vv?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      vv?.removeEventListener("resize", place);
      vv?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  });

  return (
    <div
      ref={panelRef}
      data-mention-popup=""
      style={{ position: "fixed", top: 0, left: 0, visibility: "hidden" }}
      className="z-50 max-h-80 w-72 max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 animate-in fade-in-0"
      // Keep the caret in the editor while picking with a pointer.
      onMouseDown={(event) => event.preventDefault()}
    >
      {/* Always mounted, so a change of its text is announced. */}
      <div
        role="status"
        className={cn(
          "flex items-center gap-2 px-2 text-muted-foreground",
          results.length === 0 ? "py-1.5" : "sr-only",
        )}
      >
        {results.length === 0 && loading ? (
          <Spinner className="size-3.5" aria-hidden />
        ) : null}
        {results.length === 0 ? (loading ? "Searching…" : "No matches") : ""}
      </div>
      <div id={listId} role="listbox" aria-label="Mention a link or folder">
        {results.map((result, i) => (
          <div
            key={result.kind === "folder" ? `f:${result.folder.id}` : `l:${result.link.id}`}
            id={optionId(i)}
            role="option"
            aria-selected={i === index}
            data-index={i}
            onMouseMove={() => {
              if (i !== index) setActive({ query, index: i });
            }}
            onClick={() => choose(result)}
            className={cn(
              // 44px tall to the touch.
              "flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 select-none pointer-coarse:min-h-11",
              i === index && "bg-accent text-accent-foreground",
            )}
          >
            <MentionRow result={result} />
          </div>
        ))}
      </div>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function MentionRow({ result }: { result: MentionResult }) {
  if (result.kind === "folder") {
    return (
      <>
        <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
          {result.folder.emoji}
        </span>
        <span className="min-w-0 flex-1 truncate">{result.folder.name}</span>
      </>
    );
  }
  const { link } = result;
  const host = link.upload ? "" : hostOf(link.url);
  return (
    <>
      <ChipFavicon src={link.favicon} />
      <span className="min-w-0 flex-1 truncate">{link.title || link.url}</span>
      {host ? (
        <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">
          {host}
        </span>
      ) : null}
    </>
  );
}
