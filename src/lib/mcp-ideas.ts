import "server-only";

import {
  IDEA_URI_TEMPLATE,
  ideaResourceUri,
  renderIdeaMarkdown,
  type ResolvedMentions,
} from "@/lib/idea-markdown";
import { findIdeas, getIdea, listIdeas, resolveIdeaMentions } from "@/lib/ideas";
import { listLinksForResource } from "@/lib/links";
import {
  errorContent,
  getUserId,
  jsonContent,
  toolLabel,
  type ToolResult,
} from "@/lib/mcp";
import {
  ResourceNotFoundError,
  ResourceTemplate,
  type McpServer,
} from "@modelcontextprotocol/server";
import { z } from "zod";

const MARKDOWN = "text/markdown";
const UNTITLED = "New idea";

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** The idea as Markdown, with its mentions resolved live; null when it isn't the user's. */
async function ideaMarkdown(userId: string, id: string): Promise<string | null> {
  const idea = await getIdea(userId, id);
  if (!idea) return null;
  const resolved = await resolveIdeaMentions(userId, idea.content);
  const folders: ResolvedMentions["folders"] = new Map();
  await Promise.all(
    [...resolved.folders].map(async ([fid, folder]) => {
      folders.set(fid, { folder, links: await listLinksForResource(userId, { folderId: fid }) });
    }),
  );
  return renderIdeaMarkdown(idea, { links: resolved.links, folders });
}

function text(t: string): ToolResult {
  return { content: [{ type: "text", text: t }] };
}

export async function listIdeasTool(userId: string): Promise<ToolResult> {
  const ideas = await listIdeas(userId);
  return jsonContent({
    ideas: ideas.map((i) => ({
      id: i.id,
      title: i.title,
      updatedAt: iso(i.updatedAt),
      snippet: i.snippet,
    })),
  });
}

export async function getIdeaTool(
  userId: string,
  args: { id?: string; query?: string },
): Promise<ToolResult> {
  if (args.id) {
    const md = await ideaMarkdown(userId, args.id);
    return md === null ? errorContent("Idea not found") : text(md);
  }
  if (args.query) {
    const found = await findIdeas(userId, args.query);
    if (found.length === 0) {
      return errorContent(
        `No idea matches "${args.query}". Use list_ideas to see them all.`,
      );
    }
    if (found.length === 1 || found[0].score > found[1].score) {
      const md = await ideaMarkdown(userId, found[0].idea.id);
      return md === null ? errorContent("Idea not found") : text(md);
    }
    return {
      content: [
        {
          type: "text",
          text: "Several ideas match; ask the user which one, then call get_idea with its id.",
        },
        ...jsonContent({
          candidates: found.map(({ idea }) => ({
            id: idea.id,
            title: idea.title,
            updatedAt: iso(idea.updatedAt),
          })),
        }).content,
      ],
    };
  }
  return errorContent("Pass id or query.");
}

export function registerIdeaTools(server: McpServer): void {
  server.registerTool(
    "list_ideas",
    {
      ...toolLabel("List ideas", { readOnlyHint: true, openWorldHint: false }),
      description:
        "List the user's ideas (notes), most recently edited first. Read-only.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) => listIdeasTool(getUserId(ctx)),
  );
  server.registerTool(
    "get_idea",
    {
      ...toolLabel("Get idea", { readOnlyHint: true, openWorldHint: false }),
      description:
        "Read one idea as Markdown, with its mentioned links and folders resolved. Pass id, or query to find it by title or text. Read-only.",
      inputSchema: z.object({
        id: z.string().optional().describe("The idea id, from list_ideas"),
        query: z
          .string()
          .optional()
          .describe("Words from the idea's title or text"),
      }),
    },
    async (args, ctx) => getIdeaTool(getUserId(ctx), args),
  );
}

export function registerIdeaResources(server: McpServer): void {
  server.registerResource(
    "idea",
    new ResourceTemplate(IDEA_URI_TEMPLATE, {
      list: async (ctx) => {
        const ideas = await listIdeas(getUserId(ctx));
        return {
          resources: ideas.map((i) => ({
            uri: ideaResourceUri(i.id),
            name: i.title ?? UNTITLED,
            title: i.title ?? UNTITLED,
            description: i.snippet,
            mimeType: MARKDOWN,
          })),
        };
      },
    }),
    { title: "Purl idea", mimeType: MARKDOWN },
    async (uri, { ideaId }, ctx) => {
      const md = await ideaMarkdown(getUserId(ctx), String(ideaId));
      if (md === null) throw new ResourceNotFoundError(uri.href, "Idea not found");
      return { contents: [{ uri: uri.href, mimeType: MARKDOWN, text: md }] };
    },
  );
}
