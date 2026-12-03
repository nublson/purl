import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdeaDoc } from "@/lib/ideas-shared";
import {
  clearDraft,
  draftKey,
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
    expect(pickInitialContent(null, { content: doc("d"), editedAt: 5 })).toEqual({
      content: doc("d"),
      fromDraft: true,
    });
  });
  it("prefers a draft newer than the server copy", () => {
    const r = pickInitialContent(
      { content: doc("s"), updatedAt: 10 },
      { content: doc("d"), editedAt: 11 },
    );
    expect(r).toEqual({ content: doc("d"), fromDraft: true });
  });
  it("ignores a draft older than the server copy", () => {
    const r = pickInitialContent(
      { content: doc("s"), updatedAt: 10 },
      { content: doc("d"), editedAt: 9 },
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
    expect(draftKey("new")).toBe("purl:idea-draft:new");
    expect(draftKey("abc")).toBe("purl:idea-draft:abc");
  });
  it("round-trips and clears", () => {
    stubStorage();
    const d = { content: doc("x"), editedAt: 1 };
    writeDraft("k", d);
    expect(readDraft("k")).toEqual(d);
    clearDraft("k");
    expect(readDraft("k")).toBeNull();
  });
  it("returns null on malformed JSON or bad shape", () => {
    const map = stubStorage();
    map.set("k", "{nope");
    expect(readDraft("k")).toBeNull();
    map.set("k", JSON.stringify({ content: 1, editedAt: "x" }));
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
    expect(() => writeDraft("k", { content: doc("x"), editedAt: 1 })).not.toThrow();
    expect(() => clearDraft("k")).not.toThrow();
  });
});
