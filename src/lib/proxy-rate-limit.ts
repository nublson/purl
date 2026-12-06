import {
  getAuthRateLimiter,
  getFeedbackPostRateLimiter,
  getLinksImportRateLimiter,
  getLinksExportRateLimiter,
  getLinksPostRateLimiter,
  getMcpRateLimiter,
  getUsernameCheckRateLimiter,
  getLinkPreviewRateLimiter,
  getPublicFolderRateLimiter,
  getUploadsRowRateLimiter,
  getUploadsTokenRateLimiter,
  getV1PostRateLimiter,
  getV1RateLimiter,
} from "@/lib/upstash-rate-limit";
import { type NextRequest, NextResponse } from "next/server";

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

/**
 * Resolves a per-user rate limit key from a Bearer API key, falling back to the
 * raw token (if session resolution fails) or the client IP (if no Bearer header
 * is present). Shared by `/api/v1/*` and `/api/mcp` so all keys from the same
 * user share one bucket rather than one per key.
 */
async function resolveBearerRateLimitKey(
  request: NextRequest,
  ip: string,
): Promise<string> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ") || authHeader.length <= 7) {
    return ip;
  }
  // Loaded only here (API-key requests): page requests through the proxy
  // never pay for Better Auth on a cold start.
  const token = authHeader.slice(7);
  try {
    const { auth } = await import("@/lib/auth");
    const session = await auth.api.getSession({ headers: request.headers });
    return session?.user?.id ?? token;
  } catch (err) {
    // A bearer the apiKey plugin rejects makes getSession throw. The route
    // answers for itself (401, or its OAuth check), so this must never turn
    // into a 500 here: bucket by the raw token instead.
    console.error("proxy: getSession threw, rate limiting by raw token:", err);
    return token;
  }
}

/** The 429 every rate limit answers; `reset` is the limiter's (ms epoch). */
export function tooManyRequests(reset: number) {
  const retryAfterSec = Math.max(
    1,
    Math.ceil((reset - Date.now()) / 1000),
  );
  return new NextResponse(JSON.stringify({ error: "Too many requests" }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      "Retry-After": String(retryAfterSec),
    },
  });
}

/**
 * Edge rate limits for sensitive API routes. Returns a response when the limit is exceeded.
 * For `/api/auth/*`, returns `NextResponse.next()` when allowed so the rest of the proxy can skip session work.
 * Also limits POST `/api/feedback`, POST `/api/links/import` (bookmark import
 * chunks), GET `/api/links/export` (the bookmarks file), POST `/api/uploads/token` (Blob upload tokens), POST `/api/uploads` and `/api/ideas/files`
 * (an upload's row), the username
 * availability check, link previews (`/api/links/preview`, which fetch the page) and shared folder
 * pages (`/@username/slug`, `/api/public/folders/...` and their preview
 * images).
 * Username changes are limited per user in their route, after the session
 * check.
 */
export async function rateLimitApiRequest(
  request: NextRequest,
): Promise<NextResponse | null> {
  const ip = clientIp(request);
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/v1/")) {
    const rateLimitKey = await resolveBearerRateLimitKey(request, ip);
    const limiter = request.method === "POST" ? getV1PostRateLimiter() : getV1RateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(rateLimitKey);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname.startsWith("/api/mcp")) {
    const rateLimitKey = await resolveBearerRateLimitKey(request, ip);
    const limiter = getMcpRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(rateLimitKey);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname.startsWith("/api/auth")) {
    const limiter = getAuthRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return NextResponse.next();
  }

  if (pathname === "/api/links" && request.method === "POST") {
    const limiter = getLinksPostRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (
    (pathname === "/api/uploads" || pathname === "/api/ideas/files") &&
    request.method === "POST"
  ) {
    const limiter = getUploadsRowRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname === "/api/uploads/token" && request.method === "POST") {
    const limiter = getUploadsTokenRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname === "/api/links/import" && request.method === "POST") {
    const limiter = getLinksImportRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname === "/api/links/export" && request.method === "GET") {
    const limiter = getLinksExportRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  // Shared folders: the page (/@username/slug), its "load more" API and
  // its preview image (/u/username/slug/opengraph-image…, which fetches
  // remote thumbnails to draw).
  if (
    request.method === "GET" &&
    (pathname.startsWith("/@") ||
      pathname.startsWith("/api/public/folders/") ||
      (pathname.startsWith("/u/") && pathname.includes("/opengraph-image")))
  ) {
    const limiter = getPublicFolderRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname === "/api/links/preview" && request.method === "GET") {
    const limiter = getLinkPreviewRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname === "/api/user/username/available" && request.method === "GET") {
    const limiter = getUsernameCheckRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  if (pathname === "/api/feedback" && request.method === "POST") {
    const limiter = getFeedbackPostRateLimiter();
    if (limiter) {
      const { success, reset } = await limiter.limit(ip);
      if (!success) return tooManyRequests(reset);
    }
    return null;
  }

  return null;
}
