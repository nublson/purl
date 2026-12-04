import { describe, expect, it } from "vitest";
import { ideaPath, isIdeasPath } from "@/lib/ideas-path";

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
