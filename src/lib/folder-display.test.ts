import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

const {
  DEFAULT_FOLDER_EMOJI,
  MAX_FOLDER_DESCRIPTION_LENGTH,
  formatFolderDeletedMessage,
  formatFolderLabel,
  formatLinkCount,
  formatBulkMoveMessage,
  formatItemCount,
  pluralizeNoun,
  selectionNoun,
} = await import("./folder-display");
const folders = await import("./folders");

describe("shared folder constants", () => {
  it("are the ones the server enforces", () => {
    expect(DEFAULT_FOLDER_EMOJI).toBe("🦪");
    expect(folders.DEFAULT_FOLDER_EMOJI).toBe(DEFAULT_FOLDER_EMOJI);
    expect(folders.normalizeFolderEmoji(DEFAULT_FOLDER_EMOJI)).toBe(
      DEFAULT_FOLDER_EMOJI,
    );
    expect(folders.MAX_FOLDER_DESCRIPTION_LENGTH).toBe(
      MAX_FOLDER_DESCRIPTION_LENGTH,
    );
  });
});

describe("formatFolderLabel", () => {
  it("puts the emoji before the name", () => {
    expect(formatFolderLabel({ emoji: "🧑‍🎨", name: "Design Engineering" })).toBe(
      "🧑‍🎨 Design Engineering",
    );
  });
});

describe("formatLinkCount", () => {
  it("pluralizes", () => {
    expect(formatLinkCount(0)).toBe("0 links");
    expect(formatLinkCount(1)).toBe("1 link");
    expect(formatLinkCount(2)).toBe("2 links");
    expect(formatLinkCount(1000)).toBe("1000 links");
  });
});

describe("formatBulkMoveMessage", () => {
  const reading = { emoji: "📚", name: "Reading" };

  it("names the target folder", () => {
    expect(formatBulkMoveMessage({ count: 3, target: reading, source: null })).toBe(
      "Moved 3 links to 📚 Reading",
    );
  });

  it("names the folder the links left, or says 'their folders' when they came from several", () => {
    expect(formatBulkMoveMessage({ count: 1, target: null, source: reading })).toBe(
      "Removed 1 link from 📚 Reading",
    );
    expect(formatBulkMoveMessage({ count: 2, target: null, source: null })).toBe(
      "Removed 2 links from their folders",
    );
  });

  it("names ideas when asked", () => {
    expect(
      formatBulkMoveMessage({ count: 1, target: reading, source: null, noun: "idea" }),
    ).toBe("Moved 1 idea to 📚 Reading");
    expect(
      formatBulkMoveMessage({ count: 1, target: null, source: reading, noun: "idea" }),
    ).toBe("Removed 1 idea from 📚 Reading");
  });
});

describe("selectionNoun", () => {
  it("is 'link' for links only (and unknown kinds, and nothing)", () => {
    expect(selectionNoun(["link", "link"])).toBe("link");
    expect(selectionNoun(["link", undefined])).toBe("link");
    expect(selectionNoun([])).toBe("link");
  });

  it("is 'idea' for ideas only, 'item' for a mix", () => {
    expect(selectionNoun(["idea", "idea"])).toBe("idea");
    expect(selectionNoun(["idea", "link"])).toBe("item");
    expect(selectionNoun(["idea", undefined])).toBe("item");
  });
});

describe("formatItemCount / pluralizeNoun", () => {
  it("counts in the noun, singular for one", () => {
    expect(formatItemCount(1)).toBe("1 link");
    expect(formatItemCount(3)).toBe("3 links");
    expect(formatItemCount(1, "idea")).toBe("1 idea");
    expect(formatItemCount(2, "item")).toBe("2 items");
    expect(pluralizeNoun("item", 1)).toBe("item");
    expect(pluralizeNoun("idea", 0)).toBe("ideas");
  });

  it("a mixed move says items", () => {
    expect(
      formatBulkMoveMessage({
        count: 2,
        target: { emoji: "📚", name: "Reading" },
        source: null,
        noun: "item",
      }),
    ).toBe("Moved 2 items to 📚 Reading");
  });
});

describe("formatFolderDeletedMessage", () => {
  it("names what went with the folder", () => {
    expect(formatFolderDeletedMessage(0, 0)).toBe("Folder deleted");
    expect(formatFolderDeletedMessage(1, 0)).toBe("Folder and 1 link deleted");
    expect(formatFolderDeletedMessage(3, 0)).toBe("Folder and 3 links deleted");
    expect(formatFolderDeletedMessage(0, 1)).toBe("Folder and 1 idea deleted");
    expect(formatFolderDeletedMessage(0, 2)).toBe("Folder and 2 ideas deleted");
    expect(formatFolderDeletedMessage(3, 1)).toBe("Folder and 4 items deleted");
  });
});
