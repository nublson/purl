import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IdeaDoc, IdeaEdit } from "@/lib/ideas-shared";
import { draftKey, readDraft, writeDraft } from "@/lib/idea-draft";
import { LINKS_CLIENT_ORIGIN } from "@/lib/links-origin";
import { LINKS_ORIGIN_HEADER } from "@/lib/realtime-constants";
import {
  AUTOSAVE_DEBOUNCE_MS,
  createIdeaSaver,
  SAVE_FAILED_MESSAGE,
  type IdeaSaverOptions,
} from "@/lib/idea-saver";

const doc = (text: string): IdeaDoc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
/** What the page schedules: a title and the text (a string is one paragraph). */
const e = (x: string | IdeaDoc, title: string | null = null): IdeaEdit => ({
  title,
  content: typeof x === "string" ? doc(x) : x,
});

type Call = {
  url: string;
  method: string;
  keepalive: boolean;
  body: string;
  headers: Headers;
};
type Pending = { call: Call; resolve(r: Response): void; reject(e: unknown): void };

function res(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function setup(over: Partial<IdeaSaverOptions> = {}) {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  const calls: Pending[] = [];
  const fetchMock = vi.fn((url: string, init: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      calls.push({
        call: {
          url,
          method: init.method as string,
          keepalive: !!init.keepalive,
          body: init.body as string,
          headers: new Headers(init.headers),
        },
        resolve,
        reject,
      });
    });
  });
  const onStatus = vi.fn();
  const onCreated = vi.fn();
  const saver = createIdeaSaver({
    ownerId: "u1",
    ideaId: "i1",
    baseUpdatedAt: 100,
    onCreated,
    onStatus,
    fetch: fetchMock as unknown as typeof fetch,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    storage,
    ...over,
  });
  return { saver, storage, calls, onStatus, onCreated };
}

const tick = () => vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("idea saver", () => {
  it("a late answer after the page is gone keeps the reopened page's newer draft", async () => {
    const { saver, storage, calls } = setup();
    saver.schedule(e("old"));
    await tick();
    expect(calls).toHaveLength(1);
    saver.dispose();
    // The idea reopened on another page, which wrote newer text.
    writeDraft(
      draftKey("u1", "i1"),
      { content: doc("newer"), editedAt: 2, baseUpdatedAt: 100, inFlight: null },
      storage,
    );
    calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
    await settle();
    expect(readDraft(draftKey("u1", "i1"), storage)?.content).toEqual(doc("newer"));
  });

  it("(a) keeps the draft until the answer covers the latest text, re-based", async () => {
    const { saver, storage, calls } = setup();
    saver.schedule(e("A"));
    await tick();
    expect(calls).toHaveLength(1);
    saver.schedule(e("B"));
    calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
    await settle();
    // A confirmed, B not yet: draft stays, re-based on A's answer.
    const d = readDraft(draftKey("u1", "i1"), storage);
    expect(d?.content).toEqual(doc("B"));
    expect(d?.baseUpdatedAt).toBe(200);
    await tick();
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1].call.body).content).toEqual(doc("B"));
    calls[1].resolve(res(200, { idea: { id: "i1", updatedAt: 300 } }));
    await settle();
    expect(readDraft(draftKey("u1", "i1"), storage)).toBeNull();
  });

  it("(b) new idea: one POST, then a PATCH; the new draft moves to the id key", async () => {
    const { saver, storage, calls, onCreated } = setup({
      ideaId: null,
      baseUpdatedAt: null,
    });
    saver.schedule(e("one"));
    await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0].call.method).toBe("POST");
    saver.schedule(e("one two"));
    await tick();
    expect(calls).toHaveLength(1); // still the one POST in flight
    calls[0].resolve(res(201, { idea: { id: "n1", updatedAt: 500 } }));
    await settle();
    expect(onCreated).toHaveBeenCalledWith("n1", null);
    expect(readDraft(draftKey("u1", "new"), storage)).toBeNull();
    expect(readDraft(draftKey("u1", "n1"), storage)?.content).toEqual(doc("one two"));
    expect(calls).toHaveLength(2);
    expect(calls[1].call.method).toBe("PATCH");
    expect(calls[1].call.url).toBe("/api/ideas/n1");
    calls[1].resolve(res(200, { idea: { id: "n1", updatedAt: 600 } }));
    await settle();
    expect(readDraft(draftKey("u1", "n1"), storage)).toBeNull();
    expect(calls.filter((c) => c.call.method === "POST")).toHaveLength(1);
  });

  it("strips transient chips before the draft, the request and the keepalive", async () => {
    const { saver, storage, calls } = setup();
    const url = "https://a.test/x";
    const withChips: IdeaDoc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "A " },
            { type: "purlMention", attrs: { kind: "link", id: null, label: "a.png", url: null } },
            { type: "purlMention", attrs: { kind: "link", id: null, label: url, url } },
          ],
        },
      ],
    };
    const stripped: IdeaDoc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "A " },
            { type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] },
          ],
        },
      ],
    };
    saver.schedule(e(withChips));
    expect(readDraft(draftKey("u1", "i1"), storage)?.content).toEqual(stripped);
    await tick();
    expect(JSON.parse(calls[0].call.body).content).toEqual(stripped);
    // In flight: the draft's inFlight copy is the stripped one too.
    const edited = JSON.parse(JSON.stringify(withChips).replace('"A "', '"B "')) as IdeaDoc;
    const editedStripped = JSON.parse(JSON.stringify(stripped).replace('"A "', '"B "'));
    saver.schedule(e(edited));
    expect(readDraft(draftKey("u1", "i1"), storage)?.inFlight).toEqual(e(stripped));
    expect(readDraft(draftKey("u1", "i1"), storage)?.content).toEqual(editedStripped);
    saver.flushOnHide();
    expect(calls[1].call.keepalive).toBe(true);
    expect(JSON.parse(calls[1].call.body).content).toEqual(editedStripped);
    expect(calls.some((c) => c.call.body.includes('"id":null'))).toBe(false);
  });

  it("sends nothing when the stripped document hasn't changed", async () => {
    const { saver, calls } = setup();
    const base = doc("A");
    saver.schedule(e(base));
    await tick();
    expect(calls).toHaveLength(1);
    calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
    await settle();
    // An upload chip appears: stripped, it's the same text.
    const p0 = base.content![0];
    saver.schedule(
      e({
        type: "doc",
        content: [
          {
            ...p0,
            content: [
              ...p0.content!,
              { type: "purlMention", attrs: { kind: "link", id: null, label: "a.png", url: null } },
            ],
          },
        ],
      }),
    );
    await tick();
    expect(calls).toHaveLength(1);
    // A real edit still saves.
    saver.schedule(e("AB"));
    await tick();
    expect(calls).toHaveLength(2);
  });

  it("passes the created idea's title to onCreated", async () => {
    const { saver, calls, onCreated } = setup({ ideaId: null, baseUpdatedAt: null });
    saver.schedule(e("Plan"));
    await tick();
    calls[0].resolve(res(201, { idea: { id: "n1", title: "Plan", updatedAt: 5 } }));
    await settle();
    expect(onCreated).toHaveBeenCalledWith("n1", "Plan");
  });

  describe("clientId (one idea per new draft)", () => {
    const body = (c: { call: Call }) => JSON.parse(c.call.body);

    it("is kept in the new draft and sent with the POST", async () => {
      const { saver, calls, storage } = setup({
        ideaId: null,
        baseUpdatedAt: null,
        clientId: "c1",
      });
      saver.schedule(e("A"));
      expect(readDraft(draftKey("u1", "new"), storage)?.clientId).toBe("c1");
      await tick();
      expect(calls[0].call.method).toBe("POST");
      expect(body(calls[0])).toEqual({ content: doc("A"), title: null, clientId: "c1" });
    });

    it("is the same on every retry and on the keepalive POST", async () => {
      const { saver, calls, storage } = setup({
        ideaId: null,
        baseUpdatedAt: null,
        clientId: "c1",
      });
      saver.schedule(e("A"));
      await tick();
      calls[0].reject(new Error("offline"));
      await settle();
      saver.schedule(e("AB"));
      await tick();
      calls[1].resolve(res(500, {}));
      await settle();
      expect(readDraft(draftKey("u1", "new"), storage)?.clientId).toBe("c1");
      saver.schedule(e("ABC"));
      saver.flushOnHide();
      expect(calls).toHaveLength(3);
      expect(calls[2].call.keepalive).toBe(true);
      expect(calls.map((c) => [c.call.method, body(c).clientId])).toEqual([
        ["POST", "c1"],
        ["POST", "c1"],
        ["POST", "c1"],
      ]);
    });

    it("a retry via flush (back online) reuses it", async () => {
      const { saver, calls } = setup({ ideaId: null, baseUpdatedAt: null, clientId: "c1" });
      saver.schedule(e("A"));
      await tick();
      calls[0].reject(new Error("offline"));
      await settle();
      expect(saver.hasUnsaved()).toBe(true);
      const flushed = saver.flush();
      expect(calls).toHaveLength(2);
      calls[1].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
      await flushed;
      expect(body(calls[1]).clientId).toBe("c1");
      expect(saver.hasUnsaved()).toBe(false);
    });

    it("is dropped with the new draft once created; PATCHes don't carry it", async () => {
      const { saver, calls, storage } = setup({
        ideaId: null,
        baseUpdatedAt: null,
        clientId: "c1",
      });
      saver.schedule(e("A"));
      await tick();
      saver.schedule(e("AB"));
      calls[0].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
      await settle();
      expect(readDraft(draftKey("u1", "new"), storage)).toBeNull();
      expect(readDraft(draftKey("u1", "n1"), storage)?.clientId).toBeUndefined();
      expect(calls[1].call.method).toBe("PATCH");
      expect(body(calls[1])).toEqual({ content: doc("AB"), title: null });
    });
  });

  describe("folderId (a new idea started on a folder page)", () => {
    const body = (c: { call: Call }) => JSON.parse(c.call.body);

    it("is sent with the create, never with a PATCH", async () => {
      const { saver, calls } = setup({
        ideaId: null,
        baseUpdatedAt: null,
        clientId: "c1",
        folderId: "f1",
      });
      saver.schedule(e("A"));
      await tick();
      expect(body(calls[0])).toEqual({
        content: doc("A"),
        title: null,
        clientId: "c1",
        folderId: "f1",
      });
      saver.schedule(e("AB"));
      calls[0].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
      await settle();
      expect(calls[1].call.method).toBe("PATCH");
      expect(body(calls[1])).toEqual({ content: doc("AB"), title: null });
    });

    it("a 404 (the folder is gone or not the user's) creates it unfiled", async () => {
      const onFolderDropped = vi.fn();
      const { saver, calls, onStatus, onCreated } = setup({
        ideaId: null,
        baseUpdatedAt: null,
        clientId: "c1",
        folderId: "gone",
        onFolderDropped,
      });
      saver.schedule(e("A"));
      await tick();
      calls[0].resolve(res(404, { error: "Folder not found" }));
      await settle();
      expect(calls).toHaveLength(2);
      expect(body(calls[1])).toEqual({ content: doc("A"), title: null, clientId: "c1" });
      calls[1].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
      await settle();
      expect(onCreated).toHaveBeenCalledWith("n1", null);
      expect(onStatus).not.toHaveBeenCalledWith("error", expect.anything());
      expect(onFolderDropped).toHaveBeenCalledTimes(1);
    });
  });

  it("sends this tab's origin header on every POST and PATCH", async () => {
    const { saver, calls } = setup({ ideaId: null, baseUpdatedAt: null, clientId: "c1" });
    saver.schedule(e("A"));
    await tick();
    saver.schedule(e("AB"));
    calls[0].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
    await settle();
    await tick();
    expect(calls.map((c) => c.call.method)).toEqual(["POST", "PATCH"]);
    for (const c of calls) {
      expect(c.call.headers.get(LINKS_ORIGIN_HEADER)).toBe(LINKS_CLIENT_ORIGIN);
    }
  });

  it("never POSTs an empty new idea", async () => {
    const { saver, calls, storage } = setup({ ideaId: null, baseUpdatedAt: null });
    saver.schedule(e({ type: "doc", content: [] }));
    await tick();
    expect(calls).toHaveLength(0);
    expect(readDraft(draftKey("u1", "new"), storage)).toBeNull();
  });

  it("(c) failure keeps the draft, toasts once per streak, and retries on next schedule", async () => {
    const { saver, storage, calls, onStatus } = setup();
    saver.schedule(e("A"));
    await tick();
    calls[0].resolve(res(500, {}));
    await settle();
    expect(onStatus).toHaveBeenCalledWith("error", SAVE_FAILED_MESSAGE);
    expect(readDraft(draftKey("u1", "i1"), storage)?.content).toEqual(doc("A"));
    saver.schedule(e("AB"));
    await tick();
    expect(calls).toHaveLength(2);
    calls[1].reject(new Error("offline"));
    await settle();
    const errors = onStatus.mock.calls.filter((c) => c[0] === "error");
    expect(errors).toHaveLength(2);
    expect(errors[0][1]).toBe(SAVE_FAILED_MESSAGE);
    expect(errors[1][1]).toBeUndefined(); // same streak: no second toast
    saver.schedule(e("ABC"));
    await tick();
    calls[2].resolve(res(200, { idea: { id: "i1", updatedAt: 9 } }));
    await settle();
    expect(onStatus).toHaveBeenLastCalledWith("idle");
    expect(readDraft(draftKey("u1", "i1"), storage)).toBeNull();
  });

  it("uses the server's message for 400 and 403", async () => {
    const { saver, calls, onStatus } = setup();
    saver.schedule(e("A"));
    await tick();
    calls[0].resolve(res(403, { error: "Idea limit reached", code: "LIMIT_REACHED" }));
    await settle();
    expect(onStatus).toHaveBeenCalledWith("error", "Idea limit reached");
  });

  it("(d) pagehide with a request in flight sends the newest text with keepalive", async () => {
    const { saver, calls } = setup();
    saver.schedule(e("A"));
    await tick();
    saver.schedule(e("AB"));
    saver.flushOnHide();
    expect(calls).toHaveLength(2);
    expect(calls[1].call.method).toBe("PATCH");
    expect(calls[1].call.keepalive).toBe(true);
    expect(JSON.parse(calls[1].call.body).content).toEqual(doc("AB"));
  });

  it("(d) pagehide with the first POST in flight sends nothing extra", async () => {
    const { saver, calls } = setup({ ideaId: null, baseUpdatedAt: null });
    saver.schedule(e("A"));
    await tick();
    saver.schedule(e("AB"));
    saver.flushOnHide();
    expect(calls).toHaveLength(1);
  });

  it("(d) a body over the keepalive limit goes out as a normal fetch", async () => {
    const { saver, calls } = setup();
    saver.schedule(e("A"));
    await tick();
    saver.schedule(e("x".repeat(70_000)));
    saver.flushOnHide();
    expect(calls).toHaveLength(2);
    expect(calls[1].call.keepalive).toBe(false);
  });

  it("(e) a draft written while A is in flight records A, so a late A can't beat B", async () => {
    const { saver, storage, calls } = setup();
    saver.schedule(e("A"));
    await tick();
    saver.schedule(e("B"));
    saver.flushOnHide();
    saver.dispose();
    const d = readDraft(draftKey("u1", "i1"), storage);
    expect(d?.content).toEqual(doc("B"));
    expect(d?.baseUpdatedAt).toBe(100);
    expect(d?.inFlight).toEqual(e("A"));
    expect(calls[0].call.method).toBe("PATCH");
  });

  it("clears inFlight once the answer is processed", async () => {
    const { saver, storage, calls } = setup();
    saver.schedule(e("A"));
    await tick();
    saver.schedule(e("B"));
    calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
    await settle();
    const d = readDraft(draftKey("u1", "i1"), storage);
    expect(d?.inFlight).toBeNull();
    expect(d?.baseUpdatedAt).toBe(200);
  });

  it("gives no toast message after dispose", async () => {
    const { saver, calls, onStatus } = setup();
    saver.schedule(e("A"));
    await tick();
    saver.dispose();
    calls[0].resolve(res(500, {}));
    await settle();
    expect(onStatus).toHaveBeenCalledWith("error", undefined);
  });

  it("flushOnHide with nothing pending sends nothing and leaves no flag behind", async () => {
    const { saver, calls } = setup();
    saver.flushOnHide();
    expect(calls).toHaveLength(0);
    saver.schedule(e("A"));
    await tick();
    expect(calls[0].call.keepalive).toBe(false);
  });

  it("never calls onCreated after dispose, but still stores the id and drafts", async () => {
    const { saver, calls, onCreated, storage } = setup({ ideaId: null, baseUpdatedAt: null });
    saver.schedule(e("A"));
    await tick();
    saver.dispose();
    calls[0].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
    await settle();
    expect(onCreated).not.toHaveBeenCalled();
    expect(readDraft(draftKey("u1", "new"), storage)).toBeNull();
  });

  it("a throwing onCreated is not a save failure", async () => {
    const { saver, calls, onStatus } = setup({
      ideaId: null,
      baseUpdatedAt: null,
      onCreated: () => {
        throw new Error("boom");
      },
    });
    saver.schedule(e("A"));
    await tick();
    calls[0].resolve(res(201, { idea: { id: "n1", updatedAt: 5 } }));
    await settle();
    expect(onStatus).not.toHaveBeenCalledWith("error", expect.anything());
    expect(onStatus).toHaveBeenLastCalledWith("idle");
  });

  describe("hasUnsaved / adopt (refresh on return)", () => {
    it("is unsaved from the edit until its answer, and after a failure", async () => {
      const { saver, calls } = setup();
      expect(saver.hasUnsaved()).toBe(false);
      saver.schedule(e("A"));
      expect(saver.hasUnsaved()).toBe(true);
      await tick();
      expect(saver.hasUnsaved()).toBe(true);
      calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
      await settle();
      expect(saver.hasUnsaved()).toBe(false);
      expect(saver.baseUpdatedAt()).toBe(200);

      saver.schedule(e("B"));
      await tick();
      calls[1].resolve(res(500, {}));
      await settle();
      expect(saver.hasUnsaved()).toBe(true);
    });

    it("adopt re-bases and lets an edit back to the old text save", async () => {
      const { saver, calls, storage } = setup();
      saver.schedule(e("A"));
      await tick();
      calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
      await settle();

      saver.adopt(e("Server"), 300);
      expect(saver.baseUpdatedAt()).toBe(300);
      // The adopted copy is the base: scheduling it again sends nothing.
      saver.schedule(e("Server"));
      await tick();
      expect(calls).toHaveLength(1);
      // Typing back to the old text is a real edit.
      saver.schedule(e("A"));
      await tick();
      expect(calls).toHaveLength(2);
      expect(readDraft(draftKey("u1", "i1"), storage)?.baseUpdatedAt).toBe(300);
    });

    it("adopt does nothing while an edit is unsaved", async () => {
      const { saver } = setup();
      saver.schedule(e("A"));
      saver.adopt(e("Server"), 300);
      expect(saver.baseUpdatedAt()).toBe(100);
    });
  });
});

describe("idea saver, titles", () => {
  it("a title alone creates a new idea", async () => {
    const { saver, calls } = setup({ ideaId: null, baseUpdatedAt: null, clientId: "c1" });
    saver.schedule(e({ type: "doc", content: [] }, "Trip"));
    await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0].call.method).toBe("POST");
    expect(JSON.parse(calls[0].call.body)).toEqual({
      content: { type: "doc", content: [] },
      title: "Trip",
      clientId: "c1",
    });
  });

  it("a title change is a new version, PATCHed with the text", async () => {
    const { saver, calls, storage } = setup();
    saver.schedule(e("Body", "Old"));
    await tick();
    calls[0].resolve(res(200, { idea: { id: "i1", updatedAt: 200 } }));
    await settle();
    saver.schedule(e("Body", "New"));
    expect(readDraft(draftKey("u1", "i1"), storage)?.title).toBe("New");
    await tick();
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[1].call.body)).toEqual({ content: doc("Body"), title: "New" });
  });

  it("no title and no text on a new idea sends nothing and leaves no draft", async () => {
    const { saver, calls, storage } = setup({ ideaId: null, baseUpdatedAt: null });
    saver.schedule(e({ type: "doc", content: [] }, "Draft"));
    saver.schedule(e({ type: "doc", content: [] }, null));
    await tick();
    expect(calls).toHaveLength(0);
    expect(readDraft(draftKey("u1", "new"), storage)).toBeNull();
  });
});
