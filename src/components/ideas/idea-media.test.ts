import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSchema, type Editor } from "@tiptap/core";
import { history, redo, undo } from "@tiptap/pm/history";
import { EditorState, TextSelection, type Plugin, type Transaction } from "@tiptap/pm/state";
import type { IdeaFileInfo } from "@/lib/ideas-shared";

const toastMock = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const uploadMock = vi.hoisted(() => ({
  uploadIdeaFile: vi.fn<(file: File, mime: string, opts: { userId: string; signal?: AbortSignal }) => Promise<IdeaFileInfo>>(),
}));
vi.mock("@/lib/save-uploads", () => uploadMock);

import { ideaExtensions } from "@/components/ideas/idea-extensions";
import {
  hasUploadingMedia,
  htmlHasText,
  ideaUploadsPlugin,
  imageBoxStyle,
  insertIdeaFiles,
  mediaSize,
} from "@/components/ideas/idea-media";
import { ideaDocForSave, parseIdeaDoc } from "@/lib/ideas-shared";
import { UPLOADS_UNAVAILABLE_MESSAGE } from "@/lib/upload-picker";

const schema = getSchema(
  ideaExtensions({ suggestion: {}, paste: { userId: "u1", uploadsEnabled: true } }),
);
const ctx = { userId: "u1", uploadsEnabled: true };

function fakeEditor(text = "abc", plugins: Plugin[] = []) {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });
  let state = EditorState.create({ schema, doc, plugins });
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  const listeners = new Map<string, () => void>();
  return {
    isDestroyed: false,
    get state() {
      return state;
    },
    view: { dispatch: (tr: Transaction) => (state = state.apply(tr)) },
    on: (name: string, fn: () => void) => listeners.set(name, fn),
    off: (name: string) => listeners.delete(name),
    listeners,
  } as unknown as Editor & { state: EditorState; listeners: Map<string, () => void> };
}

const types = (editor: Editor) =>
  (editor.state.doc.toJSON().content as { type: string }[]).map((n) => n.type);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const file = (name: string, type: string) => new File([new Uint8Array(4)], name, { type });
const B = "https://x.public.blob.vercel-storage.com/users/u1/c1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:local", revokeObjectURL: vi.fn() }));
});

describe("insertIdeaFiles", () => {
  it("adds a block per file, uploading, then points each at its stored file", async () => {
    let finish!: (info: IdeaFileInfo) => void;
    uploadMock.uploadIdeaFile
      .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce({ url: `${B}/a.mp3`, mimeType: "audio/mpeg", width: null, height: null, duration: 3 });
    const editor = fakeEditor();
    insertIdeaFiles(editor, [file("a.png", "image/png"), file("a.mp3", "audio/mpeg")], ctx);

    expect(types(editor)).toEqual(["paragraph", "image", "audio"]);
    expect(hasUploadingMedia(editor.state.doc)).toBe(true);
    // Saved meanwhile: the image still uploading is left out, the doc valid.
    await flush();
    const saved = ideaDocForSave(editor.state.doc.toJSON());
    expect(saved.content?.map((n) => n.type)).toEqual(["paragraph", "audio"]);
    expect(parseIdeaDoc(saved)).not.toBeNull();

    finish({ url: `${B}/a.png`, mimeType: "image/png", width: 4, height: 3, duration: null });
    await flush();
    const image = editor.state.doc.toJSON().content[1];
    expect(image.attrs).toMatchObject({ src: `${B}/a.png`, alt: "a.png", width: 4, height: 3, uploadId: null });
    expect(hasUploadingMedia(editor.state.doc)).toBe(false);
    expect(uploadMock.uploadIdeaFile.mock.calls[0][2].userId).toBe("u1");
  });

  it("a file undone while it uploads and redone afterwards points at its stored file", async () => {
    let finish!: (info: IdeaFileInfo) => void;
    uploadMock.uploadIdeaFile.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const editor = fakeEditor("abc", [history(), ideaUploadsPlugin()]);
    const run = (command: typeof undo) =>
      command(editor.state, (tr) => editor.view.dispatch(tr));
    insertIdeaFiles(editor, [file("a.png", "image/png")], ctx);
    expect(run(undo)).toBe(true);
    expect(types(editor)).toEqual(["paragraph"]);

    finish({ url: `${B}/a.png`, mimeType: "image/png", width: 4, height: 3, duration: null });
    await flush();
    expect(run(redo)).toBe(true);

    expect(editor.state.doc.toJSON().content[1].attrs).toMatchObject({
      src: `${B}/a.png`,
      uploadId: null,
      width: 4,
      height: 3,
    });
    expect(hasUploadingMedia(editor.state.doc)).toBe(false);
  });

  it("a landed file undone and redone keeps its stored file", async () => {
    uploadMock.uploadIdeaFile.mockResolvedValueOnce({
      url: `${B}/a.png`, mimeType: "image/png", width: 4, height: 3, duration: null,
    });
    const editor = fakeEditor("abc", [history(), ideaUploadsPlugin()]);
    const run = (command: typeof undo) =>
      command(editor.state, (tr) => editor.view.dispatch(tr));
    insertIdeaFiles(editor, [file("a.png", "image/png")], ctx);
    await flush();
    run(undo);
    run(redo);
    expect(editor.state.doc.toJSON().content[1].attrs).toMatchObject({
      src: `${B}/a.png`,
      uploadId: null,
    });
  });

  it("a failed file undone and redone goes away again", async () => {
    let fail!: (error: Error) => void;
    uploadMock.uploadIdeaFile.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    const editor = fakeEditor("abc", [history(), ideaUploadsPlugin()]);
    const run = (command: typeof undo) =>
      command(editor.state, (tr) => editor.view.dispatch(tr));
    insertIdeaFiles(editor, [file("a.png", "image/png")], ctx);
    run(undo);
    fail(new Error("Your storage is full"));
    await flush();
    run(redo);
    expect(types(editor)).toEqual(["paragraph"]);
  });

  it("removes a failed file's block and toasts why", async () => {
    uploadMock.uploadIdeaFile.mockRejectedValue(new Error("Your storage is full"));
    const editor = fakeEditor();
    insertIdeaFiles(editor, [file("a.mp4", "video/mp4")], ctx);
    expect(types(editor)).toEqual(["paragraph", "video"]);
    await flush();
    expect(types(editor)).toEqual(["paragraph"]);
    expect(toastMock.error).toHaveBeenCalledWith("Your storage is full");
  });

  it("refuses unsupported files, and everything with uploads off", () => {
    const editor = fakeEditor();
    insertIdeaFiles(editor, [file("a.heic", "image/heic")], ctx);
    expect(toastMock.error).toHaveBeenCalledWith(expect.stringMatching(/^a.heic isn't a supported/));
    insertIdeaFiles(editor, [file("a.png", "image/png")], { ...ctx, uploadsEnabled: false });
    expect(toastMock.error).toHaveBeenCalledWith(UPLOADS_UNAVAILABLE_MESSAGE);
    expect(types(editor)).toEqual(["paragraph"]);
    expect(uploadMock.uploadIdeaFile).not.toHaveBeenCalled();
  });

  it("aborts uploads when the editor goes, quietly", async () => {
    let signal!: AbortSignal;
    uploadMock.uploadIdeaFile.mockImplementation(
      (_f, _m, opts) =>
        new Promise((_resolve, reject) => {
          signal = opts.signal!;
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const editor = fakeEditor();
    insertIdeaFiles(editor, [file("a.png", "image/png")], ctx);
    editor.listeners.get("destroy")?.();
    await flush();
    expect(signal.aborted).toBe(true);
    expect(toastMock.error).not.toHaveBeenCalled();
  });
});

describe("htmlHasText", () => {
  it("is true for words, false for an image's own HTML", () => {
    expect(htmlHasText("<p>Hello</p>")).toBe(true);
    expect(htmlHasText('<meta charset="utf-8"><img src="https://a.test/a.png">')).toBe(false);
    expect(htmlHasText("<style>p{}</style>&nbsp;")).toBe(false);
  });
});

describe("mediaSize", () => {
  it("reads a positive width and height, numbers or numeric strings", () => {
    expect(mediaSize({ width: 640, height: 360 })).toEqual({ width: 640, height: 360 });
    expect(mediaSize({ width: "640", height: "360" })).toEqual({ width: 640, height: 360 });
  });

  it("is null for a missing, zero or junk size", () => {
    expect(mediaSize({})).toBeNull();
    expect(mediaSize({ width: 640, height: null })).toBeNull();
    expect(mediaSize({ width: 0, height: 360 })).toBeNull();
    expect(mediaSize({ width: "auto", height: 360 })).toBeNull();
  });
});

describe("imageBoxStyle", () => {
  it("reserves the image's box at its ratio, capped by its width, the column and the screen", () => {
    expect(imageBoxStyle({ width: 200, height: 4000 })).toBe(
      "aspect-ratio: 200 / 4000; width: min(100%, 200px, 70vh * 0.05)",
    );
  });

  it("reserves nothing without a size", () => {
    expect(imageBoxStyle({ width: null, height: null })).toBe("");
  });
});
