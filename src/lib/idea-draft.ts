import { parseIdeaDoc, type IdeaDoc } from "@/lib/ideas-shared";

/** `baseUpdatedAt`: the server `updatedAt` the editor had last seen (null for a never-saved idea). */
export type IdeaDraft = {
  content: IdeaDoc;
  editedAt: number;
  baseUpdatedAt: number | null;
};

/** Minimal storage surface, so tests can inject one. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const defaultStorage = (): DraftStorage => localStorage;

// Two tabs on "New idea" share the `new` key (accepted for the test version).

export function draftKey(ideaId: string | "new"): string {
  return `purl:idea-draft:${ideaId}`;
}

export function readDraft(
  key: string,
  storage: DraftStorage = defaultStorage(),
): IdeaDraft | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return null;
    const content = parseIdeaDoc(v.content);
    if (
      !content ||
      typeof v.editedAt !== "number" ||
      !(v.baseUpdatedAt === null || typeof v.baseUpdatedAt === "number")
    ) {
      return null;
    }
    return { content, editedAt: v.editedAt, baseUpdatedAt: v.baseUpdatedAt };
  } catch {
    return null;
  }
}

export function writeDraft(
  key: string,
  draft: IdeaDraft,
  storage?: DraftStorage,
): void {
  try {
    (storage ?? defaultStorage()).setItem(key, JSON.stringify(draft));
  } catch {
    // Storage full or unavailable: the draft is best effort.
  }
}

export function clearDraft(key: string, storage?: DraftStorage): void {
  try {
    (storage ?? defaultStorage()).removeItem(key);
  } catch {
    // ignore
  }
}

export function pickInitialContent(
  server: { content: IdeaDoc; updatedAt: number } | null,
  draft: IdeaDraft | null,
): { content: IdeaDoc; fromDraft: boolean } {
  // Never compare device time with server time: the draft wins only while the
  // server copy is still the version it was based on.
  if (
    draft &&
    (!server ||
      (draft.baseUpdatedAt !== null && server.updatedAt <= draft.baseUpdatedAt))
  ) {
    return { content: draft.content, fromDraft: true };
  }
  if (server) return { content: server.content, fromDraft: false };
  return { content: { type: "doc", content: [] }, fromDraft: false };
}

/** On tab return: adopt the server copy only if it's newer and nothing local is unsaved. */
export function shouldAdoptServer(
  server: { updatedAt: number },
  lastKnownUpdatedAt: number,
  hasUnsavedEdits: boolean,
): boolean {
  return !hasUnsavedEdits && server.updatedAt > lastKnownUpdatedAt;
}
