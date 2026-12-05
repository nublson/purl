import { parseIdeaDoc, type IdeaDoc } from "@/lib/ideas-shared";

/** `baseUpdatedAt`: the server `updatedAt` the editor had last seen (null for a never-saved idea). */
export type IdeaDraft = {
  content: IdeaDoc;
  editedAt: number;
  baseUpdatedAt: number | null;
  /** Content of the request in flight when the draft was written (null when none). */
  inFlight: IdeaDoc | null;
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
 * Clears `key` only if the draft there is one of `contents` (text this saver
 * wrote): a draft another page wrote since (the idea reopened) is kept.
 */
export function clearDraftIfContent(
  key: string,
  contents: IdeaDoc[],
  storage?: DraftStorage,
): void {
  const stored = readDraft(key, storage ?? defaultStorage());
  if (stored && !contents.some((c) => jsonEqual(stored.content, c))) return;
  clearDraft(key, storage);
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
    let inFlight: IdeaDoc | null = null;
    if (v.inFlight !== null && v.inFlight !== undefined) {
      inFlight = parseIdeaDoc(v.inFlight);
      if (!inFlight) return null;
    }
    const draft: IdeaDraft = {
      content,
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
  server: { content: IdeaDoc; updatedAt: number } | null,
  draft: IdeaDraft | null,
): { content: IdeaDoc; fromDraft: boolean } {
  // Never compare device time with server time: the draft wins only while the
  // server copy is still the version it was based on.
  if (
    draft &&
    (!server ||
      (draft.baseUpdatedAt !== null &&
        (server.updatedAt <= draft.baseUpdatedAt ||
          // The server moved only by this device's own pending write.
          (draft.inFlight !== null &&
            jsonEqual(server.content, draft.inFlight)))))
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
