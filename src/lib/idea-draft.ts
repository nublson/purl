import type { IdeaDoc } from "@/lib/ideas-shared";

export type IdeaDraft = { content: IdeaDoc; editedAt: number };

export function draftKey(ideaId: string | "new"): string {
  return `purl:idea-draft:${ideaId}`;
}

export function readDraft(key: string): IdeaDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<IdeaDraft> | null;
    if (
      !v ||
      typeof v.editedAt !== "number" ||
      !v.content ||
      typeof v.content !== "object" ||
      (v.content as IdeaDoc).type !== "doc"
    ) {
      return null;
    }
    return { content: v.content, editedAt: v.editedAt };
  } catch {
    return null;
  }
}

export function writeDraft(key: string, draft: IdeaDraft): void {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage full or unavailable: the draft is best effort.
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function pickInitialContent(
  server: { content: IdeaDoc; updatedAt: number } | null,
  draft: IdeaDraft | null,
): { content: IdeaDoc; fromDraft: boolean } {
  if (draft && (!server || draft.editedAt > server.updatedAt)) {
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
