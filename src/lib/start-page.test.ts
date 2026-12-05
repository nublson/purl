import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockFindUnique = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: (...args: unknown[]) => mockFindUnique(...args) } },
}));

const { startPathFor } = await import("./start-page");

describe("startPathFor", () => {
  beforeEach(() => {
    mockFindUnique.mockReset();
    vi.stubEnv("IDEAS_USER_IDS", "user-1");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("opens a new idea when the user chose it", async () => {
    mockFindUnique.mockResolvedValue({ startPage: "NEW_IDEA" });
    await expect(startPathFor("user-1")).resolves.toBe("/ideas/new");
  });

  it("opens Home by default", async () => {
    mockFindUnique.mockResolvedValue({ startPage: "HOME" });
    await expect(startPathFor("user-1")).resolves.toBe("/home");
  });

  it("opens Home without Ideas, without reading the choice", async () => {
    await expect(startPathFor("user-2")).resolves.toBe("/home");
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("opens Home when the read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFindUnique.mockRejectedValue(new Error("down"));
    await expect(startPathFor("user-1")).resolves.toBe("/home");
  });
});
