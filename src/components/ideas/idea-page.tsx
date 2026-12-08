"use client";

import { IdeaSkeleton } from "@/components/skeletons/idea";
import {
  IdeaEditorLazy,
  type IdeaEditorHandle,
} from "@/components/ideas/idea-editor-lazy";
import { IdeaMediaViewer } from "@/components/ideas/idea-media-viewer";
import { IDEA_TITLE_ROOM, IdeaTitleField } from "@/components/ideas/idea-title-field";
import { useFolders } from "@/hooks/use-folders";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useIdeaAutosave } from "@/hooks/use-idea-autosave";
import { useReturnRefresh } from "@/hooks/use-return-refresh";
import { useStrayFileDropGuard } from "@/hooks/use-stray-file-drop-guard";
import {
  clearDraft,
  clearUnownedDrafts,
  draftKey,
  newIdeaClientId,
  pickInitialContent,
  readDraft,
  shouldAdoptServer,
} from "@/lib/idea-draft";
import { primeMentionLinks } from "@/lib/idea-mention-link-cache";
import { mediaViewer } from "@/lib/media-viewer";
import { pearlParam } from "@/lib/media-viewer-url";
import { setIdeaPageFolderId } from "@/lib/idea-page-folder";
import {
  ideaDocumentTitle,
  ideaHeading,
  ideaPath,
  isStaleNewIdeaShell,
} from "@/lib/ideas-path";
import {
  ideaDocForSave,
  ideaMentions,
  isEmptyIdea,
  normalizeIdeaTitle,
  type IdeaDetail,
  type IdeaDoc,
  type MentionLink,
} from "@/lib/ideas-shared";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

type ServerIdea = { content: IdeaDoc; title: string | null; updatedAt: number };

export type IdeaPageProps = {
  /** The idea from the route; null on `/ideas/new`. */
  ideaId: string | null;
  /** The saved idea; null on `/ideas/new`. */
  idea: ServerIdea | null;
  /** The links the saved idea mentions. */
  links: MentionLink[];
  /** The page's visually hidden `h1`: the idea's title, or "New idea". */
  heading: string;
  /**
   * The folder the saved idea is filed in; on `/ideas/new`, the `?folder=`
   * it was started from (a folder page's New idea), unchecked: only one of
   * the user's folders is kept (`useFolders()`), anything else starts it
   * unfiled.
   */
  folderId: string | null;
};

type IdeaDocumentProps = Omit<IdeaPageProps, "heading" | "folderId"> & {
  /** A new idea's folder, sent with its create. */
  newFolderId: string | null;
  /** The title changed (typed, or the server's newer copy): the tab and the heading follow. */
  onTitle(title: string | null): void;
};

const noSubscription = () => () => {};

/**
 * The page around one idea: the editor, its autosave, this device's draft
 * and the refresh on return. Mount it with `key={ideaId ?? "new"}`: one
 * instance serves one idea, and creating a new one keeps it mounted (the
 * URL moves to `/ideas/<id>` with `history.replaceState`).
 */
export function IdeaPage({
  heading: initialHeading,
  folderId: givenFolderId,
  ...props
}: IdeaPageProps) {
  // The draft lives in this device's storage: read it on the client only,
  // after hydration (the server renders the editor's placeholder).
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const [heading, setHeading] = useState(initialHeading);
  // Null until the title changes here: the route's metadata already has it.
  const [tabTitle, setTabTitle] = useState<string | null>(null);
  useDocumentTitle(tabTitle);
  const { folders } = useFolders();
  // A new idea's `?folder=` is only taken if it's one of the user's
  // folders (no request: the list is already here), so a stale or foreign
  // id never fails the create. Decided once: a folder deleted later is the
  // saver's to handle (it retries unfiled on a 404).
  const [folderId] = useState(() =>
    props.ideaId === null &&
    givenFolderId !== null &&
    !folders.some((folder) => folder.id === givenFolderId)
      ? null
      : givenFolderId,
  );
  // The header's folder menu shows this idea's folder (else Home).
  useLayoutEffect(() => {
    setIdeaPageFolderId(folderId);
    return () => setIdeaPageFolderId(null);
  }, [folderId]);
  useStrayFileDropGuard();
  // The tab title and the heading follow the title, as the idea's own page
  // would have them.
  const onTitle = useCallback((title: string | null) => {
    setTabTitle(ideaDocumentTitle(title));
    setHeading(ideaHeading(title));
  }, []);
  return (
    <>
      <h1 className="sr-only">{heading}</h1>
      {/* Its mentions of uploaded images and videos open here. */}
      <IdeaMediaViewer />
      {hydrated ? (
        <IdeaShell
          {...props}
          newFolderId={props.ideaId === null ? folderId : null}
          onTitle={onTitle}
        />
      ) : (
        <div aria-hidden>
          <div className={IDEA_TITLE_ROOM} />
          <div className="min-h-40" />
        </div>
      )}
    </>
  );
}

/**
 * Back onto an idea this page created can mount the new-idea shell at
 * `/ideas/<id>` (see `isStaleNewIdeaShell`): reload to get the real idea and
 * render nothing meanwhile. Decided once, on mount: the created idea's own
 * URL change, later, is this shell working as intended.
 *
 * Read in a layout effect, not during render: on a client navigation the
 * render runs before the router writes the new URL (in an insertion effect,
 * which runs before layout effects in the same commit), so the old page's
 * path would read as stale and reload every New idea. Still before paint,
 * so nothing shows meanwhile.
 */
function IdeaShell(props: IdeaDocumentProps) {
  const [stale, setStale] = useState<boolean | null>(null);
  const { ideaId } = props;
  useLayoutEffect(() => {
    const isStale = isStaleNewIdeaShell(ideaId, window.location.pathname);
    if (isStale) window.location.replace(window.location.href);
    setStale(isStale);
    // Decided once, on mount (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (stale !== false) return null;
  return <IdeaDocument {...props} />;
}

/**
 * Runs `run` once the URL names no open pearl. A file opened from a new
 * idea pushed `/ideas/new?pearl=…` over `/ideas/new`; moving the URL to the
 * created idea under it would drop the param and strand that entry, so the
 * move waits until the viewer has closed and gone back. Returns a cancel.
 */
function whenNoPearl(run: () => void): () => void {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    if (done || pearlParam(window.location.search) !== null) return;
    stop();
    run();
  };
  // A close's `back()` lands in a later popstate; a strip is a
  // `replaceState` right after the store changes.
  const onStore = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 0);
  };
  const unsubscribe = mediaViewer.subscribe(onStore);
  window.addEventListener("popstate", check);
  function stop() {
    done = true;
    clearTimeout(timer);
    unsubscribe();
    window.removeEventListener("popstate", check);
  }
  check();
  return stop;
}

/** The link ids `doc` mentions. */
function mentionedLinkIds(doc: IdeaDoc): string[] {
  return ideaMentions(doc).flatMap((m) =>
    m.kind === "link" && m.id ? [m.id] : [],
  );
}

function IdeaDocument({
  ideaId,
  idea,
  links: initialLinks,
  newFolderId,
  onTitle,
}: IdeaDocumentProps) {
  const ownerId = useCurrentUser().user?.id ?? "";
  const [start] = useState(() => {
    clearUnownedDrafts();
    const draft = readDraft(draftKey(ownerId, ideaId ?? "new"));
    return {
      ...pickInitialContent(idea, draft),
      // Every POST of this new idea carries it, so it is made once.
      clientId: ideaId ? null : newIdeaClientId(draft),
    };
  });
  // The server's copy names the links it mentions; any it didn't answer
  // with is gone, so a chip cached from an earlier visit doesn't stay live.
  useState(() =>
    primeMentionLinks(initialLinks, {
      silent: true,
      referenced: idea ? mentionedLinkIds(idea.content) : [],
    }),
  );
  const [links, setLinks] = useState(initialLinks);
  const currentId = useRef(ideaId);
  const latest = useRef<IdeaDoc>(start.edit.content);
  const title = useRef<string | null>(start.edit.title);
  // What the field shows (spaces kept while typing); `title` is what's saved.
  const [titleValue, setTitleValue] = useState(start.edit.title ?? "");
  const [titleFocused, setTitleFocused] = useState(false);
  const titleField = useRef<HTMLTextAreaElement | null>(null);
  const editor = useRef<IdeaEditorHandle | null>(null);

  const cancelUrlMove = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelUrlMove.current?.(), []);
  // The tab title and heading already follow the typed title (`onTitleChange`).
  const onCreated = useCallback(
    (id: string) => {
      currentId.current = id;
      // No navigation: the page stays mounted, the hook follows the id.
      // With a mentioned file open, once it has closed (`whenNoPearl`).
      cancelUrlMove.current = whenNoPearl(() => {
        cancelUrlMove.current = null;
        window.history.replaceState(null, "", ideaPath(id));
      });
    },
    [],
  );

  const { schedule, hasUnsaved, baseUpdatedAt, adopt } = useIdeaAutosave({
    ideaId,
    clientId: start.clientId,
    folderId: newFolderId,
    initialUpdatedAt: idea?.updatedAt ?? null,
    onCreated,
  });

  // This device's newer text won over the server's: save it right away,
  // and let the tab and heading read its title.
  useEffect(() => {
    if (!start.fromDraft) return;
    onTitle(start.edit.title);
    schedule(start.edit);
  }, [start, schedule, onTitle]);

  // Leaving "New idea" with nothing written saves nothing and leaves no draft.
  useEffect(
    () => () => {
      if (
        !currentId.current &&
        isEmptyIdea(ideaDocForSave(latest.current), title.current)
      ) {
        clearDraft(draftKey(ownerId, "new"));
      }
    },
    [ownerId],
  );

  const onChange = useCallback(
    (doc: IdeaDoc) => {
      latest.current = doc;
      schedule({ title: title.current, content: doc });
    },
    [schedule],
  );

  const onTitleChange = useCallback(
    (value: string) => {
      setTitleValue(value);
      const next = normalizeIdeaTitle(value);
      if (next === title.current) return;
      title.current = next;
      onTitle(next);
      schedule({ title: next, content: latest.current });
    },
    [schedule, onTitle],
  );

  // From the text's start back to the title's end.
  const onExitUp = useCallback(() => {
    const el = titleField.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  // An existing idea shows `IdeaSkeleton` over the editor's room until the
  // editor (a chunk loaded on the client) has drawn its text.
  const [ready, setReady] = useState(false);
  // Enter in the title before the editor's chunk has loaded: the caret
  // goes to the text once it's there.
  const wantsTextStart = useRef(false);
  const onReady = useCallback((handle: IdeaEditorHandle | null) => {
    editor.current = handle;
    if (!handle) return;
    setReady(true);
    if (wantsTextStart.current) {
      wantsTextStart.current = false;
      handle.focusStart();
    }
  }, []);
  const toTextStart = useCallback(() => {
    if (editor.current) editor.current.focusStart();
    else wantsTextStart.current = true;
  }, []);

  // Back after a while: take the server's copy if another device saved a
  // newer one and nothing here is unsaved or still waiting on a paste.
  useReturnRefresh(() => {
    const id = currentId.current;
    if (!id) return;
    void (async () => {
      let data: { idea?: IdeaDetail; links?: MentionLink[] };
      try {
        const res = await fetch(`/api/ideas/${encodeURIComponent(id)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        data = (await res.json()) as typeof data;
      } catch {
        return;
      }
      const server = data.idea;
      const handle = editor.current;
      if (!server || !handle || currentId.current !== id) return;
      // Checked after the request: an edit or a paste may have started meanwhile.
      if (handle.hasPendingChips()) return;
      if (
        !shouldAdoptServer(server, baseUpdatedAt() ?? 0, hasUnsaved())
      ) {
        return;
      }
      const serverLinks = Array.isArray(data.links) ? data.links : [];
      // The chips draw from the cache: fill it before the new text lands.
      primeMentionLinks(serverLinks, {
        silent: true,
        referenced: mentionedLinkIds(server.content),
      });
      setLinks(serverLinks);
      handle.setContent(server.content);
      latest.current = server.content;
      title.current = server.title;
      setTitleValue(server.title ?? "");
      onTitle(server.title);
      adopt({ title: server.title, content: server.content }, server.updatedAt);
    })();
  });

  return (
    <>
      <IdeaTitleField
        ref={titleField}
        value={titleValue}
        onChange={onTitleChange}
        onExit={toTextStart}
        autofocus={ideaId === null}
        onFocusChange={setTitleFocused}
      />
      <div className="relative">
        <IdeaEditorLazy
          initialContent={start.edit.content}
          links={links}
          onChange={onChange}
          autofocus={false}
          onReady={onReady}
          onExitUp={onExitUp}
          titleFocused={titleFocused}
        />
        {ideaId !== null && !ready && (
          <IdeaSkeleton className="pointer-events-none absolute inset-x-0 top-0" />
        )}
      </div>
    </>
  );
}
