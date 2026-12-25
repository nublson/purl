---
name: add-public-route
description: Make a page or path in Purl reachable without signing in. Use when adding a page under src/app/(public)/, a static or marketing page, a public feed or image route, a callback URL, or any path a signed-out visitor, crawler or other app must reach.
---

# Add a public route

`src/proxy.ts` sends any request without a session cookie to `/`, unless the path matches an entry in `publicRoutes`. A page under `src/app/(public)/` is not public by being there: the route group only shares a layout. API routes (`/api/*`) skip the redirect and answer for themselves, so they need no entry; they must check their own session or return only public data.

## Steps

1. Create the page or route. For a Notion-backed static page, add it to `STATIC_PAGES` in `src/lib/static-pages.ts` instead: `publicRoutes` already spreads every `STATIC_PAGES` path and its `opengraph-image`, so skip step 2 (see `docs/agents/static-pages.md`).
2. Add an entry to `publicRoutes` in `src/proxy.ts`, with a comment saying who needs it signed out:
   - `match`: `"exact"` (the default) for one path; `"prefix"` for the path and everything under `path/` (`/.well-known`, `/api/auth`); `"startsWith"` for any path beginning with the string (`/@` covers `/@username/...`). Pick the narrowest that works: a loose `startsWith` can make a private page public.
   - `whenAuthenticated`: `"next"` renders the same for everyone and skips the session lookup, which keeps the proxy fast. Use `"redirect"` only for a page signed-in users should leave for `/home` (today only `/`); it loads Better Auth to validate the session.
3. Don't rely on the proxy for data: the page shows only public fields, and a private item looks the same as a missing one (404), as `getPublicFolderPage` does in `src/lib/public-folders.ts`.
4. If the path ends in an extension the proxy's `config.matcher` skips (`.xml`, `.json`, `.png` and others) and it needs rate limiting, add it to `config.matcher` too, as `/@:username/:slug/feed.xml` is.

## Tests

- Unit, in `src/proxy.test.ts`: a signed-out request to the new path returns 200 with no `location` header and doesn't call `getSession`; a neighbouring private path still redirects to `/`. Copy the `/monitoring` or shared-folder cases.
- e2e, with `test.use({ signedIn: false })`: the page loads signed out. If you used `prefix` or `startsWith`, also check that a private path near it (`/home`, `/folders/x`) still lands on `/`, like `e2e/auth-gate.spec.ts`.
- Then run the `verify` skill.
