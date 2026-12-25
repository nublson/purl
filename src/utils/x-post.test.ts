import { describe, expect, it } from "vitest";
import { getXPostId, xPostText } from "./x-post";

describe("getXPostId", () => {
  it.each([
    "https://x.com/jh3yy/status/2133321581694980197",
    "https://x.com/jh3yy/status/2133321581694980197?s=46",
    "https://www.x.com/jh3yy/status/2133321581694980197/",
    "https://x.com/jh3yy/status/2133321581694980197/video/1?a=abc&s=20",
    "https://twitter.com/jh3yy/status/2133321581694980197",
    "https://mobile.twitter.com/jh3yy/status/2133321581694980197",
    "https://x.com/i/status/2133321581694980197",
    "https://x.com/i/web/status/2133321581694980197",
  ])("reads the post's id from %s", (url) => {
    expect(getXPostId(url)).toBe("2133321581694980197");
  });

  it.each([
    "https://x.com",
    "https://x.com/jh3yy",
    "https://x.com/jh3yy/status/",
    "https://x.com/jh3yy/status/not-a-number",
    "https://docs.x.com/jh3yy/status/2133321581694980197",
    "https://notx.com/jh3yy/status/2133321581694980197",
  ])("is null for %s", (url) => {
    expect(getXPostId(url)).toBeNull();
  });
});

describe("xPostText", () => {
  const quote = (text: string) =>
    `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">${text}</p>&mdash; jhey (@jh3yy) <a href="https://x.com/jh3yy/status/1">December 16, 2026</a></blockquote>\n\n`;

  it("keeps line breaks and decodes what the post spelled out", () => {
    expect(
      xPostText(quote("use this ↓<br><br>&lt;meta name=&quot;viewport&quot;&gt;<br>it&#39;s good")),
    ).toBe('use this ↓\n\n<meta name="viewport">\nit\'s good');
  });

  it("keeps mentions and links but drops the link to the post's own media", () => {
    expect(
      xPostText(
        quote(
          'by <a href="https://x.com/obvious">@obvious</a> <a href="https://t.co/a1">https://t.co/a1</a> <a href="https://t.co/b2">pic.twitter.com/b2</a>',
        ),
      ),
    ).toBe("by @obvious https://t.co/a1");
  });

  it.each([
    ["only a link (an Article)", quote('<a href="https://t.co/a1">https://t.co/a1</a>')],
    ["only media", quote('<a href="https://t.co/b2">pic.twitter.com/b2</a>')],
    ["no post at all", "<div></div>"],
  ])("is null for %s", (_label, html) => {
    expect(xPostText(html)).toBeNull();
  });
});
