import { describe, expect, it } from "vitest";
import { getDefaultFaviconUrl } from "./default-favicon";

describe("getDefaultFaviconUrl", () => {
  it("asks Google's favicon service for the domain at 64px", () => {
    expect(getDefaultFaviconUrl("example.com")).toBe(
      "https://www.google.com/s2/favicons?domain=example.com&sz=64",
    );
  });

  it("encodes domains that need escaping", () => {
    expect(getDefaultFaviconUrl("sub.example.com/path?x=1")).toBe(
      "https://www.google.com/s2/favicons?domain=sub.example.com%2Fpath%3Fx%3D1&sz=64",
    );
  });
});