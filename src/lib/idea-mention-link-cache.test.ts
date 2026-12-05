import { describe, expect, it } from "vitest";
import type { MentionLink } from "@/lib/ideas-shared";
import { peekMentionLink, primeMentionLinks } from "./idea-mention-link-cache";

const link = (id: string): MentionLink =>
  ({ id, url: `https://a.test/${id}`, title: id }) as unknown as MentionLink;

describe("primeMentionLinks", () => {
  it("marks a referenced link the server left out as gone", () => {
    const kept = link("kept");
    const deleted = link("deleted");
    // An earlier visit cached both.
    primeMentionLinks([kept, deleted], { silent: true });
    expect(peekMentionLink("deleted")).toBe(deleted);
    // Reopened: the server's answer no longer has the deleted one.
    primeMentionLinks([kept], { silent: true, referenced: ["kept", "deleted"] });
    expect(peekMentionLink("kept")).toBe(kept);
    expect(peekMentionLink("deleted")).toBeNull();
  });

  it("leaves links it wasn't told about alone", () => {
    const picked = link("picked");
    primeMentionLinks([picked], { silent: true });
    primeMentionLinks([], { silent: true, referenced: ["other"] });
    expect(peekMentionLink("picked")).toBe(picked);
  });
});
