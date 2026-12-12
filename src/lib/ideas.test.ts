import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/idea-files", () => ({ syncIdeaFiles: vi.fn(), lockIdeas: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
  default: {
    idea: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    link: { findMany: vi.fn() },
    folder: { findMany: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const prisma = (await import("@/lib/prisma")).default;
const { lockIdeas, syncIdeaFiles } = await import("@/lib/idea-files");
const {
  IdeaContentError,
  IdeaLimitError,
  IdeaNotFoundError,
  listIdeas,
  getIdea,
  createIdea,
  updateIdea,
  deleteIdea,
  moveIdea,
  resolveIdeaMentions,
  ideaMentionLinks,
  findIdeas,
} = await import("./ideas");
const { MAX_IDEAS } = await import("./limits");

const txExecuteRaw = vi.fn();
const txQueryRaw = vi.fn();
const tx = {
  idea: prisma.idea,
  $executeRaw: txExecuteRaw,
  $queryRaw: txQueryRaw,
};

const doc = (...texts: string[]) => ({
  type: "doc",
  content: texts.map((t) => ({
    type: "paragraph",
    content: t ? [{ type: "text", text: t }] : [],
  })),
});


const image = (src: string, width?: unknown, height?: unknown) => ({
  type: "doc",
  content: [
    { type: "image", attrs: { src, width, height } },
    { type: "paragraph", content: [{ type: "text", text: "Caption" }] },
  ],
});

const date = new Date("2026-01-02T03:04:05Z");

function row(over: Record<string, unknown> = {}) {
  return {
    id: "i1",
    userId: "u1",
    title: "Hello",
    text: "Hello",
    content: doc("Hello"),
    createdAt: date,
    updatedAt: date,
    ...over,
  };
}

beforeEach(() => {
  txExecuteRaw.mockReset().mockResolvedValue(1);
  vi.mocked(lockIdeas).mockReset();
  vi.mocked(syncIdeaFiles).mockReset();
  txQueryRaw.mockReset().mockResolvedValue([]);
  vi.mocked(prisma.folder.findFirst).mockReset();
  vi.mocked(syncIdeaFiles).mockClear();
  for (const m of Object.values(prisma.idea)) vi.mocked(m).mockReset();
  vi.mocked(prisma.link.findMany).mockReset().mockResolvedValue([]);
  vi.mocked(prisma.folder.findMany).mockReset().mockResolvedValue([]);
  vi.mocked(prisma.$transaction)
    .mockReset()
    .mockImplementation(((fn: (t: unknown) => unknown) => fn(tx)) as never);
});

describe("createIdea", () => {
  it("rejects an empty doc", async () => {
    await expect(createIdea("u1", { content: doc(""), title: null })).rejects.toMatchObject({
      code: "EMPTY_IDEA",
    });
  });

  it("rejects a doc over the size limit", async () => {
    const big = doc("x".repeat(256 * 1024 + 10));
    await expect(createIdea("u1", { content: big, title: null })).rejects.toMatchObject({
      code: "TOO_LARGE",
    });
  });

  it("rejects disallowed nodes", async () => {
    const bad = { type: "doc", content: [{ type: "codeBlock" }] };
    const err = await createIdea("u1", { content: bad, title: null }).catch((e) => e);
    expect(err).toBeInstanceOf(IdeaContentError);
    expect(err.code).toBe("INVALID_CONTENT");
  });

  it("throws IdeaLimitError at the cap", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(MAX_IDEAS);
    const err = await createIdea("u1", { content: doc("Hi"), title: null }).catch((e) => e);
    expect(err).toBeInstanceOf(IdeaLimitError);
    expect(err.feature).toBe("IDEAS_LIMIT");
    expect(err.message).toBe(
      "You've reached 500 ideas. Delete some to start new ones.",
    );
    expect(prisma.idea.create).not.toHaveBeenCalled();
  });

  it("stores title and text and returns epoch ms", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(
      row({ title: "Hi", text: "Hi", content: doc("Hi") }) as never,
    );
    const out = await createIdea("u1", { content: doc("Hi"), title: "Hi" });
    expect(lockIdeas).toHaveBeenCalledWith(tx, "u1");
    expect(vi.mocked(prisma.idea.create).mock.calls[0][0].data).toMatchObject({
      userId: "u1",
      title: "Hi",
      text: "Hi",
    });
    expect(out.updatedAt).toBe(date.getTime());
    expect(out.createdAt).toBe(date.getTime());
    // Its files (none here) are synced in the same transaction.
    expect(syncIdeaFiles).toHaveBeenCalledWith(expect.anything(), "u1", "i1", doc("Hi"));
  });

  it("stores the clientId with a new idea", async () => {
    vi.mocked(prisma.idea.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(row() as never);
    await createIdea("u1", { content: doc("Hello"), title: null }, "c1");
    expect(vi.mocked(prisma.idea.findUnique).mock.calls[0][0].where).toEqual({
      userId_clientId: { userId: "u1", clientId: "c1" },
    });
    expect(vi.mocked(prisma.idea.create).mock.calls[0][0].data).toMatchObject({
      userId: "u1",
      clientId: "c1",
    });
  });

  it("a repeated clientId returns the same idea, uncounted, even at the cap", async () => {
    vi.mocked(prisma.idea.findUnique).mockResolvedValue(
      row({ id: "existing", clientId: "c1" }) as never,
    );
    vi.mocked(prisma.idea.count).mockResolvedValue(MAX_IDEAS);
    const out = await createIdea("u1", { content: doc("Hello"), title: "Hello" }, "c1");
    expect(out.id).toBe("existing");
    expect(lockIdeas).toHaveBeenCalledWith(tx, "u1");
    expect(prisma.idea.count).not.toHaveBeenCalled();
    expect(prisma.idea.create).not.toHaveBeenCalled();
    // Same content: nothing is written.
    expect(prisma.idea.update).not.toHaveBeenCalled();
  });

  it("a repeated clientId with newer content updates that idea (last write wins)", async () => {
    vi.mocked(prisma.idea.findUnique).mockResolvedValue(
      row({ id: "existing", clientId: "c1" }) as never,
    );
    vi.mocked(prisma.idea.update).mockResolvedValue(
      row({ id: "existing", title: "Hello", text: "Hello\nmore", content: doc("Hello", "more") }) as never,
    );
    const out = await createIdea("u1", { content: doc("Hello", "more"), title: "Hello" }, "c1");
    expect(out.id).toBe("existing");
    expect(prisma.idea.count).not.toHaveBeenCalled();
    expect(prisma.idea.create).not.toHaveBeenCalled();
    const call = vi.mocked(prisma.idea.update).mock.calls[0][0];
    expect(call.where).toEqual({ id: "existing" });
    expect(call.data).toMatchObject({ title: "Hello", text: "Hello\nmore" });
  });

  it("without a clientId never looks one up", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(row() as never);
    await createIdea("u1", { content: doc("Hello"), title: null });
    expect(prisma.idea.findUnique).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.idea.create).mock.calls[0][0].data).toMatchObject({
      clientId: null,
    });
  });
});

describe("createIdea, title and cover", () => {
  it("accepts an empty doc with a title", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(row({ title: "Trip" }) as never);
    await createIdea("u1", { content: doc(""), title: "Trip" });
    expect(vi.mocked(prisma.idea.create).mock.calls[0][0].data).toMatchObject({
      title: "Trip",
      text: "",
      coverUrl: null,
    });
  });

  it("stores the cover of an image-first doc, sizes rounded", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(row() as never);
    await createIdea("u1", { content: image("https://x.test/a.png", 800.4, "600"), title: null });
    expect(vi.mocked(prisma.idea.create).mock.calls[0][0].data).toMatchObject({
      coverUrl: "https://x.test/a.png",
      coverWidth: 800,
      coverHeight: 600,
    });
  });

  it("refuses a title over 120 characters", async () => {
    await expect(
      createIdea("u1", { content: doc("x"), title: "a".repeat(121) }),
    ).rejects.toMatchObject({ code: "INVALID_TITLE" });
  });

  it("accepts a title of exactly 120 UTF-16 code units", async () => {
    const title = "😀".repeat(60);
    expect(title).toHaveLength(120);
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(row({ title }) as never);
    const out = await createIdea("u1", { content: doc("x"), title });
    expect(out.title).toBe(title);
  });

  it("refuses a title over 120 UTF-16 code units (emoji outside BMP)", async () => {
    const title = `${"😀".repeat(60)}a`;
    expect(title).toHaveLength(121);
    await expect(createIdea("u1", { content: doc("x"), title })).rejects.toMatchObject({
      code: "INVALID_TITLE",
    });
  });

  it("reads the cover back from the row", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(0);
    vi.mocked(prisma.idea.create).mockResolvedValue(
      row({ coverUrl: "https://x.test/a.png", coverWidth: 8, coverHeight: null }) as never,
    );
    const out = await createIdea("u1", { content: doc("x"), title: null });
    expect(out.cover).toEqual({ url: "https://x.test/a.png", width: 8, height: null });
  });
});

describe("updateIdea", () => {
  it("allows an empty doc; content alone leaves the title alone", async () => {
    vi.mocked(prisma.idea.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.idea.findFirst)
      .mockResolvedValueOnce({ title: "Kept", coverUrl: null } as never)
      .mockResolvedValueOnce(row({ title: "Kept", text: "" }) as never);
    const { listChanged } = await updateIdea("u1", "i1", { content: doc("") });
    const arg = vi.mocked(prisma.idea.updateMany).mock.calls[0][0];
    expect(arg.where).toEqual({ id: "i1", userId: "u1" });
    expect(arg.data).toMatchObject({ text: "", coverUrl: null });
    expect(arg.data).not.toHaveProperty("title");
    expect(listChanged).toBe(false);
    expect(syncIdeaFiles).toHaveBeenCalledWith(tx, "u1", "i1", doc(""));
  });

  it("writes the text and syncs its files in one transaction, under the ideas' lock", async () => {
    vi.mocked(prisma.idea.findFirst)
      .mockResolvedValueOnce({ title: "Hello", coverUrl: null } as never)
      .mockResolvedValueOnce(row() as never);
    const order: string[] = [];
    vi.mocked(lockIdeas).mockImplementation(async (t, userId) => {
      order.push(`lock:${userId}:${(t as unknown) === tx ? "tx" : "other"}`);
    });
    vi.mocked(prisma.idea.updateMany).mockImplementation((async () => {
      order.push("write");
      return { count: 1 };
    }) as never);
    vi.mocked(syncIdeaFiles).mockImplementation(async (t) => {
      order.push(`sync:${(t as unknown) === tx ? "tx" : "other"}`);
    });

    await updateIdea("u1", "i1", { content: doc("Hello") });

    expect(order).toEqual(["lock:u1:tx", "write", "sync:tx"]);
  });

  it("a title alone writes only the title", async () => {
    vi.mocked(prisma.idea.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.idea.findFirst)
      .mockResolvedValueOnce({ title: "Old", coverUrl: null } as never)
      .mockResolvedValueOnce(row({ title: null }) as never);
    const { listChanged } = await updateIdea("u1", "i1", { title: null });
    expect(vi.mocked(prisma.idea.updateMany).mock.calls[0][0].data).toEqual({ title: null });
    expect(syncIdeaFiles).not.toHaveBeenCalled();
    expect(listChanged).toBe(true);
  });

  it("reports a list change for a new title or cover, not a body edit", async () => {
    vi.mocked(prisma.idea.updateMany).mockResolvedValue({ count: 1 } as never);
    const before = { title: "Hello", coverUrl: "https://x.test/a.png" };
    vi.mocked(prisma.idea.findFirst)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(row() as never)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(row() as never)
      .mockResolvedValueOnce(before as never)
      .mockResolvedValueOnce(row() as never);
    const same = image("https://x.test/a.png");
    expect((await updateIdea("u1", "i1", { content: same, title: "Hello" })).listChanged).toBe(false);
    expect((await updateIdea("u1", "i1", { content: image("https://x.test/b.png") })).listChanged).toBe(true);
    expect((await updateIdea("u1", "i1", { content: same, title: "Bye" })).listChanged).toBe(true);
  });

  it("throws IdeaNotFoundError for another user's idea", async () => {
    vi.mocked(prisma.idea.findFirst).mockResolvedValue(null);
    await expect(updateIdea("u2", "i1", { content: doc("x") })).rejects.toBeInstanceOf(
      IdeaNotFoundError,
    );
  });
});

describe("deleteIdea", () => {
  it("throws when missing", async () => {
    vi.mocked(prisma.idea.deleteMany).mockResolvedValue({ count: 0 } as never);
    await expect(deleteIdea("u1", "nope")).rejects.toBeInstanceOf(
      IdeaNotFoundError,
    );
  });

  it("resolves when deleted", async () => {
    vi.mocked(prisma.idea.deleteMany).mockResolvedValue({ count: 1 } as never);
    await expect(deleteIdea("u1", "i1")).resolves.toBeUndefined();
  });
});

describe("getIdea / listIdeas", () => {
  it("getIdea returns null when missing", async () => {
    vi.mocked(prisma.idea.findFirst).mockResolvedValue(null);
    expect(await getIdea("u1", "x")).toBeNull();
  });

  it("listIdeas orders by updatedAt desc, capped", async () => {
    vi.mocked(prisma.idea.findMany).mockResolvedValue([
      row({ content: doc("Title", "Body here") }),
    ] as never);
    const out = await listIdeas("u1");
    const arg = vi.mocked(prisma.idea.findMany).mock.calls[0][0];
    expect(arg?.where).toEqual({ userId: "u1" });
    expect(arg?.orderBy).toEqual({ updatedAt: "desc" });
    expect(arg?.take).toBe(MAX_IDEAS);
    expect(out[0]).toMatchObject({ id: "i1", snippet: "Title Body here" });
  });
});

describe("resolveIdeaMentions", () => {
  const mention = (kind: string, id: string) => ({
    type: "purlMention",
    attrs: { kind, id, label: "x", url: null },
  });
  const mdoc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [mention("link", "l1"), mention("link", "l2"), mention("folder", "f1")],
      },
    ],
  };

  it("scopes by userId and omits ids not returned", async () => {
    vi.mocked(prisma.link.findMany).mockResolvedValue([
      {
        id: "l1",
        url: "https://a.test",
        title: "A",
        favicon: "",
        domain: "a.test",
        contentType: "WEB",
        description: null,
        thumbnail: null,
        createdAt: date,
        fileKey: null,
      },
    ] as never);
    const { links, folders } = await resolveIdeaMentions("u1", mdoc as never);
    expect(vi.mocked(prisma.link.findMany).mock.calls[0][0]?.where).toEqual({
      id: { in: ["l1", "l2"] },
      userId: "u1",
    });
    expect(vi.mocked(prisma.folder.findMany).mock.calls[0][0]?.where).toEqual({
      id: { in: ["f1"] },
      userId: "u1",
    });
    expect(links.has("l1")).toBe(true);
    expect(links.has("l2")).toBe(false);
    expect(folders.size).toBe(0);
  });

  it("ideaMentionLinks picks the chip fields only", async () => {
    vi.mocked(prisma.link.findMany).mockResolvedValue([
      {
        id: "l1",
        url: "https://a.test",
        title: "A",
        favicon: "f",
        domain: "a.test",
        contentType: "WEB",
        description: "secret extra",
        thumbnail: null,
        createdAt: date,
        fileKey: null,
      },
    ] as never);
    expect(await ideaMentionLinks("u1", mdoc as never)).toEqual([
      {
        id: "l1",
        title: "A",
        url: "https://a.test",
        favicon: "f",
        thumbnail: null,
        contentType: "WEB",
        upload: false,
      },
    ]);
  });

  it("skips queries when there are no mentions", async () => {
    await resolveIdeaMentions("u1", doc("plain") as never);
    expect(prisma.link.findMany).not.toHaveBeenCalled();
    expect(prisma.folder.findMany).not.toHaveBeenCalled();
  });
});

describe("findIdeas", () => {
  it("ranks exact title > title words > body words, keeps ties", async () => {
    vi.mocked(prisma.idea.findMany).mockResolvedValue([
      row({
        id: "body",
        title: "Misc",
        text: "Misc\nthinking about onboarding",
        content: doc("Misc", "thinking about onboarding"),
        updatedAt: new Date(3000),
      }),
      row({
        id: "words",
        title: "New onboarding flow",
        text: "New onboarding flow",
        content: doc("New onboarding flow"),
        updatedAt: new Date(2000),
      }),
      row({
        id: "exact",
        title: "Onboarding",
        text: "Onboarding",
        content: doc("Onboarding"),
        updatedAt: new Date(1000),
      }),
      row({
        id: "words2",
        title: "Onboarding tips",
        text: "Onboarding tips",
        content: doc("Onboarding tips"),
        updatedAt: new Date(5000),
      }),
      row({
        id: "none",
        title: "Other",
        text: "Other",
        content: doc("Other"),
      }),
    ] as never);
    const out = await findIdeas("u1", "ONBOARDING");
    // Only what scoring and the result need: never the documents.
    expect(vi.mocked(prisma.idea.findMany).mock.calls[0][0]?.select).toEqual({
      id: true,
      title: true,
      text: true,
      coverUrl: true,
      coverWidth: true,
      coverHeight: true,
      updatedAt: true,
    });
    expect(out[3].idea).toEqual({
      id: "body",
      title: "Misc",
      snippet: "Misc thinking about onboarding",
      cover: null,
      updatedAt: 3000,
    });
    expect(out.map((r) => [r.idea.id, r.score])).toEqual([
      ["exact", 3],
      ["words2", 2],
      ["words", 2],
      ["body", 1],
    ]);
  });

  it("caps at 10", async () => {
    vi.mocked(prisma.idea.findMany).mockResolvedValue(
      Array.from({ length: 15 }, (_, i) =>
        row({
          id: `i${i}`,
          title: "foo bar",
          text: "foo bar",
          content: doc("foo bar"),
          updatedAt: new Date(i),
        }),
      ) as never,
    );
    expect(await findIdeas("u1", "foo")).toHaveLength(10);
  });
});

describe("moveIdea", () => {
  it("moves through one raw UPDATE, never Prisma's updatedAt", async () => {
    txQueryRaw.mockResolvedValue([{ id: "i1", folderId: "f-old" }]);
    expect(await moveIdea("u1", "i1", null)).toEqual({ previousFolderId: "f-old" });
    expect(txExecuteRaw).toHaveBeenCalledTimes(1);
    expect(String(txExecuteRaw.mock.calls[0][0].join("?"))).toContain(
      'UPDATE "ideas" SET "folderId"',
    );
    expect(prisma.idea.findFirst).not.toHaveBeenCalled();
    expect(prisma.idea.updateMany).not.toHaveBeenCalled();
  });

  it("throws IdeaNotFoundError when nothing moved", async () => {
    txQueryRaw.mockResolvedValue([]);
    await expect(moveIdea("u1", "i1", null)).rejects.toBeInstanceOf(IdeaNotFoundError);
    expect(txExecuteRaw).not.toHaveBeenCalled();
  });

  it("refuses a folder that isn't the user's before writing", async () => {
    vi.mocked(prisma.folder.findFirst).mockResolvedValue(null as never);
    const { FolderNotFoundError } = await import("./folders");
    await expect(moveIdea("u1", "i1", "foreign")).rejects.toBeInstanceOf(
      FolderNotFoundError,
    );
    expect(txQueryRaw).not.toHaveBeenCalled();
  });
});
