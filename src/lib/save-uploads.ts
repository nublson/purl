"use client";

import { put } from "@vercel/blob/client";
import { toast } from "sonner";
import type { IdeaFileInfo } from "@/lib/ideas-shared";
import { linksOriginHeaders } from "@/lib/links-origin";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/limits";
import type { PendingUpload } from "@/lib/pending-upload";
import {
  contentTypeForMime,
  PREVIEW_MIME_EXTENSIONS,
  sanitizeUploadName,
} from "@/lib/uploads/mime";
import { makePreview, roundDuration } from "@/lib/uploads/preview";
import { validateUploadFile } from "@/lib/uploads/validate";
import { parseJsonLinks, type Link } from "@/utils/links";

const TOKEN_ROUTE = "/api/uploads/token";
/** Where a file in Blob becomes its pearl. */
const ROW_ROUTE = "/api/uploads";
const UNAVAILABLE_MESSAGE = "Uploads aren't available here";
/** Object URLs outlive their item a moment, until what replaced it is drawn. */
const REVOKE_DELAY_MS = 1000;

export type UploadHandlers = {
  /** The signed-in user: the files go under `users/<userId>/`. */
  userId: string;
  /** Files the pearls into this folder (a folder page). */
  folderId?: string | null;
  /**
   * A file passed its checks and has its id, called synchronously inside
   * `uploadFiles` before any file starts (the idea editor places its chip).
   */
  onQueued?(id: string, file: File): void;
  /** A file starts: show its pending item (a retry reuses its id). */
  onStart(item: PendingUpload): void;
  /** The file's upload progress, 0–99 (the pearl's arrival is 100). */
  onProgress(id: string, progress: number): void;
  /** The preview is ready: its size, and for a video its poster frame. */
  onPreview?(
    id: string,
    patch: Partial<Pick<PendingUpload, "previewUrl" | "width" | "height">>,
  ): void;
  /** The pearl exists: awaited, so its card takes the item's slot. */
  onDone(id: string, link: Link): Promise<void>;
  /**
   * This file failed; the item stays, with Retry and Dismiss. `toasted`:
   * the message was already toasted for the batch (a limit, a 429).
   */
  onError(id: string, message: string, info?: { toasted: boolean }): void;
  /** Always once, when the batch has nothing left to run. */
  onBatchDone(outcome: { uploaded: number }): void;
  /** Aborted (the page left): files not yet started never start. */
  signal?: AbortSignal;
};

type QueuedFile = { id: string; file: File; mimeType: string };

/** What `POST /api/uploads` takes: the file (and preview) already in Blob. */
type RowBody = { upload: Record<string, unknown>; folderId?: string };

/**
 * Files on the page, by pending id: the `File` (for Retry), the object URLs
 * made for it (revoked when it's forgotten) and, once its bytes are in
 * Blob, the row request (`row`): Retry sends that again before uploading
 * anything, so a row that was saved but whose answer was lost comes back as
 * the same pearl (the server reuses it by its blob), not a second one.
 */
const kept = new Map<
  string,
  QueuedFile & { objectUrls: string[]; row?: RowBody }
>();

function revokeUrls(urls: string[]) {
  for (const url of urls) URL.revokeObjectURL(url);
}

/** Dismiss (or a finished upload): the file and its object URLs go. */
export function forgetUpload(id: string) {
  const entry = kept.get(id);
  if (!entry) return;
  kept.delete(id);
  revokeUrls(entry.objectUrls);
}

/** Uploads at once across every batch (a second drop waits its turn). */
let activeUploads = 0;
const slotWaiters: (() => void)[] = [];

function acquireSlot(): Promise<void> {
  if (activeUploads < MAX_CONCURRENT_UPLOADS) {
    activeUploads += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => slotWaiters.push(resolve));
}

function releaseSlot() {
  const next = slotWaiters.shift();
  // The slot passes straight to the next file in line.
  if (next) next();
  else activeUploads -= 1;
}

/** The token route or `POST /api/uploads` said no. */
class UploadRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** A 429's `Retry-After` header (seconds), as sent. */
    readonly retryAfter: string | null = null,
  ) {
    super(message);
  }
}

async function readError(res: Response): Promise<UploadRequestError> {
  const data = (await res.json().catch(() => ({}))) as {
    error?: unknown;
    code?: unknown;
  };
  return new UploadRequestError(
    res.status,
    typeof data.error === "string" ? data.error : "",
    typeof data.code === "string" ? data.code : undefined,
    res.headers.get("Retry-After"),
  );
}

/**
 * The 429 toast, worded from `Retry-After` (seconds): the per-IP limit resets
 * within a minute, the per-user one (240 tokens an hour) can take longer.
 */
export function rateLimitedMessage(retryAfter: string | null): string {
  const seconds = retryAfter === null ? NaN : Number(retryAfter);
  const wait =
    Number.isFinite(seconds) && seconds >= 90
      ? `${Math.ceil(seconds / 60)} minutes`
      : "a minute";
  return `Too many uploads at once. Try again in ${wait}.`;
}

/** A Blob client token for exactly this pathname, type and size. */
async function requestClientToken(
  pathname: string,
  payload: {
    kind: "file" | "preview";
    mimeType: string;
    size: number;
    forIdea?: boolean;
  },
  multipart: boolean,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch(TOKEN_ROUTE, {
    signal,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "blob.generate-client-token",
      payload: {
        pathname,
        clientPayload: JSON.stringify(payload),
        multipart,
      },
    }),
  });
  if (!res.ok) throw await readError(res);
  const data = (await res.json().catch(() => ({}))) as { clientToken?: unknown };
  if (typeof data.clientToken !== "string") {
    throw new UploadRequestError(res.status, "");
  }
  return data.clientToken;
}

/** Asks for the pearl of a file already in Blob. */
async function postRow(body: RowBody, signal?: AbortSignal): Promise<Link> {
  const res = await fetch(ROW_ROUTE, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...linksOriginHeaders },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await readError(res);
  const [link] = parseJsonLinks([await res.json()]);
  return link;
}

/** A row the server refuses for its blobs (gone, expired): upload again. */
function blobsRefused(error: unknown): boolean {
  return (
    error instanceof UploadRequestError &&
    error.status === 400 &&
    error.code === "INVALID_UPLOAD"
  );
}

/** A fresh id per upload: the pathname's folder and the pending item's id. */
function newUploadId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

function kindOf(mimeType: string): PendingUpload["kind"] {
  const type = contentTypeForMime(mimeType);
  return type === "VIDEO" ? "video" : type === "AUDIO" ? "audio" : "image";
}

type Batch = { cancelled: boolean; toasted: boolean; uploaded: number };

/** Uploads one file and its preview, then creates its pearl. */
async function uploadOne(
  { id, file, mimeType }: QueuedFile,
  handlers: UploadHandlers,
  batch: Batch,
) {
  const kind = kindOf(mimeType);
  const objectUrls: string[] = [];
  const signal = handlers.signal;
  const prior = kept.get(id);
  // A retry's previous URLs are on screen until `onStart` replaces them.
  const stale = prior?.objectUrls ?? [];
  const entry = { id, file, mimeType, objectUrls, row: prior?.row };
  kept.set(id, entry);

  try {
    const previewUrl = kind === "audio" ? null : URL.createObjectURL(file);
    if (previewUrl) objectUrls.push(previewUrl);
    handlers.onStart({
      id,
      name: file.name,
      kind,
      previewUrl,
      progress: 0,
      status: "uploading",
      message: null,
      width: null,
      height: null,
    });
    if (stale.length > 0) setTimeout(() => revokeUrls(stale), REVOKE_DELAY_MS);

    let link: Link | null = null;
    // A retry whose bytes are already in Blob: its row again first.
    if (entry.row) {
      try {
        link = await postRow(entry.row, signal);
      } catch (error) {
        if (!blobsRefused(error)) throw error;
        entry.row = undefined;
      }
    }
    if (!link) {
      entry.row = await uploadBytes(entry, kind, handlers);
      link = await postRow(entry.row, signal);
    }
    batch.uploaded += 1;
    await handlers.onDone(id, link);
    // A moment later, once the pearl's card has taken the item's place.
    kept.delete(id);
    setTimeout(() => revokeUrls(objectUrls), REVOKE_DELAY_MS);
  } catch (error) {
    // The page left: nothing is shown any more, and nothing to report.
    if (signal?.aborted) return;
    const { message, toasted } = failureMessage(error, file, batch);
    handlers.onError(id, message, { toasted });
  }
}

/**
 * Puts the file (and its preview) in Blob: its preview first (the item
 * shows its size, and a video its poster frame, meanwhile), then the file,
 * then the preview, best effort. Returns the row request for the pearl.
 * Leaving the page (`signal`) stops a transfer in flight.
 */
async function uploadBytes(
  entry: QueuedFile & { objectUrls: string[] },
  kind: PendingUpload["kind"],
  handlers: UploadHandlers,
): Promise<RowBody> {
  const { id, file, mimeType, objectUrls } = entry;
  const signal = handlers.signal;
  const preview = await makePreview(file, mimeType);
  if (preview.width !== null || preview.blob) {
    const patch: Parameters<NonNullable<UploadHandlers["onPreview"]>>[1] = {
      width: preview.width,
      height: preview.height,
    };
    // A video's file can't be drawn as an image: its poster frame can.
    if (kind === "video" && preview.blob) {
      patch.previewUrl = URL.createObjectURL(preview.blob);
      objectUrls.push(patch.previewUrl);
    }
    handlers.onPreview?.(id, patch);
  }

  const folder = `users/${handlers.userId}/${id}`;
  const pathname = `${folder}/${sanitizeUploadName(file.name, mimeType)}`;
  const fileToken = await requestClientToken(
    pathname,
    { kind: "file", mimeType, size: file.size },
    true,
    signal,
  );
  const uploaded = await put(pathname, file, {
    access: "public",
    token: fileToken,
    contentType: mimeType,
    multipart: true,
    abortSignal: signal,
    onUploadProgress: ({ percentage }) =>
      handlers.onProgress(id, Math.min(99, Math.round(percentage))),
  });

  // The preview is a nicety: when it can't be stored, the pearl goes
  // without one (the card draws the file itself).
  let remotePreviewUrl: string | null = null;
  if (preview.blob) {
    try {
      // WebP, or JPEG where the browser can't encode WebP (`makePreview`).
      const previewType = preview.blob.type;
      const previewPath = `${folder}/preview.${PREVIEW_MIME_EXTENSIONS[previewType]}`;
      const previewToken = await requestClientToken(
        previewPath,
        { kind: "preview", mimeType: previewType, size: preview.blob.size },
        false,
        signal,
      );
      const stored = await put(previewPath, preview.blob, {
        access: "public",
        token: previewToken,
        contentType: previewType,
        abortSignal: signal,
      });
      remotePreviewUrl = stored.url;
    } catch {
      remotePreviewUrl = null;
    }
  }

  const body: RowBody = {
    upload: {
      url: uploaded.url,
      previewUrl: remotePreviewUrl,
      name: file.name,
      mimeType,
      width: preview.width,
      height: preview.height,
      // Whole seconds, as the row requires (`makePreview` rounds already).
      duration: roundDuration(preview.duration),
    },
  };
  if (handlers.folderId) body.folderId = handlers.folderId;
  return body;
}

/**
 * Toasts what the whole batch needs to know; returns the item's message and
 * whether it was toasted (now or earlier in the batch).
 */
function failureMessage(
  error: unknown,
  file: File,
  batch: Batch,
): { message: string; toasted: boolean } {
  const fallback = `Couldn't upload ${file.name}`;
  if (!(error instanceof UploadRequestError)) {
    return { message: fallback, toasted: false };
  }

  const stopsQueue =
    (error.status === 403 && error.code === "LIMIT_REACHED") ||
    (error.status === 503 && error.code === "UPLOADS_UNAVAILABLE");
  if (stopsQueue) {
    const message =
      error.status === 503 ? UNAVAILABLE_MESSAGE : error.message || fallback;
    batch.cancelled = true;
    if (!batch.toasted) {
      batch.toasted = true;
      toast.error(message);
    }
    return { message, toasted: true };
  }
  if (error.status === 429) {
    // One toast however many files a batch has rate-limited.
    const message = rateLimitedMessage(error.retryAfter);
    toast.error(message, { id: "upload-rate-limited" });
    return { message, toasted: true };
  }
  return { message: error.message || fallback, toasted: false };
}

async function runBatch(files: QueuedFile[], handlers: UploadHandlers) {
  const batch: Batch = { cancelled: false, toasted: false, uploaded: 0 };
  try {
    // Every file takes its place in line now, so they start in order. One
    // file throwing never ends the others.
    await Promise.allSettled(
      files.map(async (queued) => {
        await acquireSlot();
        try {
          if (!batch.cancelled && !handlers.signal?.aborted) {
            await uploadOne(queued, handlers, batch);
          }
        } finally {
          releaseSlot();
        }
      }),
    );
  } finally {
    handlers.onBatchDone({ uploaded: batch.uploaded });
  }
}

/**
 * Turns files into pearls: each is validated (a rejection toasts why), then
 * the rest upload `MAX_CONCURRENT_UPLOADS` at a time, in order. Per file: its
 * pending item, its preview, the file and the preview to Blob, then
 * `POST /api/uploads { upload }`. A limit (or uploads being off) toasts once
 * and stops the files not yet started; any other failure fails that file
 * only.
 */
export async function uploadFiles(
  files: File[],
  handlers: UploadHandlers,
): Promise<void> {
  const queued: QueuedFile[] = [];
  for (const file of files) {
    const check = validateUploadFile(file);
    if (!check.ok) {
      toast.error(check.message);
      continue;
    }
    const id = newUploadId();
    queued.push({ id, file, mimeType: check.mimeType });
    handlers.onQueued?.(id, file);
  }
  await runBatch(queued, handlers);
}

/**
 * Retry: the kept file runs again under the same id (same item, same slot).
 * When its bytes reached Blob, its row is sent again first (the same pearl
 * if the first one was saved), and only a row refused for its blobs
 * uploads them again. False when the file is no longer kept.
 */
export async function retryUpload(
  id: string,
  handlers: UploadHandlers,
): Promise<boolean> {
  const entry = kept.get(id);
  if (!entry) return false;
  await runBatch(
    [{ id, file: entry.file, mimeType: entry.mimeType }],
    handlers,
  );
  return true;
}

/** DOM event the entry points (+ menu, drop, paste) use to hand files to the page. */
export const UPLOAD_FILES_EVENT = "purl:upload-files";

/**
 * Asks the mounted page (`HomeShell`) to upload `files`. Returns false when
 * no page handled it.
 */
export function requestUploadFiles(files: File[]): boolean {
  const event = new CustomEvent<File[]>(UPLOAD_FILES_EVENT, {
    detail: files,
    cancelable: true,
  });
  return !window.dispatchEvent(event);
}

/** Where a file for an idea's text, once in Blob, gets its row. */
const IDEA_FILE_ROUTE = "/api/ideas/files";

/**
 * Uploads one file for an idea's text (not a pearl: no preview is stored,
 * and the feed never shows it): its size and length are read, the file goes
 * to Blob under `users/<userId>/<id>/`, then `POST /api/ideas/files` records
 * it. Shares the upload slots with pearls' uploads. `file` has passed
 * `validateUploadFile` (`mimeType` is its answer). Throws an `Error` whose
 * message the caller shows (a 429's says how long to wait).
 */
export async function uploadIdeaFile(
  file: File,
  mimeType: string,
  opts: { userId: string; signal?: AbortSignal; onProgress?(progress: number): void },
): Promise<IdeaFileInfo> {
  await acquireSlot();
  try {
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const preview = await makePreview(file, mimeType);
    const pathname = `users/${opts.userId}/${newUploadId()}/${sanitizeUploadName(file.name, mimeType)}`;
    const token = await requestClientToken(
      pathname,
      { kind: "file", mimeType, size: file.size, forIdea: true },
      true,
      opts.signal,
    );
    const uploaded = await put(pathname, file, {
      access: "public",
      token,
      contentType: mimeType,
      multipart: true,
      abortSignal: opts.signal,
      onUploadProgress: ({ percentage }) =>
        opts.onProgress?.(Math.min(99, Math.round(percentage))),
    });
    const res = await fetch(IDEA_FILE_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file: {
          url: uploaded.url,
          mimeType,
          width: preview.width,
          height: preview.height,
          duration: roundDuration(preview.duration),
        },
      }),
      signal: opts.signal,
    });
    if (!res.ok) throw await readError(res);
    const data = (await res.json()) as { file?: IdeaFileInfo };
    if (!data.file || typeof data.file.url !== "string") {
      throw new UploadRequestError(res.status, "");
    }
    return data.file;
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    throw new Error(ideaFileFailure(error, file));
  } finally {
    releaseSlot();
  }
}

function ideaFileFailure(error: unknown, file: File): string {
  const fallback = `Couldn't upload ${file.name}`;
  if (!(error instanceof UploadRequestError)) return fallback;
  if (error.status === 503 && error.code === "UPLOADS_UNAVAILABLE") {
    return UNAVAILABLE_MESSAGE;
  }
  if (error.status === 429) return rateLimitedMessage(error.retryAfter);
  return error.message || fallback;
}
