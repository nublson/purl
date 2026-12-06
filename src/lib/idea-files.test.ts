import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/blob", () => ({
  head: vi.fn(),
  del: vi.fn(),
  list: vi.fn(),
  BlobNotFoundError: class BlobNotFoundError extends Error {},
}));

vi.mock("@/lib/prisma", () => {
  const client = {
    ideaFile: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      aggregate: vi.fn(),
    },
    link: { aggregate: vi.fn(), findFirst: vi.fn() },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(
    async (cb: (tx: typeof client) => unknown) => cb(client),
  );
  return { default: client };
});

const { head, del, BlobNotFoundError } = await import("@vercel/blob");
const prisma = (await import("@/lib/prisma")).default;
const { StorageLimitError } = await import("@/lib/entitlements");
const { InvalidUploadError } = await import("@/lib/uploads");
const { IDEA_FILE_GRACE_MS, MAX_UPLOAD_BYTES_PER_ACCOUNT } = await import("@/lib/limits");
const {
  createIdeaFileForUser,
  parseIdeaFileInput,
  releaseUnusedIdeaFiles,
  syncIdeaFiles,
} = await import("./idea-files");

const HOST = "https://abc.public.blob.vercel-storage.com";
const PATH = "users/u1/c1/photo-x1.png";
const URL_ = `${HOST}/${PATH}`;
const input = { url: URL_, mimeType: "image/png", width: 4, height: 3, duration: null };

function stored(extra: Record<string, unknown> = {}) {
  return {
    url: URL_,
    pathname: PATH,
    contentType: "image/png",
    size: 1000,
    uploadedAt: new Date(),
    ...extra,
  };
}

function storageUsed(links: number, ideaFiles = 0) {
  vi.mocked(prisma.link.aggregate).mockResolvedValue({ _sum: { fileSize: links } } as never);
  vi.mocked(prisma.ideaFile.aggregate).mockResolvedValue({ _sum: { fileSize: ideaFiles } } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(head).mockResolvedValue(stored() as never);
  vi.mocked(del).mockResolvedValue(undefined);
  vi.mocked(prisma.ideaFile.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.ideaFile.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.link.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.ideaFile.create).mockImplementation(
    (({ data }: { data: object }) => Promise.resolve({ id: "f1", ...data })) as never,
  );
  storageUsed(0);
});

describe("parseIdeaFileInput", () => {
  it("takes url, type and the optional sizes; refuses wrong types", () => {
    expect(parseIdeaFileInput({ url: "u", mimeType: "image/png" })).toEqual({
      url: "u",
      mimeType: "image/png",
      width: null,
      height: null,
      duration: null,
    });
    expect(parseIdeaFileInput({ url: "u", mimeType: "image/png", width: "4" })).toBeNull();
    expect(parseIdeaFileInput({ url: 1, mimeType: "image/png" })).toBeNull();
    expect(parseIdeaFileInput(null)).toBeNull();
  });
});

describe("createIdeaFileForUser", () => {
  it("records the blob unattached, sized by Blob, under the saves lock", async () => {
    const file = await createIdeaFileForUser("u1", input);
    expect(file).toEqual(input);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(prisma.ideaFile.create).toHaveBeenCalledWith({
      data: {
        userId: "u1",
        url: URL_,
        fileKey: PATH,
        fileSize: 1000,
        mimeType: "image/png",
        width: 4,
        height: 3,
        duration: null,
      },
    });
    expect(del).not.toHaveBeenCalled();
  });

  it("returns the existing row for the same blob", async () => {
    vi.mocked(prisma.ideaFile.findUnique).mockResolvedValue({
      ...input,
      id: "f0",
    } as never);
    await createIdeaFileForUser("u1", input);
    expect(prisma.ideaFile.create).not.toHaveBeenCalled();
  });

  it("counts against storage with the pearls' files, and deletes the blob when full", async () => {
    storageUsed(MAX_UPLOAD_BYTES_PER_ACCOUNT - 1500, 600);
    await expect(createIdeaFileForUser("u1", input)).rejects.toBeInstanceOf(StorageLimitError);
    expect(del).toHaveBeenCalledWith(URL_);
  });

  it("refuses another user's blob before asking Blob", async () => {
    await expect(
      createIdeaFileForUser("u1", { ...input, url: `${HOST}/users/u2/c1/a.png` }),
    ).rejects.toBeInstanceOf(InvalidUploadError);
    expect(head).not.toHaveBeenCalled();
  });

  it("refuses a missing blob, and a blob from another store", async () => {
    vi.mocked(head).mockRejectedValueOnce(new BlobNotFoundError());
    await expect(createIdeaFileForUser("u1", input)).rejects.toThrow("Upload not found");
    vi.mocked(head).mockResolvedValueOnce(stored({ url: "https://other.test/x" }) as never);
    await expect(createIdeaFileForUser("u1", input)).rejects.toThrow("Invalid upload URL");
    expect(del).not.toHaveBeenCalled();
  });

  it("refuses a type that differs from the claim, deleting the blob", async () => {
    vi.mocked(head).mockResolvedValue(stored({ contentType: "text/html" }) as never);
    await expect(createIdeaFileForUser("u1", input)).rejects.toThrow("Unsupported file type");
    expect(del).toHaveBeenCalledWith(URL_);
  });
});

describe("createIdeaFileForUser, a blob a pearl uses", () => {
  it("keeps the blob on a refusal when one of the user's links uses it", async () => {
    vi.mocked(head).mockResolvedValue(stored({ contentType: "text/html" }) as never);
    vi.mocked(prisma.link.findFirst).mockResolvedValue({ id: "l1" } as never);
    await expect(createIdeaFileForUser("u1", input)).rejects.toThrow("Unsupported file type");
    expect(del).not.toHaveBeenCalled();
    expect(prisma.link.findFirst).toHaveBeenCalledWith({
      where: {
        userId: "u1",
        OR: [{ fileKey: PATH }, { url: URL_ }, { thumbnail: URL_ }],
      },
      select: { id: true },
    });
  });
});

describe("syncIdeaFiles", () => {
  const doc = {
    type: "doc" as const,
    content: [{ type: "image", attrs: { src: URL_ } }],
  };

  it("adopts and reattaches the files shown, detaches this idea's others", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    await syncIdeaFiles(prisma, "u1", "i1", doc, now);
    expect(prisma.ideaFile.updateMany).toHaveBeenNthCalledWith(1, {
      where: { userId: "u1", url: { in: [URL_] }, ideaId: null },
      data: { ideaId: "i1" },
    });
    expect(prisma.ideaFile.updateMany).toHaveBeenNthCalledWith(2, {
      where: { userId: "u1", url: { in: [URL_] }, detachedAt: { not: null } },
      data: { detachedAt: null },
    });
    expect(prisma.ideaFile.updateMany).toHaveBeenNthCalledWith(3, {
      where: { userId: "u1", ideaId: "i1", detachedAt: null, url: { notIn: [URL_] } },
      data: { detachedAt: now },
    });
  });

  it("with no files shown, only detaches", async () => {
    await syncIdeaFiles(prisma, "u1", "i1", { type: "doc", content: [] });
    expect(prisma.ideaFile.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("releaseUnusedIdeaFiles", () => {
  it("deletes candidates no idea uses and gives the others back to the idea using them", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    vi.mocked(prisma.ideaFile.findMany).mockResolvedValue([
      { id: "a", userId: "u1", url: `${HOST}/users/u1/a/a.png` },
      { id: "b", userId: "u1", url: `${HOST}/users/u1/b/b.png` },
    ] as never);
    vi.mocked(prisma.$queryRaw)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([{ id: "i9" }] as never);
    vi.mocked(prisma.ideaFile.deleteMany).mockResolvedValue({ count: 1 });

    expect(await releaseUnusedIdeaFiles(now)).toBe(1);

    const cutoff = new Date(now.getTime() - IDEA_FILE_GRACE_MS);
    expect(prisma.ideaFile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { ideaId: null, createdAt: { lt: cutoff } },
            { detachedAt: { lt: cutoff } },
          ],
        },
      }),
    );
    expect(prisma.ideaFile.updateMany).toHaveBeenCalledWith({
      where: { id: "b" },
      data: { ideaId: "i9", detachedAt: null },
    });
    // Only while it's still a candidate: a save that reattached it since
    // the check keeps it.
    expect(prisma.ideaFile.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.ideaFile.deleteMany).toHaveBeenCalledWith({
      where: {
        id: "a",
        OR: [
          { ideaId: null, createdAt: { lt: cutoff } },
          { detachedAt: { lt: cutoff } },
        ],
      },
    });
  });

  it("checks and deletes each row under its owner's idea lock, in one transaction", async () => {
    vi.mocked(prisma.ideaFile.findMany).mockResolvedValue([
      { id: "a", userId: "u1", url: `${HOST}/users/u1/a/a.png` },
      { id: "c", userId: "u2", url: `${HOST}/users/u2/c/c.png` },
    ] as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    vi.mocked(prisma.ideaFile.deleteMany).mockResolvedValue({ count: 1 });
    const order: string[] = [];
    vi.mocked(prisma.$executeRaw).mockImplementation((async (...args: unknown[]) => {
      order.push(`lock:${(args.slice(1) as string[]).join(",")}`);
      return 0;
    }) as never);
    vi.mocked(prisma.$queryRaw).mockImplementation((async () => {
      order.push("check");
      return [];
    }) as never);
    vi.mocked(prisma.ideaFile.deleteMany).mockImplementation((async () => {
      order.push("delete");
      return { count: 1 };
    }) as never);

    expect(await releaseUnusedIdeaFiles()).toBe(2);

    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["lock:u1", "check", "delete", "lock:u2", "check", "delete"]);
  });

  it("does nothing without candidates", async () => {
    vi.mocked(prisma.ideaFile.findMany).mockResolvedValue([]);
    expect(await releaseUnusedIdeaFiles()).toBe(0);
    expect(prisma.ideaFile.deleteMany).not.toHaveBeenCalled();
  });
});
