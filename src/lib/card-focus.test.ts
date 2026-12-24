import { describe, expect, it } from "vitest";
import { retainsCardFocusOnBlur } from "./card-focus";

type StubNode = { tag: string };

const nodes = () => {
  const card: StubNode = { tag: "card" };
  const opener: StubNode = { tag: "opener" };
  const checkbox: StubNode = { tag: "checkbox" };
  const outside: StubNode = { tag: "outside" };
  const member = new Set<StubNode>([card, opener, checkbox]);
  const contains = (node: Node | null) =>
    node !== null && member.has(node as unknown as StubNode);
  const asNode = (stub: StubNode) => stub as unknown as Node;
  const asElement = (stub: StubNode) => stub as unknown as Element;
  return { card, opener, checkbox, outside, contains, asNode, asElement };
};

describe("retainsCardFocusOnBlur", () => {
  it("clears focus when tab leaves the card", () => {
    const { contains, outside, asNode, asElement } = nodes();
    expect(retainsCardFocusOnBlur(contains, asNode(outside), asElement(outside))).toBe(false);
  });

  it("keeps focus when Tab moves to another control inside the card", () => {
    const { contains, opener, checkbox, asNode, asElement } = nodes();
    expect(retainsCardFocusOnBlur(contains, asNode(checkbox), asElement(opener))).toBe(true);
  });

  it("keeps focus when relatedTarget is not set yet but focus is still inside", () => {
    const { contains, opener, asElement } = nodes();
    expect(retainsCardFocusOnBlur(contains, null, asElement(opener))).toBe(true);
  });

  it("still checks the active element when relatedTarget is outside", () => {
    const { contains, outside, opener, asNode, asElement } = nodes();
    expect(retainsCardFocusOnBlur(contains, asNode(outside), asElement(opener))).toBe(true);
  });
});