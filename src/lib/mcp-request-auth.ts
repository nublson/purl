import "server-only";

import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The route's init callback runs per request, before the SDK hands tools an
 * `authInfo`. This carries the request's auth into it so tool registration can
 * depend on who is calling.
 */
export const mcpAuthStorage = new AsyncLocalStorage<AuthInfo | undefined>();

export function currentMcpUserId(): string | null {
  const userId = mcpAuthStorage.getStore()?.extra?.userId;
  return typeof userId === "string" && userId ? userId : null;
}
