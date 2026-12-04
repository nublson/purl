import { describe, expect, it } from "vitest";
import {
  ideaDocumentTitle,
  ideaHeading,
  ideaPath,
  isIdeasPath,
  isStaleNewIdeaShell,
  newIdeaPath,
} from "@/lib/ideas-path";

describe("isIdeasPath", () => {
  it("matches the list and its pages only", () => {
    expect(isIdeasPath("/ideas")).toBe(true);
    expect(isIdeasPath("/ideas/new")).toBe(true);
    expect(isIdeasPath("/ideas/abc")).toBe(true);
    expect(isIdeasPath("/ideasx")).toBe(false);
    expect(isIdeasPath("/home")).toBe(false);
    expect(isIdeasPath("/folders/ideas")).toBe(false);
    expect(isIdeasPath(null)).toBe(false);
  });

  it("builds an idea's path", () => {
    expect(ideaPath("abc")).toBe("/ideas/abc");
  });
});

describe("isStaleNewIdeaShell", () => {
  it("is false on /ideas/new and for a saved idea", () => {
    expect(isStaleNewIdeaShell(null, "/ideas/new")).toBe(false);
    expect(isStaleNewIdeaShell("abc", "/ideas/abc")).toBe(false);
  });

  it("is true for the new-idea shell anywhere else (Back onto a created idea)", () => {
    expect(isStaleNewIdeaShell(null, "/ideas/abc")).toBe(true);
    expect(isStaleNewIdeaShell(null, "/ideas")).toBe(true);
  });
});

describe("ideaDocumentTitle / ideaHeading", () => {
  it("matches the idea page's metadata under the root template", () => {
    expect(ideaHeading("Plan")).toBe("Plan");
    expect(ideaHeading(null)).toBe("Untitled idea");
    expect(ideaDocumentTitle("Plan")).toBe("Plan · Purl");
    expect(ideaDocumentTitle(null)).toBe("Untitled idea · Purl");
  });
});

describe("newIdeaPath", () => {
  it("is /ideas/new without a folder", () => {
    expect(newIdeaPath()).toBe("/ideas/new");
    expect(newIdeaPath(null)).toBe("/ideas/new");
  });

  it("files the idea in the given folder", () => {
    expect(newIdeaPath("cm1 a&b")).toBe("/ideas/new?folder=cm1%20a%26b");
  });
});
