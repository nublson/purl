import { describe, expect, it } from "vitest";
import {
  cardHeightKey,
  isCardFull,
  measuredHeight,
  resized,
  settled,
  UNMEASURED,
  type CardReasons,
} from "./card-weight";

const far: CardReasons = {
  demo: false,
  near: false,
  measured: true,
  focused: false,
  menuOpen: false,
  inViewer: false,
};

describe("isCardFull", () => {
  it("lets a measured, far card go light", () => {
    expect(isCardFull(far)).toBe(false);
  });

  it.each(["demo", "near", "focused", "menuOpen", "inViewer"] as const)(
    "keeps a far card full for %s",
    (reason) => {
      expect(isCardFull({ ...far, [reason]: true })).toBe(true);
    },
  );

  it("keeps a card full until it's measured", () => {
    expect(isCardFull({ ...far, measured: false })).toBe(true);
  });
});

describe("cardHeightKey", () => {
  const link = {
    title: "Gardens",
    contentType: "WEB" as const,
    embed: false,
    width: null,
    height: null,
    url: "https://a.example",
    thumbnail: null,
  };

  it("is the same for a reloaded copy, and for changes that keep the height", () => {
    expect(cardHeightKey({ ...link })).toBe(cardHeightKey(link));
    const other = { ...link, id: "2", description: "New" };
    expect(cardHeightKey(other)).toBe(cardHeightKey(link));
  });

  it.each([
    { title: "Maps" },
    { contentType: "IMAGE" as const },
    { embed: true },
    { width: 10 },
    { height: 10 },
    { url: "https://b.example" },
    { thumbnail: "https://a.example/t.png" },
  ])("changes with %o", (change) => {
    expect(cardHeightKey({ ...link, ...change })).not.toBe(cardHeightKey(link));
  });

  it("doesn't run neighbouring values together", () => {
    expect(cardHeightKey({ ...link, title: "a", url: "b" })).not.toBe(
      cardHeightKey({ ...link, title: "ab", url: "" }),
    );
  });
});

describe("card size", () => {
  const measured = settled(UNMEASURED, { round: 0, key: "a", height: 201.25 });

  it("knows a height once it has settled, for that link only", () => {
    expect(measuredHeight(UNMEASURED, "a")).toBeNull();
    expect(measuredHeight(measured, "a")).toBe(201.25);
    expect(measuredHeight(measured, "b")).toBeNull();
  });

  it("starts over when a measured card resizes, once", () => {
    const again = resized(measured);
    expect(measuredHeight(again, "a")).toBeNull();
    expect(again.round).toBe(1);
    // The new round's own first report changes nothing.
    expect(resized(again)).toBe(again);
  });

  it("ignores a size read before the card filled in", () => {
    const again = resized(measured);
    expect(settled(again, { round: 0, key: "a", height: 150 })).toBe(again);
    expect(
      measuredHeight(settled(again, { round: 1, key: "a", height: 180 }), "a"),
    ).toBe(180);
  });
});
