import { describe, expect, it } from "vitest";
import { derivePdfTitleFromUrl } from "./pdf-title";

const domain = "files.example";

describe("derivePdfTitleFromUrl", () => {
  it("reads the last path segment and drops .pdf", () => {
    expect(derivePdfTitleFromUrl("https://files.example/a/b/report.pdf", domain)).toBe(
      "report",
    );
  });

  it("turns dashes and underscores into spaces", () => {
    expect(derivePdfTitleFromUrl("https://files.example/Q4_sales-summary.pdf", domain)).toBe(
      "Q4 sales summary",
    );
  });

  it("decodes percent-encoded names", () => {
    expect(derivePdfTitleFromUrl("https://files.example/My%20Deck.pdf", domain)).toBe("My Deck");
  });

  it("is case-insensitive about the extension", () => {
    expect(derivePdfTitleFromUrl("https://files.example/notes.PDF", domain)).toBe("notes");
  });

  it("falls back to the domain when the path has no filename", () => {
    expect(derivePdfTitleFromUrl("https://files.example/archive/", domain)).toBe(domain);
  });

  it("falls back to the domain on an invalid URL", () => {
    expect(derivePdfTitleFromUrl("not-a-url", domain)).toBe(domain);
  });
});