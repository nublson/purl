import { describe, expect, it } from "vitest";
import { rememberedMediaRatio, rememberMediaRatio } from "./media-ratios";

describe("media ratios", () => {
  it("knows nothing about a file it hasn't seen, or no file", () => {
    expect(rememberedMediaRatio("https://a.example/new.png")).toBeNull();
    expect(rememberedMediaRatio(null)).toBeNull();
  });

  it("remembers each file's last ratio", () => {
    rememberMediaRatio("https://a.example/1.png", "4 / 3");
    expect(rememberedMediaRatio("https://a.example/1.png")).toBe("4 / 3");
    rememberMediaRatio("https://a.example/1.png", "1 / 1");
    expect(rememberedMediaRatio("https://a.example/1.png")).toBe("1 / 1");
    expect(rememberedMediaRatio("https://a.example/2.png")).toBeNull();
  });
});
