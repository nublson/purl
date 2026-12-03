import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: {
    idea: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    link: { findMany: vi.fn() },
    folder: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const prisma = (await import("@/lib/prisma")).default;
const {
  IdeaContentError,
  IdeaLimitError,
  IdeaNotFoundError,
  listIdeas,
  getIdea,
  createIdea,
  updateIdea,
  deleteIdea,
  resolveIdeaMentions,
  findIdeas,
} = await import("./ideas");
const { MAX_IDEAS } = await import("./limits");

const txExecuteRaw = vi.fn();
const tx = {
  idea: prisma.idea,
  $executeRaw: txExecuteRaw,
};

const doc = (...texts: string[]) => ({
  type: "doc",
  content: texts.map((t) => ({
    type: "paragraph",
    content: t ? [{ type: "text", text: t }] : [],
  })),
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
  for (const m of Object.values(prisma.idea)) vi.mocked(m).mockReset();
  vi.mocked(prisma.link.findMany).mockReset().mockResolvedValue([]);
  vi.mocked(prisma.folder.findMany).mockReset().mockResolvedValue([]);
  vi.mocked(prisma.$transaction)
    .mockReset()
    .mockImplementation(((fn: (t: unknown) => unknown) => fn(tx)) as never);
});

describe("createIdea", () => {
  it("rejects an empty doc", async () => {
    await expect(createIdea("u1", doc(""))).rejects.toMatchObject({
      code: "EMPTY_IDEA",
    });
  });

  it("rejects a doc over the size limit", async () => {
    const big = doc("x".repeat(256 * 1024 + 10));
    await expect(createIdea("u1", big)).rejects.toMatchObject({
      code: "TOO_LARGE",
    });
  });

  it("rejects disallowed nodes", async () => {
    const bad = { type: "doc", content: [{ type: "codeBlock" }] };
    const err = await createIdea("u1", bad).catch((e) => e);
    expect(err).toBeInstanceOf(IdeaContentError);
    expect(err.code).toBe("INVALID_CONTENT");
  });

  it("throws IdeaLimitError at the cap", async () => {
    vi.mocked(prisma.idea.count).mockResolvedValue(MAX_IDEAS);
    const err = await createIdea("u1", doc("Hi")).catch((e) => e);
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
    const out = await createIdea("u1", doc("Hi"));
    expect(txExecuteRaw).toHaveBeenCalled();
    expect(vi.mocked(prisma.idea.create).mock.calls[0][0].data).toMatchObject({
      userId: "u1",
      title: "Hi",
      text: "Hi",
    });
    expect(out.updatedAt).toBe(date.getTime());
    expect(out.createdAt).toBe(date.getTime());
  });
});

describe("updateIdea", () => {
  it("allows an empty doc and nulls the title", async () => {
    vi.mocked(prisma.idea.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.idea.findFirst).mockResolvedValue(
      row({ title: null, text: "" }) as never,
    );
    await updateIdea("u1", "i1", doc(""));
    const arg = vi.mocked(prisma.idea.updateMany).mock.calls[0][0];
    expect(arg.where).toEqual({ id: "i1", userId: "u1" });
    expect(arg.data).toMatchObject({ title: null, text: "" });
  });

  it("throws IdeaNotFoundError for another user's idea", async () => {
    vi.mocked(prisma.idea.updateMany).mockResolvedValue({ count: 0 } as never);
    await expect(updateIdea("u2", "i1", doc("x"))).rejects.toBeInstanceOf(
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
    expect(out[0]).toMatchObject({ id: "i1", snippet: "Body here" });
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
