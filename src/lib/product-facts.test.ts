import { describe, expect, it } from "vitest";
import { MAX_SAVED_LINKS } from "./limits";
import {
  PRODUCT_FACTS,
  PRODUCT_SUMMARY,
  buildLlmsTxt,
  productFactsMarkdown,
} from "./product-facts";
import { STATIC_PAGES } from "./static-pages";

describe("product facts", () => {
  it("names the category and reads the limits from limits.ts", () => {
    expect(PRODUCT_SUMMARY).toMatch(/bookmark manager/);
    expect(PRODUCT_FACTS.join(" ")).toContain(
      MAX_SAVED_LINKS.toLocaleString("en-US"),
    );
    expect(PRODUCT_FACTS.join(" ")).toMatch(/25 MB a file and 250 MB/);
  });

  it("builds llms.txt with every static page", () => {
    const txt = buildLlmsTxt("https://purl.live");
    expect(txt.startsWith(`# Purl\n\n> ${PRODUCT_SUMMARY}\n`)).toBe(true);
    for (const { path } of STATIC_PAGES) {
      expect(txt).toContain(`https://purl.live${path}`);
    }
  });

  it("gives agents the facts as a Markdown section", () => {
    const md = productFactsMarkdown();
    expect(md).toMatch(/^## About Purl\n/);
    expect(md.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(
      PRODUCT_FACTS.length,
    );
  });
});
