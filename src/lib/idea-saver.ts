import {
  clearDraft,
  clearDraftIfContent,
  draftKey,
  jsonEqual,
  writeDraft,
  type DraftStorage,
} from "@/lib/idea-draft";
import { ideaDocForSave, isEmptyIdea, type IdeaEdit } from "@/lib/ideas-shared";
import { linksOriginHeaders } from "@/lib/links-origin";

export const AUTOSAVE_DEBOUNCE_MS = 800;
/** Browsers cap a keepalive body at ~64 KB; stay under it. */
export const KEEPALIVE_MAX_BYTES = 60_000;
export const SAVE_FAILED_MESSAGE =
  "Couldn't save. Your text is kept on this device.";

export type AutosaveStatus = "idle" | "saving" | "error";

export type IdeaSaverOptions = {
  /** The signed-in user: drafts are kept per account (`draftKey`). */
  ownerId: string;
  ideaId: string | null;
  /**
   * For a new idea (`ideaId` null): the nonce of its `new` draft. Every POST
   * carries it, keepalive included, and it is kept in the `new` draft, so a
   * repeated create returns the same idea.
   */
  clientId?: string | null;
  /**
   * For a new idea: the folder to file it in (started on a folder page).
   * Sent with the create (every POST, retries included); never with a
   * PATCH. If the server answers 404 (the folder is gone, or isn't the
   * user's), it's dropped and the create goes again, unfiled: the text
   * matters more than where it's filed.
   */
  folderId?: string | null;
  /** Called once when that 404 drops `folderId` (the page then shows Home). */
  onFolderDropped?(): void;
  baseUpdatedAt: number | null;
  /** `title`: the created idea's title as the server stored it. */
  onCreated(id: string, title: string | null): void;
  /** `message` is set once per failure streak: show it as the toast. */
  onStatus(status: AutosaveStatus, message?: string): void;
  fetch: typeof fetch;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  storage?: DraftStorage;
  now?: () => number;
};

export type IdeaSaver = {
  /** The page's title and text changed (either one). */
  schedule(edit: IdeaEdit): void;
  flush(): Promise<void>;
  flushOnHide(): void;
  dispose(): void;
  /**
   * Text this device hasn't saved yet: an edit waiting on its debounce, a
   * request in flight, or a failed save.
   */
  hasUnsaved(): boolean;
  /** The server `updatedAt` this device last saw (null before the first save). */
  baseUpdatedAt(): number | null;
  /**
   * The page took the server's newer copy (refresh on return). Only while
   * nothing is unsaved; the copy becomes the base, and a later edit is
   * compared against it.
   */
  adopt(edit: IdeaEdit, updatedAt: number): void;
};

export function createIdeaSaver(opts: IdeaSaverOptions): IdeaSaver {
  const now = opts.now ?? Date.now;
  let id = opts.ideaId;
  const clientId = opts.clientId ?? null;
  let folderId = opts.folderId ?? null;
  let base = opts.baseUpdatedAt;
  let latest: IdeaEdit | null = null;
  let version = 0;
  let saved = 0;
  let timer: unknown = null;
  let inFlight: Promise<void> | null = null;
  let failed = false;
  let disposed = false;
  let inFlightContent: IdeaEdit | null = null;

  const keyFor = (ideaId: string | "new") => draftKey(opts.ownerId, ideaId);
  const write = (key: string, edit: IdeaEdit) =>
    writeDraft(
      key,
      {
        content: edit.content,
        title: edit.title,
        editedAt: now(),
        baseUpdatedAt: base,
        inFlight: inFlightContent,
        // Only the `new` draft needs it: once there is an id, PATCHes follow.
        ...(key === keyFor("new") && clientId ? { clientId } : {}),
      },
      opts.storage,
    );
  const clear = (key: string) => clearDraft(key, opts.storage);

  function send(
    targetId: string | null,
    { content, title }: IdeaEdit,
    keepalive: boolean,
  ): Promise<Response> {
    const body = JSON.stringify(
      targetId
        ? { content, title }
        : {
            content,
            title,
            ...(clientId ? { clientId } : {}),
            ...(folderId ? { folderId } : {}),
          },
    );
    return opts.fetch(targetId ? `/api/ideas/${targetId}` : "/api/ideas", {
      method: targetId ? "PATCH" : "POST",
      // This tab's origin: the broadcast a save triggers is its own echo.
      headers: { "Content-Type": "application/json", ...linksOriginHeaders },
      body,
      keepalive: keepalive && new Blob([body]).size < KEEPALIVE_MAX_BYTES,
    });
  }

  async function failureMessage(res: Response): Promise<string> {
    if (res.status === 400 || res.status === 403) {
      try {
        const data = (await res.json()) as { error?: unknown };
        if (typeof data.error === "string" && data.error) return data.error;
      } catch {
        // fall through
      }
    }
    return SAVE_FAILED_MESSAGE;
  }

  function fail(message: string) {
    // No toast once the page is gone.
    opts.onStatus("error", failed || disposed ? undefined : message);
    failed = true;
  }

  async function loop(keepaliveFirst: boolean) {
    let keepalive = keepaliveFirst;
    while (saved < version) {
      const v = version;
      const content = latest;
      if (!content) return;
      // The server refuses an empty new idea: never POST one.
      if (!id && isEmptyIdea(content.content, content.title)) {
        saved = v;
        continue;
      }
      let res: Response;
      inFlightContent = content;
      try {
        res = await send(id, content, keepalive);
      } catch {
        fail(SAVE_FAILED_MESSAGE);
        return;
      }
      keepalive = false;
      if (!res.ok && res.status === 404 && !id && folderId) {
        // The folder, not the idea: create it unfiled instead.
        folderId = null;
        try {
          opts.onFolderDropped?.();
        } catch {
          // A throwing callback is not a save failure.
        }
        continue;
      }
      if (!res.ok) {
        fail(await failureMessage(res));
        return;
      }
      let idea: { id?: string; updatedAt?: number; title?: unknown };
      try {
        idea = ((await res.json()) as { idea: typeof idea }).idea;
      } catch {
        fail(SAVE_FAILED_MESSAGE);
        return;
      }
      if (typeof idea.updatedAt === "number") base = idea.updatedAt;
      inFlightContent = null;
      const created = !id && typeof idea.id === "string";
      if (created) id = idea.id as string;
      saved = v;
      failed = false;
      if (id) {
        if (v === version) {
          // Only if the stored copy is what this answer saved: after this
          // page is gone, the idea reopened may have written newer text.
          clearDraftIfContent(keyFor(id), [content], opts.storage);
        } else if (latest && !disposed) {
          // Newer text is still unsent: keep it, re-based on this answer.
          write(keyFor(id), latest);
        }
      }
      if (created) {
        // This page's newer text (if any) was just written to the id key.
        clearDraftIfContent(
          keyFor("new"),
          latest ? [content, latest] : [content],
          opts.storage,
        );
        if (!disposed) {
          try {
            opts.onCreated(
              id as string,
              typeof idea.title === "string" ? idea.title : null,
            );
          } catch {
            // A throwing callback is not a save failure.
          }
        }
      }
    }
    opts.onStatus("idle");
  }

  function drain(keepaliveFirst = false): Promise<void> {
    if (inFlight) return inFlight;
    if (saved >= version) return Promise.resolve();
    opts.onStatus("saving");
    const p = loop(keepaliveFirst).finally(() => {
      inFlight = null;
    });
    inFlight = p;
    return p;
  }

  function cancelTimer() {
    if (timer !== null) opts.clearTimeout(timer);
    timer = null;
  }

  function flushOnHide() {
    cancelTimer();
    if (!inFlight) {
      void drain(true);
      return;
    }
    // A request is running: send the newest text now, ahead of it landing.
    // Last write wins, so a reorder is accepted. With no id yet (first POST
    // still running) nothing extra is sent: the draft keeps the text.
    if (id && latest && saved < version) {
      void send(id, latest, true).catch(() => {});
    }
  }

  function hasUnsaved(): boolean {
    return timer !== null || inFlight !== null || failed || saved < version;
  }

  return {
    schedule(edited) {
      // Transient chips (a file uploading, a link saving) never leave the
      // page: the draft, the in-flight copy and every request see this.
      const content: IdeaEdit = {
        title: edited.title,
        content: ideaDocForSave(edited.content),
      };
      // Nothing that would be saved changed (a chip appeared or settled
      // into the same text): no new version, no request. After a failure
      // it still goes on, as the retry.
      if (!failed && latest !== null && jsonEqual(content, latest)) return;
      latest = content;
      version += 1;
      const key = keyFor(id ?? "new");
      // A never-saved idea with no text leaves no draft behind.
      if (!id && isEmptyIdea(content.content, content.title)) clear(key);
      else write(key, content);
      cancelTimer();
      timer = opts.setTimeout(() => {
        timer = null;
        void drain();
      }, AUTOSAVE_DEBOUNCE_MS);
    },
    flush() {
      cancelTimer();
      return drain();
    },
    flushOnHide,
    dispose() {
      flushOnHide();
      disposed = true;
    },
    hasUnsaved,
    baseUpdatedAt() {
      return base;
    },
    adopt(edit, updatedAt) {
      if (hasUnsaved()) return;
      base = updatedAt;
      latest = { title: edit.title, content: ideaDocForSave(edit.content) };
      if (id) clear(keyFor(id));
    },
  };
}
