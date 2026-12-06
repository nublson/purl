import { parseIdeaDoc, type IdeaDoc, type IdeaEdit } from "@/lib/ideas-shared";

/**
 * A title and text as a draft holds them. `title` is undefined only in a
 * draft written before ideas had titles: its text stands, the title is the
 * server's.
 */
export type DraftEdit = { content: IdeaDoc; title?: string | null };

/** `baseUpdatedAt`: the server `updatedAt` the editor had last seen (null for a never-saved idea). */
export type IdeaDraft = DraftEdit & {
  editedAt: number;
  baseUpdatedAt: number | null;
  /** The title and text of the request in flight when the draft was written (null when none). */
  inFlight: DraftEdit | null;
  /**
   * Only on the `new` draft: the nonce every POST of this draft carries, so
   * the server makes one idea from it however many times it is sent.
   */
  clientId?: string;
};

/** Minimal storage surface, so tests can inject one. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const defaultStorage = (): DraftStorage => localStorage;

// Two tabs on "New idea" share the `new` key (accepted for the test version).

const DRAFT_PREFIX = "purl:idea-draft:";

/**
 * Drafts are per account: another account signed in on this browser never
 * reads (or saves) them. `ownerId` is the signed-in user's id.
 */
export function draftKey(ownerId: string, ideaId: string | "new"): string {
  return `${DRAFT_PREFIX}${ownerId}:${ideaId}`;
}

/** The storage keys in `storage`, read up front (removing shifts indexes). */
function storageKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  return keys;
}

/** Drops every account's draft of `ideaId` (the idea is deleted). */
export function clearIdeaDrafts(
  ideaId: string,
  storage: Storage = localStorage,
): void {
  try {
    for (const key of storageKeys(storage)) {
      if (key.startsWith(DRAFT_PREFIX) && key.endsWith(`:${ideaId}`)) {
        storage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Drops drafts written before they were per account
 * (`purl:idea-draft:<id>`): no owner, so no account may read them.
 */
export function clearUnownedDrafts(storage: Storage = localStorage): void {
  try {
    for (const key of storageKeys(storage)) {
      if (key.startsWith(DRAFT_PREFIX) && !key.slice(DRAFT_PREFIX.length).includes(":")) {
        storage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Whether a draft's (or in-flight) title and text are `edit`'s. A draft
 * from before titles (no `title`) is compared by its text alone.
 */
export function draftMatches(draft: DraftEdit, edit: IdeaEdit): boolean {
  return (
    jsonEqual(draft.content, edit.content) &&
    (draft.title === undefined || draft.title === edit.title)
  );
}

/**
 * Clears `key` only if the draft there is one of `edits` (what this saver
 * wrote): a draft another page wrote since (the idea reopened) is kept.
 */
export function clearDraftIfContent(
  key: string,
  edits: IdeaEdit[],
  storage?: DraftStorage,
): void {
  const stored = readDraft(key, storage ?? defaultStorage());
  if (stored && !edits.some((e) => draftMatches(stored, e))) return;
  clearDraft(key, storage);
}

/** A stored title: a string or null; anything else (an older draft) is undefined. */
function storedTitle(v: unknown): string | null | undefined {
  return typeof v === "string" || v === null ? v : undefined;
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
    let inFlight: DraftEdit | null = null;
    if (v.inFlight !== null && v.inFlight !== undefined) {
      const f = v.inFlight as Record<string, unknown>;
      // A draft from before titles stored the document itself.
      const doc = parseIdeaDoc(f.type === "doc" ? f : f.content);
      if (!doc) return null;
      const title = f.type === "doc" ? undefined : storedTitle(f.title);
      inFlight = title === undefined ? { content: doc } : { content: doc, title };
    }
    const title = storedTitle(v.title);
    const draft: IdeaDraft = {
      content,
      ...(title !== undefined && { title }),
      editedAt: v.editedAt,
      baseUpdatedAt: v.baseUpdatedAt,
      inFlight,
    };
    if (isClientId(v.clientId)) draft.clientId = v.clientId;
    return draft;
  } catch {
    return null;
  }
}

/** Same bounds as the server's `clientId` check. */
export const MAX_CLIENT_ID_LENGTH = 64;

function isClientId(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= MAX_CLIENT_ID_LENGTH;
}

function randomClientId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs a secure context (a LAN address over http has none).
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The nonce for a new idea's POSTs: the one the `new` draft already holds
 * (the same draft, reopened), else a fresh one for a fresh draft.
 */
export function newIdeaClientId(
  draft: IdeaDraft | null,
  make: () => string = randomClientId,
): string {
  return draft?.clientId ?? make();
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

/** Key-order-independent deep equality for JSON values. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) =>
      Object.prototype.hasOwnProperty.call(b, k) &&
      jsonEqual(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
      ),
  );
}

export function pickInitialContent(
  server: (IdeaEdit & { updatedAt: number }) | null,
  draft: IdeaDraft | null,
): { edit: IdeaEdit; fromDraft: boolean } {
  // Never compare device time with server time: the draft wins only while the
  // server copy is still the version it was based on.
  if (
    draft &&
    (!server ||
      (draft.baseUpdatedAt !== null &&
        (server.updatedAt <= draft.baseUpdatedAt ||
          // The server moved only by this device's own pending write.
          (draft.inFlight !== null && draftMatches(draft.inFlight, server)))))
  ) {
    return {
      edit: {
        content: draft.content,
        title: draft.title === undefined ? (server?.title ?? null) : draft.title,
      },
      fromDraft: true,
    };
  }
  if (server) return { edit: { content: server.content, title: server.title }, fromDraft: false };
  return { edit: { content: { type: "doc", content: [] }, title: null }, fromDraft: false };
}

/** On tab return: adopt the server copy only if it's newer and nothing local is unsaved. */
export function shouldAdoptServer(
  server: { updatedAt: number },
  lastKnownUpdatedAt: number,
  hasUnsavedEdits: boolean,
): boolean {
  return !hasUnsavedEdits && server.updatedAt > lastKnownUpdatedAt;
}
