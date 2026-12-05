import { ideasEnabledFor } from "@/lib/ideas-access";
import { registerPurlResources, registerPurlTools, verifyToken } from "@/lib/mcp";
import { registerIdeaResources, registerIdeaTools } from "@/lib/mcp-ideas";
import { currentMcpUserId, mcpAuthStorage } from "@/lib/mcp-request-auth";
import { createMcpHandler, withMcpAuth } from "mcp-handler";

export const maxDuration = 60;

// Serves the 2026-07-28 protocol natively and 2025-era Streamable HTTP
// clients through the SDK's stateless fallback, from this one route.
const handler = createMcpHandler(
  (server) => {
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
);

const authHandler = withMcpAuth(
  (req) => mcpAuthStorage.run(req.auth, () => handler(req)),
  verifyToken,
  { required: true },
);

export { authHandler as DELETE, authHandler as GET, authHandler as POST };
