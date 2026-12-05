import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdeaDoc } from "@/lib/ideas-shared";
import {
  clearDraft,
  clearIdeaDrafts,
  clearUnownedDrafts,
  draftKey,
  jsonEqual,
  newIdeaClientId,
  pickInitialContent,
  readDraft,
  shouldAdoptServer,
  writeDraft,
} from "@/lib/idea-draft";

const doc = (text: string): IdeaDoc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

function stubStorage() {
  const map = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  });
  return map;
}

afterEach(() => vi.unstubAllGlobals());

describe("pickInitialContent", () => {
  it("uses the server copy when there is no draft", () => {
    expect(pickInitialContent({ content: doc("s"), updatedAt: 10 }, null)).toEqual({
      content: doc("s"),
      fromDraft: false,
    });
  });
  it("uses the draft for a new idea (no server copy)", () => {
    expect(pickInitialContent(null, { content: doc("d"), editedAt: 5, baseUpdatedAt: null, inFlight: null })).toEqual({
      content: doc("d"),
      fromDraft: true,
    });
  });
  it("prefers a same-base draft even when its editedAt is older than the server's updatedAt", () => {
    const r = pickInitialContent(
      { content: doc("s"), updatedAt: 1000 },
      { content: doc("d"), editedAt: 500, baseUpdatedAt: 1000, inFlight: null },
    );
    expect(r).toEqual({ content: doc("d"), fromDraft: true });
  });
  it("ignores a draft when the server moved past its base", () => {
    const r = pickInitialContent(
      { content: doc("s"), updatedAt: 1001 },
      { content: doc("d"), editedAt: 9999, baseUpdatedAt: 1000, inFlight: null },
    );
    expect(r).toEqual({ content: doc("s"), fromDraft: false });
  });
  it("keeps the draft when the server moved only by this device's own in-flight write", () => {
    const r = pickInitialContent(
      { content: doc("A"), updatedAt: 200 },
      { content: doc("B"), editedAt: 1, baseUpdatedAt: 100, inFlight: doc("A") },
    );
    expect(r).toEqual({ content: doc("B"), fromDraft: true });
  });
  it("ignores the draft when the server moved with different content", () => {
    const r = pickInitialContent(
      { content: doc("other"), updatedAt: 200 },
      { content: doc("B"), editedAt: 1, baseUpdatedAt: 100, inFlight: doc("A") },
    );
    expect(r).toEqual({ content: doc("other"), fromDraft: false });
  });
  it("ignores a never-saved draft against an existing server copy", () => {
    const r = pickInitialContent(
      { content: doc("s"), updatedAt: 10 },
      { content: doc("d"), editedAt: 99, baseUpdatedAt: null, inFlight: null },
    );
    expect(r).toEqual({ content: doc("s"), fromDraft: false });
  });
  it("falls back to an empty doc with neither", () => {
    expect(pickInitialContent(null, null)).toEqual({
      content: { type: "doc", content: [] },
      fromDraft: false,
    });
  });
});

describe("jsonEqual", () => {
  it("ignores key order but not values", () => {
    expect(jsonEqual({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(jsonEqual([1], { 0: 1 })).toBe(false);
    expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});

describe("shouldAdoptServer", () => {
  it("adopts a newer server copy with no unsaved edits", () => {
    expect(shouldAdoptServer({ updatedAt: 2000 }, 1000, false)).toBe(true);
  });
  it("keeps local edits", () => {
    expect(shouldAdoptServer({ updatedAt: 2000 }, 1000, true)).toBe(false);
  });
  it("ignores an unchanged copy", () => {
    expect(shouldAdoptServer({ updatedAt: 1000 }, 1000, false)).toBe(false);
  });
});

describe("draft storage", () => {
  it("builds keys", () => {
    expect(draftKey("u1", "new")).toBe("purl:idea-draft:u1:new");
    expect(draftKey("u1", "abc")).toBe("purl:idea-draft:u1:abc");
    // Another account on this browser never reads them.
    expect(draftKey("u2", "new")).not.toBe(draftKey("u1", "new"));
  });
  it("round-trips and clears", () => {
    stubStorage();
    const d = { content: doc("x"), editedAt: 1, baseUpdatedAt: 7, inFlight: null };
    writeDraft("k", d);
    expect(readDraft("k")).toEqual(d);
    clearDraft("k");
    expect(readDraft("k")).toBeNull();
  });
  it("returns null on malformed JSON or bad shape", () => {
    const map = stubStorage();
    map.set("k", "{nope");
    expect(readDraft("k")).toBeNull();
    map.set("k", JSON.stringify({ content: doc("x"), editedAt: 1, baseUpdatedAt: null, inFlight: { type: "nope" } }));
    expect(readDraft("k")).toBeNull();
    map.set("k", JSON.stringify({ content: 1, editedAt: "x" }));
    expect(readDraft("k")).toBeNull();
    map.set("k", JSON.stringify({ content: doc("x"), editedAt: 1 }));
    expect(readDraft("k")).toBeNull();
    map.set("k", JSON.stringify({ content: { type: "doc", content: [{ type: "codeBlock" }] }, editedAt: 1, baseUpdatedAt: null, inFlight: null }));
    expect(readDraft("k")).toBeNull();
  });
  it("never throws when storage fails", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("x");
      },
      setItem: () => {
        throw new Error("x");
      },
      removeItem: () => {
        throw new Error("x");
      },
    });
    expect(readDraft("k")).toBeNull();
    expect(() => writeDraft("k", { content: doc("x"), editedAt: 1, baseUpdatedAt: null, inFlight: null })).not.toThrow();
    expect(() => clearDraft("k")).not.toThrow();
  });
});

describe("newIdeaClientId", () => {
  const draft = (clientId?: string) => ({
    content: doc("A"),
    editedAt: 1,
    baseUpdatedAt: null,
    inFlight: null,
    ...(clientId ? { clientId } : {}),
  });

  it("reuses the clientId of the new draft it reopens", () => {
    const make = vi.fn(() => "fresh");
    expect(newIdeaClientId(draft("c1"), make)).toBe("c1");
    expect(make).not.toHaveBeenCalled();
  });

  it("makes a new one for a new draft (none, or one written before clientIds)", () => {
    expect(newIdeaClientId(null, () => "fresh")).toBe("fresh");
    expect(newIdeaClientId(draft(), () => "fresh")).toBe("fresh");
  });

  it("the default makes a different id each time", () => {
    const a = newIdeaClientId(null);
    const b = newIdeaClientId(null);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a.length).toBeLessThanOrEqual(64);
  });

  it("readDraft keeps a valid clientId and drops a bad one", () => {
    const map = stubStorage();
    writeDraft(draftKey("u1", "new"), draft("c1"));
    expect(readDraft(draftKey("u1", "new"))?.clientId).toBe("c1");
    map.set(draftKey("u1", "new"), JSON.stringify({ ...draft(), clientId: "x".repeat(65) }));
    const read = readDraft(draftKey("u1", "new"));
    expect(read?.content).toEqual(doc("A"));
    expect(read?.clientId).toBeUndefined();
  });
});

describe("draft ownership", () => {
  function memoryStorage(entries: Record<string, string>): Storage {
    const map = new Map(Object.entries(entries));
    return {
      get length() {
        return map.size;
      },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
      clear: () => map.clear(),
    };
  }

  it("drops drafts written before they had an owner, and only those", () => {
    const storage = memoryStorage({
      "purl:idea-draft:new": "a",
      "purl:idea-draft:abc": "b",
      "purl:idea-draft:u1:new": "c",
      "other:key": "d",
    });
    clearUnownedDrafts(storage);
    expect(storage.getItem("purl:idea-draft:new")).toBeNull();
    expect(storage.getItem("purl:idea-draft:abc")).toBeNull();
    expect(storage.getItem("purl:idea-draft:u1:new")).toBe("c");
    expect(storage.getItem("other:key")).toBe("d");
  });

  it("clears a deleted idea's draft for every account", () => {
    const storage = memoryStorage({
      "purl:idea-draft:u1:abc": "a",
      "purl:idea-draft:u2:abc": "b",
      "purl:idea-draft:u1:xyz": "c",
    });
    clearIdeaDrafts("abc", storage);
    expect(storage.length).toBe(1);
    expect(storage.getItem("purl:idea-draft:u1:xyz")).toBe("c");
  });
});
