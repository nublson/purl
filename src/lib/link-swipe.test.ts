import { describe, expect, it } from "vitest";
import {
  decideLinkSwipe,
  folderShelfWidth,
  SWIPE_DELETE_WIDTH,
  swipeOffset,
} from "./link-swipe";

const width = 343;
const shelf = folderShelfWidth(6);
const decide = (offset: number, velocity = 0) =>
  decideLinkSwipe({ offset, velocity, shelf, width });

describe("folderShelfWidth", () => {
  it("fits up to four folders, then one more button for the rest", () => {
    expect(folderShelfWidth(0)).toBe(0);
    expect(folderShelfWidth(1)).toBe(56);
    expect(folderShelfWidth(4)).toBe(188);
    expect(folderShelfWidth(5)).toBe(232);
    expect(folderShelfWidth(100)).toBe(232);
  });
});

describe("decideLinkSwipe", () => {
  it("shuts a short, slow swipe either way", () => {
    expect(decide(40)).toBe("closed");
    expect(decide(-30)).toBe("closed");
  });

  it("opens on the side it was pulled to", () => {
    expect(decide(100)).toBe("folders");
    expect(decide(-60)).toBe("delete");
  });

  it("opens on a flick from a short pull", () => {
    expect(decide(30, 900)).toBe("folders");
    expect(decide(-20, -900)).toBe("delete");
  });

  it("deletes past 60% of the row", () => {
    expect(decide(-width * 0.6)).toBe("deleted");
  });

  it("never deletes on speed alone", () => {
    expect(decide(-100, -20000)).toBe("delete");
  });

  it("calls a full swipe off when it's moving back", () => {
    expect(decide(-width * 0.7, 600)).toBe("closed");
  });

  it("shuts on a flick back", () => {
    expect(decide(shelf, -2000)).toBe("closed");
    expect(decide(-SWIPE_DELETE_WIDTH, 900)).toBe("closed");
  });

  it("doesn't open to the right with no folders", () => {
    expect(decideLinkSwipe({ offset: 20, velocity: 3000, shelf: 0, width })).toBe("closed");
  });
});

describe("swipeOffset", () => {
  const at = (raw: number, from: "folders" | "delete" | null = null) =>
    swipeOffset(raw, { from, shelf, width });

  it("follows the finger, and stretches past the folders", () => {
    expect(at(100)).toBe(100);
    expect(at(-200)).toBe(-200);
    expect(at(shelf + 100)).toBe(shelf + 8);
  });

  it("stops at the row's own width", () => {
    expect(at(-1000)).toBe(-width);
  });

  it("only shuts an open row, never crosses to the other side", () => {
    expect(at(-50, "folders")).toBe(0);
    expect(at(50, "delete")).toBe(0);
  });
});
