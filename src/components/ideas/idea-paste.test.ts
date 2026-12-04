import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { SaveLinkResult } from "@/lib/save-link";
import type { UploadHandlers } from "@/lib/save-uploads";

const toastMock = vi.hoisted(() => ({
  error: vi.fn(),
  warning: vi.fn(),
  success: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

const saveLinkMock = vi.hoisted(() =>
  vi.fn<(url: string, opts?: unknown) => Promise<SaveLinkResult>>(),
);
vi.mock("@/lib/save-link", () => ({ saveLink: saveLinkMock }));

const uploadMock = vi.hoisted(() => ({
  uploadFiles: vi.fn<(files: File[], h: UploadHandlers) => Promise<void>>(),
  forgetUpload: vi.fn(),
}));
vi.mock("@/lib/save-uploads", () => uploadMock);

import { ideaExtensions } from "@/components/ideas/idea-extensions";
import { handleIdeaDrop, handleIdeaPaste } from "@/components/ideas/idea-paste";
import { pendingChipsPlugin } from "@/lib/idea-pending-chips";
import { MENTION_NODE, parseIdeaDoc, ideaDocForSave } from "@/lib/ideas-shared";
import { MAX_PASTED_URLS } from "@/lib/limits";
import { TOO_MANY_PASTED_URLS_MESSAGE } from "@/lib/pasted-urls";
import { UPLOADS_UNAVAILABLE_MESSAGE } from "@/lib/upload-picker";

const schema = getSchema(
  ideaExtensions({ suggestion: {}, paste: { userId: "u1", uploadsEnabled: true } }),
);
const ctx = { userId: "u1", uploadsEnabled: true };

/** Just enough of a Tiptap editor: its state, dispatch and view. */
function fakeEditor(text = "", dragging: unknown = null) {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }],
  });
  let state = EditorState.create({ schema, doc, plugins: [pendingChipsPlugin()] });
  state = state.apply(
    state.tr.setSelection(TextSelection.atEnd(state.doc)),
  );
  const editor = {
    isDestroyed: false,
    get state() {
      return state;
    },
    view: {
      dom: {},
      dragging,
      dispatch: (tr: Transaction) => {
        state = state.apply(tr);
      },
      posAtCoords: () => ({ pos: 1, inside: -1 }),
    },
  };
  return editor as unknown as Editor & { state: EditorState };
}

function clipboard(data: Record<string, string>, files: File[] = []) {
  return {
    files,
    getData: (type: string) => data[type] ?? "",
  };
}

const paste = (data: Record<string, string>, files?: File[]) =>
  ({ clipboardData: clipboard(data, files), target: null }) as unknown as ClipboardEvent;

type Inline = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: unknown[] };
const inline = (editor: Editor): Inline[] =>
  editor.state.doc.toJSON().content[0].content ?? [];
const chips = (editor: Editor) => inline(editor).filter((n) => n.type === MENTION_NODE);

/** Lets every pending promise (saves, lookups) run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function stubLinkLookup(titles: Record<string, string | null>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const id = decodeURIComponent(url.split("/").pop() ?? "");
      const title = titles[id];
      if (title === null || title === undefined) return new Response("{}", { status: 500 });
      return new Response(
        JSON.stringify({
          id,
          url: `https://saved.test/${id}`,
          title,
          favicon: "",
          contentType: "WEB",
          upload: false,
        }),
        { status: 200 },
      );
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("pasting URLs", () => {
  it("inserts a pending chip per URL, then sets each one's id and title", async () => {
    stubLinkLookup({ l1: "First", l2: "Second" });
    let n = 0;
    saveLinkMock.mockImplementation(async () => ({ id: `l${++n}` }));
    const editor = fakeEditor("see ");

    expect(
      handleIdeaPaste(editor, paste({ "text/plain": "https://a.test/1\nhttps://b.test/2" }), ctx),
    ).toBe(true);
    expect(chips(editor).map((c) => c.attrs)).toEqual([
      { kind: "link", id: null, label: "https://a.test/1", url: "https://a.test/1" },
      { kind: "link", id: null, label: "https://b.test/2", url: "https://b.test/2" },
    ]);

    await flush();
    expect(saveLinkMock.mock.calls.map(([url]) => url)).toEqual([
      "https://a.test/1",
      "https://b.test/2",
    ]);
    expect(chips(editor).map((c) => [c.attrs?.id, c.attrs?.label])).toEqual([
      ["l1", "First"],
      ["l2", "Second"],
    ]);
    expect(parseIdeaDoc(editor.state.doc.toJSON())).not.toBeNull();
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("resolves the right chip when the same URL is pasted twice", async () => {
    stubLinkLookup({});
    const resolvers: ((r: SaveLinkResult) => void)[] = [];
    saveLinkMock.mockImplementation(
      () => new Promise<SaveLinkResult>((resolve) => resolvers.push(resolve)),
    );
    const editor = fakeEditor();
    handleIdeaPaste(editor, paste({ "text/plain": "https://a.test/" }), ctx);
    handleIdeaPaste(editor, paste({ "text/plain": "https://a.test/" }), ctx);
    expect(chips(editor)).toHaveLength(2);
    resolvers[1]({ id: "second" });
    await flush();
    // The lookup failed: the URL stays the label, the id is still set.
    // The second paste's chip follows the first one in the text.
    expect(chips(editor).map((c) => c.attrs?.id)).toEqual([null, "second"]);
    expect(chips(editor)[1].attrs?.label).toBe("https://a.test/");
  });

  it("falls back to linked text for a failed link and toasts the count once", async () => {
    stubLinkLookup({ l1: "One" });
    saveLinkMock
      .mockResolvedValueOnce({ id: "l1" })
      .mockResolvedValueOnce({ error: "nope" })
      .mockResolvedValueOnce({ id: "l1" });
    const editor = fakeEditor();
    handleIdeaPaste(
      editor,
      paste({ "text/plain": "https://a.test/ https://b.test/ https://c.test/" }),
      ctx,
    );
    await flush();
    const nodes = inline(editor);
    expect(nodes.find((n) => n.type === "text" && n.text === "https://b.test/")).toMatchObject({
      marks: [{ type: "link", attrs: { href: "https://b.test/" } }],
    });
    expect(chips(editor)).toHaveLength(2);
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledWith("Saved 2 of 3 links. 1 couldn’t be saved.");
  });

  it("turns the links the save limit stopped back into text", async () => {
    stubLinkLookup({ l1: "One" });
    saveLinkMock
      .mockResolvedValueOnce({ id: "l1" })
      .mockResolvedValueOnce({ error: "limit", limit: true });
    const editor = fakeEditor();
    handleIdeaPaste(
      editor,
      paste({ "text/plain": "https://a.test/ https://b.test/ https://c.test/" }),
      ctx,
    );
    await flush();
    expect(saveLinkMock).toHaveBeenCalledTimes(2);
    expect(chips(editor).map((c) => c.attrs?.id)).toEqual(["l1"]);
    const texts = inline(editor).filter((n) => n.marks);
    expect(texts.map((n) => n.text)).toEqual(["https://b.test/", "https://c.test/"]);
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
  });

  it("a single failed URL becomes text, with saveLink's own toast only", async () => {
    saveLinkMock.mockResolvedValueOnce({ error: "Unable" });
    const editor = fakeEditor();
    handleIdeaPaste(editor, paste({ "text/plain": "https://a.test/" }), ctx);
    await flush();
    expect(saveLinkMock).toHaveBeenCalledWith("https://a.test/");
    expect(chips(editor)).toHaveLength(0);
    expect(inline(editor)[0]).toMatchObject({ text: "https://a.test/" });
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("leaves the chip's deletion alone when its save lands later", async () => {
    stubLinkLookup({ l1: "One" });
    let resolve!: (r: SaveLinkResult) => void;
    saveLinkMock.mockImplementation(() => new Promise((r) => (resolve = r)));
    const editor = fakeEditor();
    handleIdeaPaste(editor, paste({ "text/plain": "https://a.test/" }), ctx);
    editor.view.dispatch(editor.state.tr.delete(1, 2));
    const before = editor.state.doc.toJSON();
    resolve({ id: "l1" });
    await flush();
    expect(editor.state.doc.toJSON()).toEqual(before);
    expect(saveLinkMock).toHaveBeenCalledTimes(1);
  });

  it("leaves prose with URLs, and copied chips, to the editor", () => {
    const editor = fakeEditor();
    expect(
      handleIdeaPaste(editor, paste({ "text/plain": "read https://a.test/ later" }), ctx),
    ).toBe(false);
    expect(
      handleIdeaPaste(
        editor,
        paste({
          "text/plain": "https://a.test/",
          "text/html": `<span data-type="${MENTION_NODE}" data-id="l1">@A</span>`,
        }),
        ctx,
      ),
    ).toBe(false);
    expect(handleIdeaPaste(editor, paste({ "text/plain": "" }), ctx)).toBe(false);
    expect(saveLinkMock).not.toHaveBeenCalled();
    expect(chips(editor)).toHaveLength(0);
  });

  it("refuses more than the paste limit, inserting nothing", () => {
    const urls = Array.from({ length: MAX_PASTED_URLS + 1 }, (_, i) => `https://a.test/${i}`);
    const editor = fakeEditor();
    expect(handleIdeaPaste(editor, paste({ "text/plain": urls.join("\n") }), ctx)).toBe(true);
    expect(toastMock.error).toHaveBeenCalledWith(TOO_MANY_PASTED_URLS_MESSAGE);
    expect(chips(editor)).toHaveLength(0);
    expect(saveLinkMock).not.toHaveBeenCalled();
  });
});

describe("pasting and dropping files", () => {
  const png = (name: string) => new File([new Uint8Array(4)], name, { type: "image/png" });

  /** `uploadFiles` that queues every file, then hands back its handlers. */
  function captureUploads() {
    let handlers!: UploadHandlers;
    const ids: string[] = [];
    uploadMock.uploadFiles.mockImplementation((files, h) => {
      handlers = h;
      files.forEach((file, i) => {
        ids.push(`up${i}`);
        h.onQueued?.(`up${i}`, file);
      });
      return Promise.resolve();
    });
    return { handlers: () => handlers, ids };
  }

  it("with uploads off, toasts and inserts nothing", () => {
    const editor = fakeEditor();
    expect(
      handleIdeaPaste(editor, paste({}, [png("a.png")]), { ...ctx, uploadsEnabled: false }),
    ).toBe(true);
    expect(toastMock.error).toHaveBeenCalledWith(UPLOADS_UNAVAILABLE_MESSAGE);
    expect(uploadMock.uploadFiles).not.toHaveBeenCalled();
    expect(chips(editor)).toHaveLength(0);
  });

  it("leaves copied text with an image rendering of it (Office) to the editor", () => {
    captureUploads();
    const editor = fakeEditor();
    expect(
      handleIdeaPaste(
        editor,
        paste({ "text/html": "<p>Hello</p>", "text/plain": "Hello" }, [png("image.png")]),
        ctx,
      ),
    ).toBe(false);
    expect(uploadMock.uploadFiles).not.toHaveBeenCalled();
  });

  it("uploads an image with no text, or with only its file name", () => {
    captureUploads();
    const editor = fakeEditor();
    expect(handleIdeaPaste(editor, paste({}, [png("a.png")]), ctx)).toBe(true);
    expect(
      handleIdeaPaste(editor, paste({ "text/plain": "b.png" }, [png("b.png")]), ctx),
    ).toBe(true);
    expect(uploadMock.uploadFiles).toHaveBeenCalledTimes(2);
    expect(chips(editor)).toHaveLength(2);
  });

  it("uploads a non-image file even with text beside it", () => {
    captureUploads();
    const editor = fakeEditor();
    const audio = new File([new Uint8Array(4)], "a.mp3", { type: "audio/mpeg" });
    expect(
      handleIdeaPaste(editor, paste({ "text/html": "<p>Hello</p>" }, [audio]), ctx),
    ).toBe(true);
    expect(uploadMock.uploadFiles).toHaveBeenCalledTimes(1);
  });

  it("shows a chip per file, resolving same-name files separately", async () => {
    const up = captureUploads();
    const editor = fakeEditor();
    handleIdeaPaste(editor, paste({ "text/plain": "a.png" }, [png("a.png"), png("a.png")]), ctx);
    expect(chips(editor).map((c) => c.attrs)).toEqual([
      { kind: "link", id: null, label: "a.png", url: null },
      { kind: "link", id: null, label: "a.png", url: null },
    ]);
    expect(uploadMock.uploadFiles.mock.calls[0][1].userId).toBe("u1");
    expect(uploadMock.uploadFiles.mock.calls[0][1].folderId).toBeUndefined();
    // Saved now: only the upload chips' transient state is left out.
    expect(parseIdeaDoc(ideaDocForSave(editor.state.doc.toJSON()))).not.toBeNull();

    const h = up.handlers();
    await h.onDone("up1", {
      id: "p2",
      title: "a",
      url: "https://blob.test/a.png",
      favicon: "",
      contentType: "IMAGE",
      upload: true,
    } as never);
    h.onError("up0", "Couldn't upload a.png", { toasted: false });
    h.onBatchDone({ uploaded: 1 });

    expect(chips(editor).map((c) => c.attrs)).toEqual([
      { kind: "link", id: "p2", label: "a", url: "https://blob.test/a.png" },
    ]);
    expect(toastMock.error).toHaveBeenCalledWith("Couldn't upload a.png");
    expect(uploadMock.forgetUpload).toHaveBeenCalledWith("up0");
  });

  it("doesn't toast an error the batch already toasted, and drops chips never started", () => {
    const up = captureUploads();
    const editor = fakeEditor();
    handleIdeaPaste(editor, paste({}, [png("a.png"), png("b.png"), png("c.png")]), ctx);
    const h = up.handlers();
    h.onError("up0", "Your storage is full", { toasted: true });
    h.onBatchDone({ uploaded: 0 });
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(chips(editor)).toHaveLength(0);
  });

  it("drops files at the drop point; an internal drag is the editor's", () => {
    captureUploads();
    const editor = fakeEditor("abc");
    const drop = {
      dataTransfer: clipboard({}, [png("a.png")]),
      clientX: 0,
      clientY: 0,
      target: null,
      preventDefault: vi.fn(),
    } as unknown as DragEvent;
    expect(handleIdeaDrop(editor, drop, ctx)).toBe(true);
    // posAtCoords says 1: before "abc".
    expect(inline(editor)[0].type).toBe(MENTION_NODE);

    const moving = fakeEditor("abc", { slice: null, move: true });
    expect(handleIdeaDrop(moving, drop, ctx)).toBe(false);

    // Outside the text: ignored, nothing inserted at the selection.
    const outside = fakeEditor("abc");
    (outside.view as unknown as { posAtCoords: () => null }).posAtCoords = () => null;
    expect(handleIdeaDrop(outside, drop, ctx)).toBe(false);
    expect(chips(outside)).toHaveLength(0);
  });
});
