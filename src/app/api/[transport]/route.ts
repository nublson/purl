import { ideasEnabledFor } from "@/lib/ideas-access";
import { registerPurlResources, registerPurlTools, verifyToken } from "@/lib/mcp";
import { registerIdeaResources, registerIdeaTools } from "@/lib/mcp-ideas";
import { currentMcpUserId, mcpAuthStorage } from "@/lib/mcp-request-auth";
import { createMcpHandler, withMcpAuth } from "mcp-handler";

export const maxDuration = 60;

const handler = createMcpHandler(
  async (server) => {
    registerPurlTools(server);
    registerPurlResources(server);
    // Ideas are a test version: only allow-listed accounts see them.
    const userId = currentMcpUserId();
    if (userId && ideasEnabledFor(userId)) {
      registerIdeaTools(server);
      registerIdeaResources(server);
    }
  },
  {
    serverInfo: { name: "purl", version: "1.0.0" },
  },
  {
    basePath: "/api",
    maxDuration: 60,
    // Streamable HTTP only — SSE was removed from the MCP spec (2025-03-26).
    disableSse: true,
  },
);

const authHandler = withMcpAuth(
  (req) => mcpAuthStorage.run(req.auth, () => handler(req)),
  verifyToken,
  { required: true },
);

export { authHandler as DELETE, authHandler as GET, authHandler as POST };
