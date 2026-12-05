import { describe, expect, it } from "vitest";
import { cleanPastedHtml, linkFromInput } from "@/lib/idea-editor-input";

describe("linkFromInput", () => {
  it("adds https:// to a bare domain", () => {
    expect(linkFromInput(" example.net/a ")).toBe("https://example.net/a");
  });

  it("keeps http(s) URLs", () => {
    expect(linkFromInput("http://a.test/x?y=1")).toBe("http://a.test/x?y=1");
    expect(linkFromInput("http://localhost:3000/")).toBe("http://localhost:3000/");
  });

  it("refuses other schemes and nothing", () => {
    expect(linkFromInput("javascript:alert(1)")).toBeNull();
    expect(linkFromInput("mailto:a@b.test")).toBeNull();
    expect(linkFromInput("   ")).toBeNull();
    expect(linkFromInput("not a link")).toBeNull();
    expect(linkFromInput("https://a b.test")).toBeNull();
    expect(linkFromInput("notes")).toBeNull();
  });
});

describe("cleanPastedHtml", () => {
  it("leaves the HTML as it is without a DOM", () => {
    expect(cleanPastedHtml("<b>x</b>")).toBe("<b>x</b>");
  });
});
