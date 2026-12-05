import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("react", () => ({
  cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

const mockFindUnique = vi.fn();
const mockUpdate = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
    },
  },
}));

const { DEFAULT_LAYOUT } = await import("./link-view");
const { getLayoutForUser, setLayoutForUser } = await import("./link-view-store");

describe("getLayoutForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps the stored layout to the app shape", async () => {
    mockFindUnique.mockResolvedValue({
      linkView: "GRID",
      showFolderTags: true,
      playVideos: false,
      startPage: "NEW_IDEA",
    });

    await expect(getLayoutForUser("user-1")).resolves.toEqual({
      view: "grid",
      folderTags: true,
      playVideos: false,
      startPage: "new-idea",
    });
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: {
        linkView: true,
        showFolderTags: true,
        playVideos: true,
        startPage: true,
      },
    });
  });

  it("returns defaults when the user row is gone", async () => {
    mockFindUnique.mockResolvedValue(null);
    await expect(getLayoutForUser("missing")).resolves.toEqual(DEFAULT_LAYOUT);
  });
});

describe("setLayoutForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue(undefined);
  });

  it("writes only the fields present in the change", async () => {
    await setLayoutForUser("user-1", { playVideos: false });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { playVideos: false },
    });
  });

  it("maps the view to the database enum", async () => {
    await setLayoutForUser("user-1", { view: "list", folderTags: true });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { linkView: "LIST", showFolderTags: true },
    });
  });
});